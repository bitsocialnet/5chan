import { useEffect } from 'react';
import { useAccount } from '@bitsocial/bitsocial-react-hooks';
import { getBrowserHeliaNode, getBrowserNameResolvers } from '../lib/browser-libp2p-account';
import { scheduleIdlePreload } from '../lib/utils/preload-utils';

/**
 * Lets votes choose the board each directory opens, by following every directory's votes while 5chan
 * is open. The voting libraries are imported once the browser is idle, so they stay out of the
 * JavaScript loaded before the first render. Until a tally arrives, and when the account has no
 * peer-to-peer node, directories keep the last saved order or the published one.
 */
export const useDirectoryVoteWinners = (): void => {
  const account = useAccount();
  const helia = getBrowserHeliaNode(account);
  const nameResolvers = getBrowserNameResolvers(account);

  useEffect(() => {
    if (!helia) return;

    let stopped = false;
    let stopWatching: (() => void) | undefined;
    scheduleIdlePreload(() => {
      if (stopped) return;
      import('./use-vote-tally')
        .then(({ watchVotedBoards }) => {
          if (!stopped) stopWatching = watchVotedBoards({ helia, nameResolvers });
        })
        .catch((error) => console.warn('Failed to follow directory votes', error));
    });
    return () => {
      stopped = true;
      stopWatching?.();
    };
  }, [helia, nameResolvers]);
};
