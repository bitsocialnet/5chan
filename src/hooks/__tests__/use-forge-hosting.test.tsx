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
  hostBoardOnForge: vi.fn(),
  setAccount: vi.fn(),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => testState.account, setAccount: testState.setAccount }));
vi.mock('../../lib/bitsocial-internals/stores', () => ({
  accountsStore: { getState: () => ({ accounts: { [testState.account.id as string]: testState.account } }) },
}));
vi.mock('../../lib/forge-hosting', async () => ({
  ...(await vi.importActual<typeof import('../../lib/forge-hosting')>('../../lib/forge-hosting')),
  getForgeRpcUrl: () => 'wss://host.example',
  connectToForge: testState.connectToForge,
  hostBoardOnForge: testState.hostBoardOnForge,
  requestForgeCredential: testState.requestForgeCredential,
}));

import { ForgeBoardLimitError } from '../../lib/forge-hosting';
import { useForgeBoard, useForgeHosting } from '../use-forge-hosting';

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
    testState.hostBoardOnForge.mockReset();
    testState.setAccount.mockReset().mockImplementation(async (account) => {
      testState.account = account;
    });
    testState.account.forgeHosting = { authKeys: { 'wss://host.example': 'saved-key' }, boards: {} };
    testState.connectToForge.mockResolvedValue({
      pkc: { createSigner: async () => ({ address: 'anchor', privateKey: 'private' }), destroy: testState.destroy },
    });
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
    expect(latest).toBeUndefined();
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });

  it('waits for submit, saves the anchor before creation, and closes the client after start', async () => {
    const start = vi.fn();
    testState.hostBoardOnForge.mockImplementation(async () => {
      expect(testState.account.forgeHosting).toMatchObject({ boards: { anchor: { anchorPrivateKey: 'private', forgeRpcUrl: 'wss://host.example' } } });
      return { address: 'anchor', start };
    });
    await render(true);
    expect(testState.connectToForge).not.toHaveBeenCalled();
    await expect(latest?.({})).resolves.toEqual({ address: 'anchor' });
    expect(testState.connectToForge).toHaveBeenCalledWith('wss://host.example', 'saved-key');
    expect(testState.requestForgeCredential).not.toHaveBeenCalled();
    expect(start).toHaveBeenCalledOnce();
    expect(testState.destroy).toHaveBeenCalledOnce();
  });

  it('removes only an unused key after a quota refusal and retains a created board after a failed start', async () => {
    testState.hostBoardOnForge.mockRejectedValueOnce(new ForgeBoardLimitError()).mockResolvedValueOnce({
      address: 'anchor',
      start: async () => {
        throw new Error('offline');
      },
    });
    await render(true);
    await expect(latest?.({})).rejects.toBeInstanceOf(ForgeBoardLimitError);
    expect(testState.account.forgeHosting).toEqual({ authKeys: { 'wss://host.example': 'saved-key' }, boards: {} });
    await expect(latest?.({})).resolves.toEqual({ address: 'anchor', startError: 'offline' });
    // Creation is recorded, so the board is listed as the account's even if subscribing to it fails.
    expect(testState.account.forgeHosting).toMatchObject({ boards: { anchor: { anchorPrivateKey: 'private', created: true } } });
    expect(testState.destroy).toHaveBeenCalledTimes(2);
  });

  it('does not issue credentials on a network error', async () => {
    testState.connectToForge.mockRejectedValue(new Error('Forge did not answer'));
    await render(true);
    await expect(latest?.({})).rejects.toThrow('Forge did not answer');
    expect(testState.requestForgeCredential).not.toHaveBeenCalled();
  });

  it('renews a rejected key and surfaces a failed verification', async () => {
    testState.connectToForge.mockRejectedValue(new Error('Unauthorized'));
    testState.requestForgeCredential.mockRejectedValue(new Error('Anti-spam check failed'));
    await render(true);
    await expect(latest?.({})).rejects.toThrow('Anti-spam check failed');
  });
});

describe('useForgeBoard', () => {
  let board: ReturnType<typeof useForgeBoard>;
  const BoardProbe = ({ address }: { address: string }) => {
    board = useForgeBoard(address);
    return null;
  };
  const renderBoard = async (address: string) => {
    await act(async () => {
      root.render(createElement(BoardProbe, { address }));
    });
  };

  beforeEach(() => {
    testState.connectToForge.mockReset();
    testState.destroy.mockReset();
    testState.destroy.mockResolvedValue(undefined);
    testState.account.forgeHosting = {
      authKeys: { 'wss://host.example': 'saved-key' },
      boards: { '12D3KooWBoard': { forgeRpcUrl: 'wss://host.example', anchorPrivateKey: 'anchor-key', createdAt: 1 } },
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('stays off for a board the account does not host there', async () => {
    await renderBoard('12D3KooWOther');
    expect(board.state).toEqual({ status: 'off' });
    expect(testState.connectToForge).not.toHaveBeenCalled();
  });

  it('opens the board on its host, edits it there, and closes the client on unmount', async () => {
    const hosted = {
      address: '12D3KooWBoard',
      title: 'Tech',
      settings: { challenges: [] as unknown[] },
      clients: { circular: undefined as unknown },
      edit: vi.fn(async (edit: { settings: { challenges: unknown[] } }) => {
        hosted.settings = edit.settings;
      }),
    };
    hosted.clients.circular = hosted;
    const createCommunity = vi.fn().mockResolvedValue(hosted);
    testState.connectToForge.mockResolvedValue({ pkc: { createCommunity, destroy: testState.destroy } });
    await renderBoard('12D3KooWBoard');

    expect(testState.connectToForge).toHaveBeenCalledWith('wss://host.example', 'saved-key');
    expect(createCommunity).toHaveBeenCalledWith({ address: '12D3KooWBoard' });
    expect(board.state).toEqual({ status: 'connected', community: { address: '12D3KooWBoard', title: 'Tech', settings: { challenges: [] } } });

    const challenges = [{ name: '@bitsocial/spam-blocker-challenge' }];
    await act(async () => board.edit({ settings: { challenges } }));
    expect(hosted.edit).toHaveBeenCalledWith({ settings: { challenges } });
    expect(board.state).toMatchObject({ status: 'connected', community: { settings: { challenges } } });

    act(() => root.unmount());
    expect(testState.destroy).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });

  it('closes a host connection when the first board update never arrives', async () => {
    vi.useFakeTimers();
    try {
      testState.connectToForge.mockResolvedValue({ pkc: { createCommunity: () => new Promise(() => {}), destroy: testState.destroy } });
      await renderBoard('12D3KooWBoard');
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_001);
      });
      expect(board.state.status).toBe('failed');
      expect(testState.destroy).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it('reports a board the host could not open and reconnects on request', async () => {
    testState.connectToForge.mockResolvedValue({
      pkc: { createCommunity: vi.fn().mockRejectedValue({ message: 'not your community at wss://host.example/saved-key' }), destroy: testState.destroy },
      challenges: {},
    });
    await renderBoard('12D3KooWBoard');
    expect(board.state).toEqual({ status: 'failed', error: 'not your community at [redacted]' });
    testState.connectToForge.mockResolvedValue({
      pkc: { createCommunity: vi.fn().mockResolvedValue({ title: 'Tech', settings: {} }), destroy: testState.destroy },
    });
    await act(async () => board.retry());
    expect(testState.destroy).toHaveBeenCalledOnce();
    expect(board.state).toMatchObject({ status: 'connected', community: { title: 'Tech' } });
  });
});
