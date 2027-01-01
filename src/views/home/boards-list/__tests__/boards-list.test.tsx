import * as React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useCreateBoardModalStore from '../../../../stores/use-create-board-modal-store';
import useBoardsFilterStore from '../../../../stores/use-boards-filter-store';
import useFramesStore from '../../../../stores/use-frames-store';
import { registerDirectoryCandidates } from '../../../../lib/utils/directory-list-lookup-utils';
import { getBoardCategoryFromSearch } from '../../../../lib/utils/board-category-utils';
import BoardsList from '../boards-list';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const testState = vi.hoisted(() => ({
  accountCommunityAddresses: ['moderated.bso'],
  showDisclaimerModal: vi.fn(),
  openDirectoryModal: vi.fn(),
  framesAvailable: true,
  multiboards: [] as Array<{ id: string; name: string; boards: string[] }>,
  ownBoards: [] as Array<{ address: string; title?: string; aliases: string[] }>,
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../../../hooks/use-frames', () => ({ useFramesAvailable: () => testState.framesAvailable }));
vi.mock('../../../../hooks/use-account-community-addresses', () => ({
  useAccountCommunityAddresses: () => testState.accountCommunityAddresses,
}));
vi.mock('../../../../hooks/use-own-boards', async () => ({
  ...(await vi.importActual<typeof import('../../../../hooks/use-own-boards')>('../../../../hooks/use-own-boards')),
  useOwnBoards: () => testState.ownBoards,
}));
vi.mock('../../../../hooks/use-directories', () => ({ useDirectoriesState: () => ({ error: null }) }));
vi.mock('../../../../hooks/use-saved-multiboards', () => ({ useSavedMultiboards: () => testState.multiboards }));
vi.mock('../../../../stores/use-disclaimer-modal-store', () => ({
  DISCLAIMER_ACCEPTED_KEY: '5chan-disclaimer-accepted',
  default: (selector: (state: { showDisclaimerModal: typeof testState.showDisclaimerModal }) => unknown) => selector(testState),
}));
vi.mock('../../../../stores/use-directory-modal-store', () => ({
  default: (selector: (state: { openDirectoryModal: typeof testState.openDirectoryModal }) => unknown) => selector(testState),
}));

const directories = [{ address: 'music.bso', title: '/mu/ - Music', directoryCode: 'mu' }];
const multiboards = [
  ['All 5chan Directories', '/all'],
  ['Subscriptions', '/subs'],
  ['boards_you_moderate_nav', '/mod'],
] as const;

const Location = () => <output data-testid='location'>{useLocation().pathname}</output>;

let container: HTMLDivElement;
let root: Root;

const renderBoards = (boards = directories) => {
  act(() => {
    root.render(
      <MemoryRouter>
        <BoardsList multisub={boards} />
        <Location />
      </MemoryRouter>,
    );
  });
};

const getLink = (name: string) => {
  const link = Array.from(container.querySelectorAll('a')).find((element) => element.textContent === name);
  expect(link).toBeDefined();
  return link!;
};

const clickButton = (name: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((element) => element.textContent === name);
  expect(button).toBeDefined();
  act(() => button!.click());
};

describe('homepage board catalog links', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useBoardsFilterStore.setState({ useCatalogLinks: false, boardFilter: 'all' });
    useFramesStore.setState({ useFrames: false });
    testState.framesAvailable = true;
    testState.accountCommunityAddresses = ['moderated.bso'];
    testState.multiboards = [];
    testState.ownBoards = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('opens the create board dialog from the homepage without choosing a directory or changing routes', () => {
    renderBoards();
    clickButton('create_board');
    expect(useCreateBoardModalStore.getState()).toMatchObject({ showModal: true, directoryCode: undefined });
    expect(container.querySelector('output')?.textContent).toBe('/');
    useCreateBoardModalStore.getState().closeCreateBoardModal();
  });

  it('shows published titles and new codes, drops retired boards, and keeps unpublished proposals', () => {
    const boards = [{ address: 'new.bso', directoryCode: 'newcode', title: '/newcode/ - New directory' }];
    registerDirectoryCandidates(boards, [], ['mu', 'h', 'newcode']);
    renderBoards(boards);
    expect(getLink('New directory').getAttribute('href')).toBe('/newcode');
    expect(container.textContent).not.toContain('Music');
    expect(Array.from(container.querySelectorAll('a')).some((link) => link.textContent === 'Hentai')).toBe(false);
    act(() => getLink('Cosplay & EGL').click());
    expect(testState.openDirectoryModal).toHaveBeenCalledOnce();
  });

  it('opens the board when Other contains only a code which is also a category name', () => {
    renderBoards([{ address: 'art_board.bso', directoryCode: 'creative', title: '/creative/ - New art' }]);
    const target = new URL(getLink('Other').href);
    expect(target.pathname).toBe('/all');
    expect(getBoardCategoryFromSearch(target.search)).toMatchObject({ custom: true, directoryCodes: ['creative'], slug: '/creative/' });
  });

  it('toggles every multiboard and directory link through Use Catalog', () => {
    renderBoards();

    const expectLinks = (suffix: string) => {
      for (const [name, path] of multiboards) {
        expect(getLink(name).getAttribute('href')).toBe(`${path}${suffix}`);
      }
      expect(getLink('Music').getAttribute('href')).toBe(`/mu${suffix}`);
    };

    expectLinks('');
    clickButton('filter ▼');
    clickButton('use_catalog');
    expectLinks('/catalog');
    expect(localStorage.getItem('5chan-boards-use-catalog')).toBe('true');

    clickButton('filter ▼');
    clickButton('use_catalog');
    expectLinks('');

    expect(localStorage.getItem('5chan-boards-use-catalog')).toBe('false');
  });

  it('offers a checked, persistent frames preference on desktop', () => {
    renderBoards();
    clickButton('filter ▼');
    clickButton('use_frames');
    expect(useFramesStore.getState().useFrames).toBe(true);
    expect(JSON.parse(localStorage.getItem('5chan-frames')!).useFrames).toBe(true);
    clickButton('filter ▼');
    const option = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'use_frames');
    expect(option?.getAttribute('aria-pressed')).toBe('true');
    clickButton('use_frames');
    expect(useFramesStore.getState().useFrames).toBe(false);
  });

  it('does not offer frames on mobile, even with a saved desktop preference', () => {
    testState.framesAvailable = false;
    useFramesStore.setState({ useFrames: true });
    renderBoards();
    clickButton('filter ▼');
    expect(container.textContent).not.toContain('use_frames');
    expect(container.textContent).toContain('use_catalog');
  });

  it.each(multiboards)('opens the catalog from %s when the preference is enabled', (name, path) => {
    useBoardsFilterStore.setState({ useCatalogLinks: true });
    renderBoards();

    act(() => getLink(name).click());

    expect(container.querySelector('[data-testid="location"]')?.textContent).toBe(`${path}/catalog`);
    expect(testState.showDisclaimerModal).not.toHaveBeenCalled();
  });

  it('lists the boards the account owns under their own heading, with any board filter', () => {
    renderBoards();
    expect(container.textContent).not.toContain('your_boards');

    testState.ownBoards = [
      { address: '12D3KooWForgeBoard', title: 'Retro Computing', aliases: ['12D3KooWForgeBoard'] },
      { address: 'self-hosted.bso', aliases: ['self-hosted.bso'] },
    ];
    renderBoards();
    expect(Array.from(container.querySelectorAll('h3')).map((heading) => heading.textContent)).toContain('your_boards');
    expect(getLink('Retro Computing').getAttribute('href')).toBe('/12D3KooWForgeBoard');
    expect(getLink('self-hosted.bso').getAttribute('href')).toBe('/self-hosted.bso');

    // The worksafe filter drops the multiboards that share the column, not the user's own boards.
    act(() => useBoardsFilterStore.setState({ boardFilter: 'worksafe' }));
    expect(container.textContent).not.toContain('Multiboards');
    expect(getLink('Retro Computing').getAttribute('href')).toBe('/12D3KooWForgeBoard');
  });

  it('keeps the moderated multiboard hidden when the account moderates no boards', () => {
    testState.accountCommunityAddresses = [];
    useBoardsFilterStore.setState({ useCatalogLinks: true });
    renderBoards();

    expect(container.textContent).not.toContain('boards_you_moderate_nav');
  });
  it('lists the saved multiboards under the multiboards heading', () => {
    testState.multiboards = [{ id: 'tech', name: 'Tech', boards: ['g'] }];
    renderBoards();

    expect(getLink('Tech').getAttribute('href')).toBe('/all?c=@tech');

    act(() => useBoardsFilterStore.setState({ useCatalogLinks: true }));
    expect(getLink('Tech').getAttribute('href')).toBe('/all/catalog?c=@tech');
  });
});
