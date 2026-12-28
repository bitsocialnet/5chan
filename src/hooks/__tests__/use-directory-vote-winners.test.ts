import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDirectoryVoteWinners } from '../use-directory-vote-winners';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const mocks = vi.hoisted(() => ({ account: undefined as unknown, idle: [] as Array<() => void>, stop: vi.fn(), watch: vi.fn() }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useAccount: () => mocks.account }));
vi.mock('../../lib/utils/preload-utils', () => ({ scheduleIdlePreload: (callback: () => void) => mocks.idle.push(callback) }));
vi.mock('../use-vote-tally', () => ({ watchVotedBoards: mocks.watch }));

const helia = {};
const p2pAccount = { pkc: { clients: { libp2pJsClients: { libp2pjs: { heliaNode: helia } } } } };

const Harness = () => {
  useDirectoryVoteWinners();
  return null;
};

describe('useDirectoryVoteWinners', () => {
  let root: Root;
  const render = () => act(async () => root.render(createElement(Harness)));
  const runIdle = () =>
    act(async () => {
      for (const callback of mocks.idle.splice(0)) callback();
      await vi.dynamicImportSettled();
    });

  beforeEach(() => {
    vi.clearAllMocks();
    mocks.watch.mockReturnValue(mocks.stop);
    mocks.idle = [];
    root = createRoot(document.createElement('div'));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
  });

  it('follows votes once the browser is idle and stops with the app', async () => {
    mocks.account = p2pAccount;
    await render();
    expect(mocks.watch).not.toHaveBeenCalled();

    await runIdle();
    expect(mocks.watch).toHaveBeenCalledWith({ helia, nameResolvers: undefined });

    await act(async () => root.unmount());
    expect(mocks.stop).toHaveBeenCalledOnce();
    root = createRoot(document.createElement('div'));
  });

  it('does nothing for an account without a peer-to-peer node', async () => {
    mocks.account = {};
    await render();
    await runIdle();

    expect(mocks.watch).not.toHaveBeenCalled();
  });
});
