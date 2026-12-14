import { useEffect, useState } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { PASS_DEPLOYMENT_ID } from '../lib/pass-deployment-id';

export interface PostingPassState {
  /** The wallet posts carry holds a valid 5chan Pass. False until the contract has answered. */
  isUsingPass: boolean;
  /** Defined when that wallet came from a 5chan Pass login, which this undoes. */
  logOut?: () => Promise<void>;
}

/**
 * Whether posts from this account go out with a valid 5chan Pass. Nothing is loaded or read while no pass is
 * deployed; with one, the contract client loads after the first render and the read is shared between forms.
 */
export const usePostingPass = (): PostingPassState => {
  const account = useAccount();
  const walletAddress: unknown = account?.author?.wallets?.eth?.address;
  const [loaded, setLoaded] = useState<{ walletAddress: unknown; isValid: boolean; isLoginWallet: boolean }>();

  // Contract state is outside the Bitsocial protocol, so no bitsocial-react-hooks hook supplies it.
  useEffect(() => {
    if (!PASS_DEPLOYMENT_ID || !account || !walletAddress) return;
    let cancelled = false;
    import('../lib/posting-pass')
      .then(({ readPostingPass }) => readPostingPass(account))
      .then(
        (pass) => !cancelled && setLoaded({ walletAddress, ...pass }),
        (error) => console.warn('Failed to read the 5chan Pass of the posting wallet', error),
      );
    return () => {
      cancelled = true;
    };
    // The wallet is all the read depends on; the account object changes on every unrelated account update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walletAddress]);

  if (!account || !loaded || loaded.walletAddress !== walletAddress || !loaded.isValid) return { isUsingPass: false };
  return {
    isUsingPass: true,
    logOut: loaded.isLoginWallet ? async () => (await import('../lib/posting-pass')).logOutOfPass(account) : undefined,
  };
};
