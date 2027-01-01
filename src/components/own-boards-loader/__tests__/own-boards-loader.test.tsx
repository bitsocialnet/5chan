import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OwnBoardsLoader from '..';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testState = vi.hoisted(() => ({ ownBoardAddresses: [] as string[], useCommunities: vi.fn() }));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({ useCommunities: testState.useCommunities }));
vi.mock('../../../hooks/use-own-boards', () => ({ useOwnBoardAddresses: () => testState.ownBoardAddresses }));
vi.mock('../../../hooks/use-directories', async () => ({
  ...(await vi.importActual<typeof import('../../../hooks/use-directories')>('../../../hooks/use-directories')),
  useDirectories: () => [],
}));

let container: HTMLDivElement;
let root: Root;

describe('OwnBoardsLoader', () => {
  beforeEach(() => {
    testState.useCommunities.mockReset();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('loads nothing for an account without boards of its own', () => {
    testState.ownBoardAddresses = [];
    act(() => root.render(createElement(OwnBoardsLoader)));
    expect(testState.useCommunities).not.toHaveBeenCalled();
  });

  it('loads each own board once, without keeping it updating', () => {
    testState.ownBoardAddresses = ['12D3KooWForgeBoard', 'retro.bso'];
    act(() => root.render(createElement(OwnBoardsLoader)));
    expect(testState.useCommunities).toHaveBeenCalledWith({ communities: [{ publicKey: '12D3KooWForgeBoard' }, { name: 'retro.bso' }], autoUpdate: false });
    expect(container.textContent).toBe('');
  });
});
