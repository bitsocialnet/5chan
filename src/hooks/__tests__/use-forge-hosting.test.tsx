import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: {
    id: 'account-1',
    signer: { privateKey: 'account-key' },
    forgeHosting: { authKeys: { 'wss://host.example': 'saved-key' }, boards: {} },
  } as Record<string, unknown>,
  connectToForge: vi.fn(),
  requestForgeCredential: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account, setAccount: vi.fn() }));
vi.mock('../../lib/bitsocial-internals/stores', () => ({
  accountsStore: { getState: () => ({ accounts: { [testState.account.id as string]: testState.account } }) },
}));
vi.mock('../../lib/forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('../../lib/forge-hosting')>('../../lib/forge-hosting')),
  getForgeRpcUrl: () => 'wss://host.example',
  connectToForge: testState.connectToForge,
  requestForgeCredential: testState.requestForgeCredential,
}));

import { useForgeHosting } from '../use-forge-hosting';

let root: Root;
let container: HTMLDivElement;
let latest: ReturnType<typeof useForgeHosting>;

const Probe = ({ enabled }: { enabled: boolean }) => {
  latest = useForgeHosting(enabled);
  return null;
};

const render = async (enabled: boolean) => {
  await act(async () => {
    root.render(createElement(Probe, { enabled }));
  });
};

describe('useForgeHosting', () => {
  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.requestForgeCredential.mockReset();
    testState.destroy.mockReset();
    testState.destroy.mockResolvedValue(undefined);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('stays off and connects to nothing unless enabled', async () => {
    await render(false);
    expect(latest.state).toEqual({ status: 'off' });
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });

  it('connects on mount with the saved credential and closes the client on unmount', async () => {
    let finish: (connection: unknown) => void = () => {};
    testState.connectToForge.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    await render(true);
    expect(latest.state).toEqual({ status: 'connecting' });
    expect(testState.connectToForge).toHaveBeenCalledWith('wss://host.example', 'saved-key');
    expect(testState.requestForgeCredential).not.toHaveBeenCalled();

    await act(async () => finish({ pkc: { destroy: testState.destroy }, challenges: { spam: {} } }));
    expect(latest.state).toEqual({ status: 'connected', challenges: { spam: {} } });

    act(() => root.unmount());
    expect(testState.destroy).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it('reports why it could not connect', async () => {
    testState.connectToForge.mockRejectedValue(new Error('host down'));
    testState.requestForgeCredential.mockRejectedValue(new Error('Anti-spam check failed'));
    await render(true);
    expect(latest.state).toEqual({ status: 'failed', error: 'Anti-spam check failed' });
  });
});
