import { useEffect, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import type { Address, Hex } from 'viem';
import { getAccountVoteSigner } from '../lib/directory-vote-signer';
import { isUserRejection, PassWalletMissingError, purchasePass, readPassState, type PassDeployment, type PassPurchaseStep, type PassState } from '../lib/pass-contract';

export type PassPurchaseStatus =
  | { status: 'idle' }
  | { status: 'pending'; step: PassPurchaseStep }
  | { status: 'purchased'; hash: Hex }
  | { status: 'no-wallet' }
  | { status: 'rejected' }
  | { status: 'failed'; error: Error };

export interface PassPurchaseState {
  /** The address that receives the pass: the account's built-in wallet, which votes and posts sign with. */
  holder?: Address;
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
  const holder = getAccountVoteSigner(account)?.address as Address | undefined;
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

  const buy = async (planId: number) => {
    if (!deployment || !holder || purchase.status === 'pending') return;
    try {
      const hash = await purchasePass({ deployment, holder, planId, onStep: (step) => setPurchase({ status: 'pending', step }) });
      setPurchase({ status: 'purchased', hash });
      reload();
    } catch (error) {
      if (error instanceof PassWalletMissingError) setPurchase({ status: 'no-wallet' });
      else if (isUserRejection(error)) setPurchase({ status: 'rejected' });
      else {
        console.error('Failed to purchase a 5chan Pass', error);
        setPurchase({ status: 'failed', error: asError(error) });
      }
    }
  };

  return { holder, pass: current?.pass, loadError: current?.error, reload, purchase, buy };
};
