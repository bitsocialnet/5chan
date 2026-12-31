import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import { getAccountVoteSigner } from '../lib/directory-vote-signer';
import {
  assertPassPaymentCanBeStored,
  notePassPaymentAsked,
  parsePassPayment,
  readPassPayment,
  removePassPayment,
  storePassPayment,
  withPassPaymentLock,
  type PassCode,
  type PassPayment,
} from '../lib/pass-code';
import { authorizePaidPass, getUnpaidPassHolder, preparePassCode } from '../lib/posting-pass';
import {
  confirmPassPurchase,
  getInjectedWallet,
  hasPassPaymentLanded,
  isUserRejection,
  PassPurchaseCancelledError,
  PassPurchaseRevertedError,
  PassWalletMissingError,
  purchasePass,
  readPassExpiry,
  readPassState,
  type PassDeployment,
  type PassPurchaseStep,
  type PassState,
} from '../lib/pass-contract';
import { useStoredPassCode, useStoredPassPayment, useUnpaidPassCode } from './use-stored-pass';

export type PassPurchaseStatus =
  | { status: 'idle' }
  /** `hash` is there once the wallet has sent the payment. */
  | { status: 'pending'; step: PassPurchaseStep; hash?: Hex }
  /** Sent, but not confirmed: it can still be included, so it is neither a purchase nor a failure. */
  | ({ status: 'submitted' } & PassPayment)
  /**
   * Without a `hash` when the payment landed under one this device never saw. `isEarlier` when a click on Buy found
   * the pass already paid for and asked the wallet for nothing. `replacedLogin` when the device was logged in with
   * another Token and PIN, which the paid ones replaced.
   */
  | { status: 'purchased'; hash?: Hex; isEarlier?: true; replacedLogin?: true }
  /** Paid, and issued to `holder`, but this device could not be set up to post and vote with it. `payment` is its record, when this device sent it. */
  | { status: 'unauthorized'; holder: Address; error: Error; hash?: Hex; payment?: PassPayment }
  | { status: 'no-wallet' }
  | { status: 'rejected' }
  | { status: 'failed'; error: Error };

export interface PassPurchaseState {
  /** The address that holds this device's pass: the wallet of its Token and PIN, or the built-in wallet while it has none. */
  holder?: Address;
  /** The Token and PIN this device is authorized with, or those a payment under way will be issued to. */
  passCode?: PassCode;
  /** Whether a purchase extends the holder's pass: one is always issued to a Token and PIN, never to the built-in wallet. */
  isRenewable: boolean;
  /** Undefined while the first read is in flight. */
  pass?: PassState;
  loadError?: Error;
  reload: () => void;
  purchase: PassPurchaseStatus;
  buy: (planId: number) => Promise<void>;
  /** Looks again for a submitted payment, or tries again to authorize the device with a pass that is paid. */
  checkPayment: () => Promise<void>;
  /** Gives up on a submitted payment that the buyer says will never be included, so that they can pay again unless their pass shows that it was. */
  forgetPayment: () => Promise<void>;
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));
const asFailed = (error: unknown): PassPurchaseStatus => ({ status: 'failed', error: asError(error) });

/**
 * How a click on Buy ends when it finds the pass paid for and pays nothing. The pass getting longer does not say
 * which payment did it, so the click is not reported as a payment that was confirmed.
 */
const asEarlier = (status: PassPurchaseStatus): PassPurchaseStatus => (status.status === 'purchased' ? { ...status, isEarlier: true } : status);

/** Whether `holder` holds a pass that has not run out. Throws when the contract cannot be read. */
const holdsPass = async (deployment: PassDeployment, holder: Address): Promise<boolean> => ((await readPassExpiry(deployment, holder)) ?? 0) > Date.now() / 1000;

interface PaymentRun {
  deployment: PassDeployment;
  accountId: string;
  onStatus: (status: PassPurchaseStatus) => void;
}

/** Waits for a payment, authorizes the device with its pass, and returns how it ended. `sent` is the payment once the wallet has sent it. */
const settlePayment = async (
  { deployment, accountId }: PaymentRun,
  holder: Address,
  confirmation: Promise<Hex | undefined>,
  sent: () => PassPayment | undefined,
): Promise<PassPurchaseStatus> => {
  let hash: Hex | undefined;
  try {
    hash = await confirmation;
  } catch (error) {
    const payment = sent();
    const isCancelled = error instanceof PassPurchaseCancelledError;
    if (payment && !isCancelled && !(error instanceof PassPurchaseRevertedError)) {
      console.warn('Could not confirm the 5chan Pass payment', payment.hash, error);
      return { status: 'submitted', ...payment };
    }
    if (payment) removePassPayment(deployment, accountId, payment.hash);
    if (isCancelled || isUserRejection(error)) return { status: 'rejected' };
    if (error instanceof PassWalletMissingError) return { status: 'no-wallet' };
    console.error('Failed to purchase a 5chan Pass', error);
    return { status: 'failed', error: asError(error) };
  }
  // The pass is issued from here on, so a device that cannot be set up for it is not a payment still to be confirmed.
  // The payment's record stays until it is set up: that is what keeps another tab and a reload from paying again.
  let replacedLogin = false;
  try {
    // A paid Token and PIN replaces the ones the device is logged in with, and the buyer is told.
    replacedLogin = await authorizePaidPass(accountId, holder);
  } catch (error) {
    console.error('Could not authorize this device with its 5chan Pass', error);
    return { status: 'unauthorized', holder, error: asError(error), hash, payment: sent() };
  }
  removePassPayment(deployment, accountId, sent()?.hash);
  return { status: 'purchased', hash, ...(replacedLogin && { replacedLogin: true as const }) };
};

/** Ends a payment that its holder's pass shows to have landed; undefined when the pass does not. Throws when it cannot be read. */
const settleLandedPayment = async (run: PaymentRun, payment: PassPayment): Promise<PassPurchaseStatus | undefined> =>
  (await hasPassPaymentLanded({ deployment: run.deployment, ...payment })) ? settlePayment(run, payment.holder, Promise.resolve(undefined), () => payment) : undefined;

const giveUpPayment = async (run: PaymentRun, payment: PassPayment): Promise<PassPurchaseStatus> => {
  try {
    const landed = await settleLandedPayment(run, payment);
    if (landed) return landed;
    // Another tab can have sent the next payment during that check, and its record must stay.
    const stored = parsePassPayment(readPassPayment(run.deployment, run.accountId));
    if (!stored || stored.hash === payment.hash) storePassPayment(run.deployment, run.accountId, { ...payment, isGivenUp: true });
    return { status: 'idle' };
  } catch (error) {
    // Not known to be unpaid, so there is still no second payment.
    console.warn('Could not give up on the 5chan Pass payment', payment.hash, error);
    return { status: 'submitted', ...payment };
  }
};

/** `onAnswer` is called once the wallet has sent the payment and it is recorded. */
const payForPass = async (run: PaymentRun, planId: number, givenUp: PassPayment | undefined, onAnswer: () => void): Promise<PassPurchaseStatus> => {
  const { deployment, accountId, onStatus } = run;
  if (givenUp) {
    try {
      const landed = await settleLandedPayment(run, givenUp);
      if (landed) return asEarlier(landed);
    } catch (error) {
      // It can still be included, so it is shown as unconfirmed again instead of as a purchase that failed.
      console.warn('Could not tell whether the 5chan Pass payment landed', givenUp.hash, error);
      return { status: 'submitted', ...givenUp };
    }
  }
  // A pass on the wallet of the unpaid Token and PIN is a payment that this device has no record of, so it is not
  // paid for again. While the contract cannot say, nothing is paid either.
  const unpaidHolder = getUnpaidPassHolder(accountId);
  try {
    if (unpaidHolder && (await holdsPass(deployment, unpaidHolder)))
      return asEarlier(await settlePayment(run, unpaidHolder, Promise.resolve(undefined), () => undefined));
  } catch (error) {
    return asFailed(error);
  }
  if (!getInjectedWallet()) return { status: 'no-wallet' };
  let sentPayment: PassPayment | undefined;
  let hasNoted = false;
  let holder: Address;
  try {
    // The pass goes to the wallet of the device's Token and PIN, which are made and saved before any payment.
    holder = preparePassCode(accountId);
    assertPassPaymentCanBeStored(deployment, accountId);
  } catch (error) {
    return asFailed(error);
  }
  const confirmation = purchasePass({
    deployment,
    holder,
    planId,
    onStep: (step) => {
      if (step === 'confirming') hasNoted = notePassPaymentAsked(deployment, accountId);
      onStatus({ status: 'pending', step });
    },
    onSent: (payment) => {
      sentPayment = payment;
      onStatus({ status: 'pending', step: 'mining', hash: payment.hash });
      storePassPayment(deployment, accountId, payment);
      onAnswer();
    },
  });
  const result = await settlePayment(run, holder, confirmation, () => sentPayment);
  // Only a buyer who declined is known not to have paid: a wallet that failed can still have sent the payment.
  if (hasNoted && !sentPayment && result.status === 'rejected') removePassPayment(deployment, accountId, undefined);
  return result;
};

/**
 * Pays for a pass, unless another tab is asking the wallet to pay for this account. Then it waits for the wallet's
 * answer to that tab and pays nothing: the buyer sees what came of it, and asks again if it was nothing.
 */
const payOnce = async (run: PaymentRun, planId: number): Promise<PassPurchaseStatus> => {
  let paid: Promise<PassPurchaseStatus> | undefined;
  await withPassPaymentLock(
    run.deployment,
    run.accountId,
    () =>
      new Promise<void>((answered) => {
        // Read under the lock: the tab that held it before can have sent a payment meanwhile.
        const sent = parsePassPayment(readPassPayment(run.deployment, run.accountId));
        if (sent && !sent.isGivenUp) return answered();
        paid = payForPass(run, planId, sent, answered).catch(asFailed).finally(answered);
      }),
    () => run.onStatus({ status: 'pending', step: 'confirming' }),
  );
  return paid ?? { status: 'idle' };
};

/** Reads what the pass contract sells and what this account holds, and pays for a plan with the browser wallet. */
export const usePassPurchase = (deployment: PassDeployment | undefined): PassPurchaseState => {
  const account = useAccount();
  const passCode = useStoredPassCode(account?.id);
  const unpaidPassCode = useUnpaidPassCode(account?.id);
  const holder = getAccountVoteSigner(account, passCode)?.address as Address | undefined;
  const [loaded, setLoaded] = useState<{ key: string; pass?: PassState; error?: Error }>();
  const [reloadCount, setReloadCount] = useState(0);
  const [progress, setProgress] = useState<PassPurchaseStatus>({ status: 'idle' });

  // A result read for another account or an earlier reload is stale, so it reads as still loading.
  const key = `${holder}:${reloadCount}`;
  const current = loaded?.key === key ? loaded : undefined;

  // Contract state is outside the Bitsocial protocol, so no bitsocial-react-hooks hook supplies it.
  useEffect(() => {
    if (!deployment) return;
    let cancelled = false;
    readPassState(deployment, holder).then(
      (pass) => !cancelled && setLoaded({ key, pass }),
      (error) => !cancelled && setLoaded({ key, error: asError(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [deployment, holder, key]);

  const reload = () => setReloadCount((count) => count + 1);

  // A payment sent before a reload, or by another tab, is still to be confirmed.
  const payment = useStoredPassPayment(deployment, account?.id);
  // One that ends in another tab can be a renewal. The holder stays the same then, so the pass is read again for it.
  const [seenHash, setSeenHash] = useState(payment?.hash);
  if (seenHash !== payment?.hash) {
    setSeenHash(payment?.hash);
    if (seenHash && progress.status !== 'pending') reload();
  }
  // What this tab is doing, or found out about the device, says more than that record does.
  const isSettling = progress.status === 'pending' || progress.status === 'unauthorized';
  const purchase: PassPurchaseStatus = payment && !payment.isGivenUp && !isSettling ? { status: 'submitted', ...payment } : progress;

  // The status only blocks a second click once it has rendered, so a double click needs a lock of its own.
  const isPaying = useRef(false);
  const run = async (settle: (run: PaymentRun) => Promise<PassPurchaseStatus>, first: PassPurchaseStatus) => {
    if (!deployment || !account?.id || isPaying.current) return;
    isPaying.current = true;
    setProgress(first);
    // Nothing may leave the lock taken, so what settling itself throws (storage that went away) ends the run too.
    const result = await settle({ deployment, accountId: account.id, onStatus: setProgress }).catch(asFailed);
    isPaying.current = false;
    setProgress(result);
    if (result.status === 'purchased') reload();
  };

  // The wallet of the unpaid Token and PIN. While the device has no others, a purchase is issued to it. Stored as
  // the device's own they still count: they are stored before the account is saved with them, and taken back when
  // that fails, which must not look like a new unpaid Token and PIN each time. They count beside a login with other
  // ones too: once paid, they replace it.
  const unpaidHolder = unpaidPassCode && (getAccountVoteSigner(account, unpaidPassCode)?.address as Address | undefined);

  // A pass on that wallet is a payment this device has no record of: the page was reloaded while the wallet was
  // asking, the wallet sent it without saying so, or the device could not be authorized when it was confirmed. It is
  // settled like a payment that a check finds to have landed.
  const settleUnrecordedPayment = useEffectEvent((paidHolder: Address) => {
    // One that is still to be confirmed is settled by its own check. A device that could not be authorized waits for
    // the buyer to try again: what other tabs store must not start one attempt after another.
    if ((payment && !payment.isGivenUp) || purchase.status === 'unauthorized') return;
    // The record of one that was given up on is this payment's, and goes with it.
    const givenUp = payment?.holder === paidHolder ? payment : undefined;
    void run((options) => settlePayment(options, paidHolder, Promise.resolve(undefined), () => givenUp), { status: 'pending', step: 'mining' });
  });
  useEffect(() => {
    if (!deployment || !unpaidHolder) return;
    let cancelled = false;
    holdsPass(deployment, unpaidHolder).then(
      (isPaid) => !cancelled && isPaid && settleUnrecordedPayment(unpaidHolder),
      // Not known this time, so nothing changes. The next load asks again, and so does the next purchase.
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [deployment, unpaidHolder, reloadCount]);

  const buy = (planId: number) => run((options) => payOnce(options, planId), { status: 'pending', step: 'connecting' });

  const checkPayment = async () => {
    if (purchase.status === 'unauthorized') {
      // Its own record goes once the device is authorized, not the one of a payment that another tab sent since.
      const { holder: paidHolder, hash, payment: recorded } = purchase;
      await run((options) => settlePayment(options, paidHolder, Promise.resolve(hash), () => recorded), { status: 'pending', step: 'mining', hash });
      return;
    }
    if (!deployment || purchase.status !== 'submitted') return;
    const { status: _status, ...sentPayment } = purchase;
    await run((options) => settlePayment(options, sentPayment.holder, confirmPassPurchase({ deployment, ...sentPayment }), () => sentPayment), {
      status: 'pending',
      step: 'mining',
      hash: sentPayment.hash,
    });
  };

  const forgetPayment = async () => {
    if (purchase.status !== 'submitted') return;
    const { status: _status, ...sentPayment } = purchase;
    await run((options) => giveUpPayment(options, sentPayment), { status: 'pending', step: 'mining', hash: sentPayment.hash });
  };

  // Before a payment, or once it is known not to have happened, they hold nothing and there is nothing to save.
  const mayHavePaid = purchase.status === 'pending' || purchase.status === 'submitted' || purchase.status === 'purchased' || purchase.status === 'unauthorized';

  // Shown before the ones the device is logged in with: nothing else shows them until it is authorized with them.
  const isIssuedToUnpaid = (purchase.status === 'unauthorized' || purchase.status === 'submitted') && purchase.holder === unpaidHolder;
  const paidPassCode = isIssuedToUnpaid ? unpaidPassCode : undefined;

  return {
    holder,
    passCode: paidPassCode ?? passCode ?? (mayHavePaid ? unpaidPassCode : undefined),
    isRenewable: passCode !== undefined,
    pass: current?.pass,
    loadError: current?.error,
    reload,
    purchase,
    buy,
    checkPayment,
    forgetPayment,
  };
};
