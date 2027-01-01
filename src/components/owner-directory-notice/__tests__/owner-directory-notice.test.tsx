import * as React from 'react';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import OwnerDirectoryNotice from '..';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BOARD = '12D3KooWForgeBoard';
const modQueue = [{ type: 'mod-queue', pendingApproval: true }];

const testState = vi.hoisted(() => ({
  account: {} as Record<string, unknown>,
  communities: {} as Record<string, unknown>,
  directories: [] as Array<{ address: string; directoryCode?: string; title?: string }>,
  directoryDefaults: {} as Record<string, unknown>,
  // The board each directory opens right now.
  hosts: {} as Record<string, string | undefined>,
}));

vi.mock('react-i18next', () => ({
  // Renders the component slots too, so their links can be checked.
  Trans: ({ i18nKey, values, components }: { i18nKey: string; values?: { boardIdentifier?: string }; components?: Record<string, React.ReactElement> }) =>
    createElement(
      'span',
      null,
      `${i18nKey}:${values?.boardIdentifier}`,
      ...Object.values(components ?? {}).map((component, index) => React.cloneElement(component, { key: index })),
    ),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts', () => ({
  default: (selector: (state: unknown) => unknown) => selector({ activeAccountId: 'account-1', accounts: { 'account-1': testState.account } }),
}));
vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities', () => ({
  default: (selector: (state: { communities: typeof testState.communities }) => unknown) => selector({ communities: testState.communities }),
}));
vi.mock('../../../hooks/use-directories', async () => ({
  ...(await vi.importActual<typeof import('../../../hooks/use-directories')>('../../../hooks/use-directories')),
  useDirectories: () => testState.directories,
  useDirectoryDefaults: () => ({ directories: testState.directoryDefaults }),
}));

vi.mock('../../../hooks/use-resolved-community-address', () => ({
  useResolvedCommunityAddress: (directoryCode?: string) => (directoryCode ? testState.hosts[directoryCode] : undefined),
}));

let container: HTMLDivElement;
let root: Root;

const render = () => act(() => root.render(createElement(MemoryRouter, null, createElement(OwnerDirectoryNotice, { communityAddress: BOARD }))));
const getHrefs = () => Array.from(container.querySelectorAll('a')).map((link) => link.getAttribute('href'));

describe('OwnerDirectoryNotice', () => {
  beforeEach(() => {
    testState.account = { communities: { [BOARD]: { role: { role: 'owner' } } } };
    testState.directoryDefaults = { biz: { features: { pseudonymityMode: 'per-post' }, rules: ['Stay on topic.'] }, g: { rules: ['Technology only.'] } };
    // Another board holds /biz/, so this one opens at its own address.
    testState.directories = [{ address: 'business-and-finance.bso', directoryCode: 'biz', title: '/biz/ - Business & Finance' }];
    testState.hosts = { biz: 'business-and-finance.bso' };
    testState.communities = {
      [BOARD]: {
        address: BOARD,
        features: { pseudonymityMode: 'per-post' },
        rules: ['Stay on topic.'],
        challenges: modQueue,
      },
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('tells the owner of a board set up for a directory where to submit it and that voting needs a pass', () => {
    render();
    expect(container.textContent).toContain('board_owner_directory_notice:biz');
    expect(getHrefs()).toEqual([`/biz/directory?submit=${BOARD}`, '/pass']);
  });

  it('says nothing to anyone but the owner', () => {
    testState.account = {};
    render();
    expect(container.textContent).toBe('');

    testState.account = { communities: { [BOARD]: { role: { role: 'moderator' } } }, subscriptions: [BOARD] };
    render();
    expect(container.textContent).toBe('');
  });

  it('shows it for a board just created on Forge, before the owner role is known', () => {
    testState.account = { forgeHosting: { boards: { [BOARD]: {} } }, subscriptions: [BOARD] };
    render();
    expect(container.textContent).toContain('board_owner_directory_notice:biz');
  });

  it('says nothing for a board of its own, or once the board is the one its directory opens', () => {
    (testState.communities[BOARD] as { rules: string[] }).rules = ['My own rules.'];
    render();
    expect(container.textContent).toBe('');

    (testState.communities[BOARD] as { rules: string[] }).rules = ['Stay on topic.'];
    testState.hosts = { biz: BOARD };
    render();
    expect(container.textContent).toBe('');
  });

  it('goes by the board the directory opens now, not by the board ranked first in it', () => {
    // Ranked first, but offline or short of the requirements: the directory opens another board.
    testState.directories = [{ address: BOARD, directoryCode: 'biz', title: '/biz/ - Business & Finance' }];
    testState.hosts = { biz: 'business-and-finance.bso' };
    render();
    expect(container.textContent).toContain('board_owner_directory_notice:biz');

    // Ranked second, but the first board is offline: the directory already opens this one.
    testState.directories = [{ address: 'business-and-finance.bso', directoryCode: 'biz', title: '/biz/ - Business & Finance' }];
    testState.hosts = { biz: BOARD };
    render();
    expect(container.textContent).toBe('');
  });
});
