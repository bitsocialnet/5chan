import { useEffect, useRef, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import { getAccountVoteSigner } from '../lib/directory-vote-signer';
import { assertPassPaymentCanBeStored, parsePassPayment, readPassPayment, removePassPayment, storePassPayment, type PassCode, type PassPayment } from '../lib/pass-code';
import { authorizePaidPass, preparePassCode } from '../lib/posting-pass';
import {
  confirmPassPurchase,
  getInjectedWallet,
  hasPassPaymentLanded,
  isUserRejection,
  PassPurchaseCancelledError,
  PassPurchaseRevertedError,
  PassWalletMissingError,
  purchasePass,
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
  /** Without a `hash` when the payment landed under one this device never saw. */
  | { status: 'purchased'; hash?: Hex }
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
  /** Looks again for a submitted payment. */
  checkPayment: () => Promise<void>;
  /** Gives up on a submitted payment that the buyer says will never be included, so that they can pay again unless their pass shows that it was. */
  forgetPayment: () => Promise<void>;
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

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
  try {
    const hash = await confirmation;
    await authorizePaidPass(accountId, holder);
    const payment = sent();
    if (payment) removePassPayment(deployment, accountId, payment.hash);
    return { status: 'purchased', hash };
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

const payForPass = async (run: PaymentRun, planId: number, givenUp: PassPayment | undefined): Promise<PassPurchaseStatus> => {
  const { deployment, accountId, onStatus } = run;
  if (givenUp) {
    try {
      const landed = await settleLandedPayment(run, givenUp);
      if (landed) return landed;
    } catch (error) {
      // It can still be included, so it is shown as unconfirmed again instead of as a purchase that failed.
      console.warn('Could not tell whether the 5chan Pass payment landed', givenUp.hash, error);
      return { status: 'submitted', ...givenUp };
    }
  }
  if (!getInjectedWallet()) return { status: 'no-wallet' };
  let sentPayment: PassPayment | undefined;
  let holder: Address;
  try {
    // The pass goes to the wallet of the device's Token and PIN, which are made and saved before any payment.
    holder = preparePassCode(accountId);
    assertPassPaymentCanBeStored(deployment, accountId);
  } catch (error) {
    return { status: 'failed', error: asError(error) };
  }
  const confirmation = purchasePass({
    deployment,
    holder,
    planId,
    onStep: (step) => onStatus({ status: 'pending', step }),
    onSent: (payment) => {
      sentPayment = payment;
      onStatus({ status: 'pending', step: 'mining', hash: payment.hash });
      storePassPayment(deployment, accountId, payment);
    },
  });
  return settlePayment(run, holder, confirmation, () => sentPayment);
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
  const purchase: PassPurchaseStatus = payment && !payment.isGivenUp && progress.status !== 'pending' ? { status: 'submitted', ...payment } : progress;

  // The status only blocks a second click once it has rendered, so a double click needs a lock of its own.
  const isPaying = useRef(false);
  const run = async (settle: (run: PaymentRun) => Promise<PassPurchaseStatus>, first: PassPurchaseStatus) => {
    if (!deployment || !account?.id || isPaying.current) return;
    isPaying.current = true;
    setProgress(first);
    // Nothing may leave the lock taken, so what settling itself throws (storage that went away) ends the run too.
    const result = await settle({ deployment, accountId: account.id, onStatus: setProgress }).catch((error): PassPurchaseStatus => ({
      status: 'failed',
      error: asError(error),
    }));
    isPaying.current = false;
    setProgress(result);
    if (result.status === 'purchased') reload();
  };

  const buy = async (planId: number) => {
    const sent = parsePassPayment(readPassPayment(deployment, account?.id));
    if (sent && !sent.isGivenUp) return;
    await run((options) => payForPass(options, planId, sent), { status: 'pending', step: 'connecting' });
  };

  const checkPayment = async () => {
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
  const mayHavePaid = purchase.status === 'pending' || purchase.status === 'submitted' || purchase.status === 'purchased';

  return {
    holder,
    passCode: passCode ?? (mayHavePaid ? unpaidPassCode : undefined),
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
