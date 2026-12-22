import { useEffect, useRef, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import { getAccountVoteSigner } from '../lib/directory-vote-signer';
import type { PassCode } from '../lib/pass-code';
import { authorizePaidPass, preparePassCode } from '../lib/posting-pass';
import {
  getInjectedWallet,
  isUserRejection,
  PassPurchaseCancelledError,
  PassWalletMissingError,
  purchasePass,
  readPassState,
  type PassDeployment,
  type PassPurchaseStep,
  type PassState,
} from '../lib/pass-contract';
import { useStoredPassCode, useUnpaidPassCode } from './use-stored-pass';

export type PassPurchaseStatus =
  | { status: 'idle' }
  | { status: 'pending'; step: PassPurchaseStep }
  | { status: 'purchased'; hash: Hex }
  | { status: 'no-wallet' }
  | { status: 'rejected' }
  | { status: 'failed'; error: Error };

export interface PassPurchaseState {
  /** The address that holds this device's pass: the wallet of its Token and PIN, or the built-in wallet while it has none. */
  holder?: Address;
  /** The Token and PIN this device is authorized with, or those a payment under way will be issued to. */
  passCode?: PassCode;
  /** Undefined while the first read is in flight. */
  pass?: PassState;
  loadError?: Error;
  reload: () => void;
  purchase: PassPurchaseStatus;
  buy: (planId: number) => Promise<void>;
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** Pays for a plan, and authorizes the device with the pass once the payment is confirmed. Returns how it ended. */
const payForPass = async (deployment: PassDeployment, accountId: string, planId: number, onStep: (step: PassPurchaseStep) => void): Promise<PassPurchaseStatus> => {
  try {
    if (!getInjectedWallet()) throw new PassWalletMissingError();
    // The pass goes to the wallet of the device's Token and PIN, which are made and saved before any payment.
    const holder = preparePassCode(accountId);
    const hash = await purchasePass({ deployment, holder, planId, onStep });
    await authorizePaidPass(accountId, holder);
    return { status: 'purchased', hash };
  } catch (error) {
    if (error instanceof PassWalletMissingError) return { status: 'no-wallet' };
    if (isUserRejection(error) || error instanceof PassPurchaseCancelledError) return { status: 'rejected' };
    console.error('Failed to purchase a 5chan Pass', error);
    return { status: 'failed', error: asError(error) };
  }
};

/** Reads what the pass contract sells and what this account holds, and pays for a plan with the browser wallet. */
export const usePassPurchase = (deployment: PassDeployment | undefined): PassPurchaseState => {
  const account = useAccount();
  const passCode = useStoredPassCode(account?.id);
  const unpaidPassCode = useUnpaidPassCode(account?.id);
  const holder = getAccountVoteSigner(account, passCode)?.address as Address | undefined;
  const [loaded, setLoaded] = useState<{ key: string; pass?: PassState; error?: Error }>();
  const [reloadCount, setReloadCount] = useState(0);
  const [purchase, setPurchase] = useState<PassPurchaseStatus>({ status: 'idle' });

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

  // The status only blocks a second click once it has rendered, so a double click needs a lock of its own.
  const isPaying = useRef(false);
  const buy = async (planId: number) => {
    if (!deployment || !account?.id || isPaying.current) return;
    isPaying.current = true;
    setPurchase({ status: 'pending', step: 'connecting' });
    const result = await payForPass(deployment, account.id, planId, (step) => setPurchase({ status: 'pending', step }));
    isPaying.current = false;
    setPurchase(result);
    if (result.status === 'purchased') reload();
  };

  // Before a payment, or once it is known not to have happened, they hold nothing and there is nothing to save.
  const mayHavePaid = purchase.status !== 'idle' && purchase.status !== 'rejected' && purchase.status !== 'no-wallet';

  return { holder, passCode: passCode ?? (mayHavePaid ? unpaidPassCode : undefined), pass: current?.pass, loadError: current?.error, reload, purchase, buy };
};
