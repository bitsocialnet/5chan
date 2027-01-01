import { useCallback, useSyncExternalStore } from 'react';
import { getBrowserHeliaNode } from '../lib/browser-libp2p-account';
import { isLocalNetworkPermissionDenied, subscribeToLocalNetworkPermission } from '../lib/local-network-permission';
import { useActiveAccountField } from './use-active-account-field';

type Libp2p = NonNullable<ReturnType<typeof getBrowserHeliaNode>>['libp2p'];
type Peer = Awaited<ReturnType<Libp2p['peerStore']['all']>>[number];

export type PeerConnectionProblem = 'permission-denied' | 'transports-disabled' | 'no-peers';

// The only transports pkc-js dials from a browser. Either one is enough to load boards.
const hasPeerTransport = () => typeof WebSocket !== 'undefined' || typeof WebTransport !== 'undefined';

// libp2p stores this on a peer whenever one of its addresses could not be dialed.
const LAST_DIAL_FAILURE_KEY = 'last-dial-failure';
const nodesWithFailedDial = new WeakSet<Libp2p>();

const subscribeToPeers = (libp2p: Libp2p, listener: () => void) => {
  const recordFailedDial = (peers: Peer[]) => {
    if (nodesWithFailedDial.has(libp2p) || !peers.some((peer) => peer.metadata.has(LAST_DIAL_FAILURE_KEY))) return;
    nodesWithFailedDial.add(libp2p);
    listener();
  };
  const onPeerUpdate = (event: CustomEvent<{ peer: Peer }>) => recordFailedDial([event.detail.peer]);

  libp2p.addEventListener('peer:connect', listener);
  libp2p.addEventListener('peer:disconnect', listener);
  libp2p.addEventListener('peer:update', onPeerUpdate);
  // Dials that failed before anyone subscribed. Without the stored peers, the next failed dial reports it.
  libp2p.peerStore.all().then(recordFailedDial, () => {});
  return () => {
    libp2p.removeEventListener('peer:connect', listener);
    libp2p.removeEventListener('peer:disconnect', listener);
    libp2p.removeEventListener('peer:update', onPeerUpdate);
  };
};

const getPeerState = (libp2p: Libp2p | undefined) => {
  // Without a browser node there is nothing to connect.
  if (!libp2p || libp2p.getConnections().length > 0) return 'connected';
  return nodesWithFailedDial.has(libp2p) ? 'unreachable' : 'untried';
};

/**
 * Why this browser's own node is connected to no peer at all, or undefined when it has a peer, has not failed
 * to dial one yet, or the account does not load boards peer-to-peer in the browser. Looking for an offline board
 * still connects to other peers, so a board that fails with no connection failed because of the browser. A name
 * that does not resolve can fail before any dial, which says nothing about the browser.
 */
export const usePeerConnectionProblem = (): PeerConnectionProblem | undefined => {
  const libp2p = useActiveAccountField(getBrowserHeliaNode)?.libp2p;

  const subscribe = useCallback((listener: () => void) => (libp2p ? subscribeToPeers(libp2p, listener) : () => {}), [libp2p]);
  const peerState = useSyncExternalStore(subscribe, () => getPeerState(libp2p));
  const isPermissionDenied = useSyncExternalStore(subscribeToLocalNetworkPermission, isLocalNetworkPermissionDenied);

  if (peerState === 'connected') return undefined;
  if (!hasPeerTransport()) return 'transports-disabled';
  if (peerState === 'untried') return undefined;
  return isPermissionDenied ? 'permission-denied' : 'no-peers';
};
