import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getOwnBoardLabel, isOwnBoard, useOwnBoardAddresses, useOwnBoards } from '../use-own-boards';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  account: undefined as Record<string, unknown> | undefined,
  communities: {} as Record<string, unknown>,
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts', () => ({
  default: (selector: (state: unknown) => unknown) =>
    selector({ activeAccountId: testState.account ? 'account-1' : undefined, accounts: testState.account ? { 'account-1': testState.account } : {} }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities', () => ({
  default: (selector: (state: { communities: typeof testState.communities }) => unknown) => selector({ communities: testState.communities }),
}));

let latestValue: unknown;
let container: HTMLDivElement;
let root: Root;

const HookHarness = ({ useValue }: { useValue: () => unknown }) => {
  latestValue = useValue();
  return null;
};

const renderHookValue = (useValue: () => unknown) => {
  act(() => root.render(createElement(HookHarness, { useValue })));
  return latestValue;
};

describe('useOwnBoards', () => {
  beforeEach(() => {
    testState.account = undefined;
    testState.communities = {};
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('lists nothing without an account or without boards of its own', () => {
    expect(renderHookValue(useOwnBoardAddresses)).toEqual([]);
    testState.account = { communities: { 'moderated.bso': { role: { role: 'moderator' } } }, subscriptions: ['subscribed.bso'] };
    expect(renderHookValue(useOwnBoardAddresses)).toEqual([]);
  });

  it('lists a board hosted on Forge before its record has loaded, and boards the account owns elsewhere, once each', () => {
    testState.account = {
      communities: {
        '12D3KooWForgeBoard': { role: { role: 'owner' } },
        'self-hosted.bso': { role: { role: 'owner' } },
        'admin-only.bso': { role: { role: 'admin' } },
      },
      forgeHosting: { boards: { '12D3KooWNewBoard': {}, '12D3KooWForgeBoard': {} } },
      subscriptions: ['12D3KooWNewBoard'],
    };
    expect(renderHookValue(useOwnBoardAddresses)).toEqual(['12D3KooWForgeBoard', '12D3KooWNewBoard', 'self-hosted.bso']);
  });

  it('leaves out a key saved for a board Forge never created', () => {
    // The key is saved before creation and kept when it fails; the app subscribes only after it succeeds.
    testState.account = { forgeHosting: { boards: { '12D3KooWFailedAttempt': {}, '12D3KooWForgeBoard': {} } }, subscriptions: ['12D3KooWForgeBoard'] };
    expect(renderHookValue(useOwnBoardAddresses)).toEqual(['12D3KooWForgeBoard']);
  });

  it('lists a board Forge confirmed it created even when subscribing to it failed', () => {
    // Forge's answer is recorded with the key, so the list does not depend on the subscription that follows.
    testState.account = { forgeHosting: { boards: { '12D3KooWFailedAttempt': {}, '12D3KooWForgeBoard': { created: true } } }, subscriptions: [] };
    expect(renderHookValue(useOwnBoardAddresses)).toEqual(['12D3KooWForgeBoard']);
  });

  it('gives each board its title once the record has one', () => {
    testState.account = { forgeHosting: { boards: { '12D3KooWForgeBoard': {}, '12D3KooWNewBoard': {} } }, subscriptions: ['12D3KooWForgeBoard', '12D3KooWNewBoard'] };
    testState.communities = { '12D3KooWForgeBoard': { address: '12D3KooWForgeBoard', publicKey: '12D3KooWForgeBoard', title: ' Retro Computing ' } };
    expect(renderHookValue(useOwnBoards)).toEqual([
      { address: '12D3KooWForgeBoard', title: 'Retro Computing', aliases: ['12D3KooWForgeBoard'] },
      { address: '12D3KooWNewBoard', title: undefined, aliases: ['12D3KooWNewBoard'] },
    ]);
  });

  it('lists a board with a name once, under its name, though Forge hosting saved it under its key', () => {
    testState.account = {
      communities: { 'retro.bso': { role: { role: 'owner' } } },
      forgeHosting: { boards: { '12D3KooWForgeBoard': {} } },
      subscriptions: ['12D3KooWForgeBoard'],
    };
    // The store keys a record by its public key, and the record's address is its name.
    testState.communities = { '12D3KooWForgeBoard': { address: 'retro.bso', publicKey: '12D3KooWForgeBoard', title: 'Retro Computing' } };
    const boards = renderHookValue(useOwnBoards) as ReturnType<typeof useOwnBoards>;
    expect(boards).toEqual([{ address: 'retro.bso', title: 'Retro Computing', aliases: ['12D3KooWForgeBoard', 'retro.bso'] }]);
    expect(isOwnBoard(boards, '12D3KooWForgeBoard')).toBe(true);
    expect(isOwnBoard(boards, 'retro.bso')).toBe(true);
    expect(isOwnBoard(boards, 'other.bso')).toBe(false);
    expect(isOwnBoard(boards, undefined)).toBe(false);
  });

  it('knows a board by the name in its record when only its key is saved', () => {
    // No owner role under the name: the role is written only once the record lists this account.
    testState.account = { forgeHosting: { boards: { '12D3KooWForgeBoard': { created: true } } }, subscriptions: ['retro.bso'] };
    testState.communities = { '12D3KooWForgeBoard': { address: 'retro.bso', name: 'retro.bso', publicKey: '12D3KooWForgeBoard', title: 'Retro Computing' } };
    const boards = renderHookValue(useOwnBoards) as ReturnType<typeof useOwnBoards>;
    expect(boards).toEqual([{ address: '12D3KooWForgeBoard', title: 'Retro Computing', aliases: ['12D3KooWForgeBoard', 'retro.bso'] }]);
    expect(isOwnBoard(boards, 'retro.bso')).toBe(true);
  });

  it('leaves out a name that does not point at the board', () => {
    testState.account = { forgeHosting: { boards: { '12D3KooWForgeBoard': { created: true } } }, subscriptions: [] };
    testState.communities = { '12D3KooWForgeBoard': { name: 'someone-elses.bso', nameResolved: false, publicKey: '12D3KooWForgeBoard' } };
    const boards = renderHookValue(useOwnBoards) as ReturnType<typeof useOwnBoards>;
    expect(boards).toEqual([{ address: '12D3KooWForgeBoard', title: undefined, aliases: ['12D3KooWForgeBoard'] }]);
    expect(isOwnBoard(boards, 'someone-elses.bso')).toBe(false);
  });
});

describe('getOwnBoardLabel', () => {
  it('uses the title, cut to fit the boards bar, and falls back to the short address', () => {
    expect(getOwnBoardLabel({ address: '12D3KooWForgeBoard', title: 'Retro Computing' })).toBe('Retro Computing');
    expect(getOwnBoardLabel({ address: '12D3KooWForgeBoard', title: 'A board with a title far too long for a bar' })).toBe('A board with a title far too l…');
    expect(getOwnBoardLabel({ address: 'self-hosted.bso' })).toBe('self-hosted.bso');
    expect(getOwnBoardLabel({ address: '12D3KooWMjE5HR7Bd1iajA61K328qEUS7aYAoFPxFX17wxPSoe2A' })).toBe('MjE5HR7Bd1ia');
  });
});
