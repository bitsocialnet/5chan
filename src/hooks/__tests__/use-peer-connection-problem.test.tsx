import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const testState = vi.hoisted(() => ({ account: undefined as unknown }));

vi.mock('../use-active-account-field', () => ({
  useActiveAccountField: <T,>(selector: (account: unknown) => T) => selector(testState.account),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => Promise<void>;

const peerWithFailedDial = { metadata: new Map([['last-dial-failure', new Uint8Array()]]) };

class FakeLibp2p extends EventTarget {
  connections: unknown[] = [];
  peers: unknown[] = [peerWithFailedDial];
  getConnections = () => this.connections;
  peerStore = { all: async () => this.peers };
}

class FakePermissionStatus extends EventTarget {
  constructor(public state: PermissionState) {
    super();
  }
}

let root: Root;
let problem: string | undefined;
let libp2p: FakeLibp2p;
let statuses: Record<string, FakePermissionStatus>;

const renderHook = async () => {
  // The permission statuses are cached for the page's lifetime, so each test needs a fresh module.
  vi.resetModules();
  const { usePeerConnectionProblem } = await import('../use-peer-connection-problem');
  const Probe = () => {
    problem = usePeerConnectionProblem();
    return null;
  };
  await act(async () => root.render(createElement(Probe)));
};

describe('usePeerConnectionProblem', () => {
  beforeEach(() => {
    libp2p = new FakeLibp2p();
    testState.account = { pkc: { clients: { libp2pJsClients: { libp2pjs: { heliaNode: { libp2p } } } } } };
    statuses = { 'local-network': new FakePermissionStatus('prompt'), 'loopback-network': new FakePermissionStatus('prompt') };
    vi.stubGlobal('WebSocket', class {});
    vi.stubGlobal('WebTransport', class {});
    vi.stubGlobal('navigator', { permissions: { query: async ({ name }: { name: string }) => statuses[name] } });
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it('reports nothing for an account without a browser node', async () => {
    testState.account = { pkc: { clients: {} } };
    await renderHook();
    expect(problem).toBeUndefined();
  });

  // A board name that does not resolve fails before the node dials anyone.
  it('reports nothing until a dial has failed', async () => {
    libp2p.peers = [{ metadata: new Map() }];
    await renderHook();
    expect(problem).toBeUndefined();

    await act(async () => void libp2p.dispatchEvent(new CustomEvent('peer:update', { detail: { peer: { metadata: new Map() } } })));
    expect(problem).toBeUndefined();

    await act(async () => void libp2p.dispatchEvent(new CustomEvent('peer:update', { detail: { peer: peerWithFailedDial } })));
    expect(problem).toBe('no-peers');
  });

  it('reports nothing once a peer is connected, even with the permission denied', async () => {
    statuses['local-network'].state = 'denied';
    await renderHook();
    expect(problem).toBe('permission-denied');

    libp2p.connections = [{}];
    await act(async () => void libp2p.dispatchEvent(new Event('peer:connect')));
    expect(problem).toBeUndefined();
  });

  // A tab on the home page is connected to nobody once it has left the votes.
  it('reports nothing after the tab closed its only connections', async () => {
    libp2p.peers = [peerWithFailedDial, { metadata: new Map([['last-dial-success', new Uint8Array()]]) }];
    await renderHook();
    expect(problem).toBeUndefined();

    await act(async () => void libp2p.dispatchEvent(new Event('peer:disconnect')));
    expect(problem).toBeUndefined();
  });

  it('follows the permission when it changes in the browser', async () => {
    await renderHook();
    expect(problem).toBe('no-peers');

    statuses['loopback-network'].state = 'denied';
    await act(async () => void statuses['loopback-network'].dispatchEvent(new Event('change')));
    expect(problem).toBe('permission-denied');
  });

  it('handles browsers that do not know the permission', async () => {
    vi.stubGlobal('navigator', { permissions: { query: () => Promise.reject(new TypeError('unknown permission')) } });
    await renderHook();
    expect(problem).toBe('no-peers');
  });

  it('reports disabled transports only when neither is available', async () => {
    vi.stubGlobal('WebTransport', undefined);
    await renderHook();
    expect(problem).toBe('no-peers');

    // Without a transport no dial can succeed, so there is none to wait for.
    libp2p.peers = [];
    vi.stubGlobal('WebSocket', undefined);
    await renderHook();
    expect(problem).toBe('transports-disabled');
  });
});
