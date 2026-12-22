import { useEffect, useRef, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import { getAccountVoteSigner } from '../lib/directory-vote-signer';
import type { PassCode } from '../lib/pass-code';
import { ensurePassCode } from '../lib/posting-pass';
import {
  isUserRejection,
  PassPurchaseCancelledError,
  PassWalletMissingError,
  purchasePass,
  readPassState,
  type PassDeployment,
  type PassPurchaseStep,
  type PassState,
} from '../lib/pass-contract';
import { useStoredPassCode } from './use-stored-pass';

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
  /** The Token and PIN this device is authorized with; made when the first payment starts. */
  passCode?: PassCode;
  /** Undefined while the first read is in flight. */
  pass?: PassState;
  loadError?: Error;
  reload: () => void;
  purchase: PassPurchaseStatus;
  buy: (planId: number) => Promise<void>;
}

const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

/** Reads what the pass contract sells and what this account holds, and pays for a plan with the browser wallet. */
export const usePassPurchase = (deployment: PassDeployment | undefined): PassPurchaseState => {
  const account = useAccount();
  const passCode = useStoredPassCode(account?.id);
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

  const pay = async (planId: number) => {
    if (!deployment) return;
    try {
      // The pass goes to the wallet of the device's Token and PIN, which are made and saved before any payment.
      const hash = await purchasePass({ deployment, holder: await ensurePassCode(account), planId, onStep: (step) => setPurchase({ status: 'pending', step }) });
      setPurchase({ status: 'purchased', hash });
      reload();
    } catch (error) {
      if (error instanceof PassWalletMissingError) setPurchase({ status: 'no-wallet' });
      else if (isUserRejection(error) || error instanceof PassPurchaseCancelledError) setPurchase({ status: 'rejected' });
      else {
        console.error('Failed to purchase a 5chan Pass', error);
        setPurchase({ status: 'failed', error: asError(error) });
      }
    }
  };

  // The status only blocks a second click once it has rendered, so a double click needs a lock of its own.
  const isPaying = useRef(false);
  const buy = async (planId: number) => {
    if (!deployment || !holder || isPaying.current) return;
    isPaying.current = true;
    setPurchase({ status: 'pending', step: 'connecting' });
    await pay(planId).finally(() => {
      isPaying.current = false;
    });
  };

  return { holder, passCode, pass: current?.pass, loadError: current?.error, reload, purchase, buy };
};
