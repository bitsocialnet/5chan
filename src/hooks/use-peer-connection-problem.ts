import { useCallback, useSyncExternalStore } from 'react';
import { getBrowserHeliaNode } from '../lib/browser-libp2p-account';
import { isLocalNetworkPermissionDenied, subscribeToLocalNetworkPermission } from '../lib/local-network-permission';
import { useActiveAccountField } from './use-active-account-field';

export type PeerConnectionProblem = 'permission-denied' | 'transports-disabled' | 'no-peers';

// The only transports pkc-js dials from a browser. Either one is enough to load boards.
const hasPeerTransport = () => typeof WebSocket !== 'undefined' || typeof WebTransport !== 'undefined';

/**
 * Why this browser's own node is connected to no peer at all, or undefined when it has a peer or the
 * account does not load boards peer-to-peer in the browser. Looking for an offline board still connects to
 * other peers, so a board that fails with no connection failed because of the browser, not the board. Only
 * meaningful once a load failed: a node that just started has no peers either.
 */
export const usePeerConnectionProblem = (): PeerConnectionProblem | undefined => {
  const libp2p = useActiveAccountField(getBrowserHeliaNode)?.libp2p;

  const subscribeToPeers = useCallback(
    (listener: () => void) => {
      libp2p?.addEventListener('peer:connect', listener);
      libp2p?.addEventListener('peer:disconnect', listener);
      return () => {
        libp2p?.removeEventListener('peer:connect', listener);
        libp2p?.removeEventListener('peer:disconnect', listener);
      };
    },
    [libp2p],
  );
  const hasNoPeers = useSyncExternalStore(subscribeToPeers, () => libp2p?.getConnections().length === 0);
  const isPermissionDenied = useSyncExternalStore(subscribeToLocalNetworkPermission, isLocalNetworkPermissionDenied);

  if (!hasNoPeers) return undefined;
  if (!hasPeerTransport()) return 'transports-disabled';
  return isPermissionDenied ? 'permission-denied' : 'no-peers';
};
