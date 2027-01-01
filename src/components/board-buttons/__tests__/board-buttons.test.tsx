import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesktopBoardButtons, BracketedCatalogButton, MobileBoardButtons } from '../board-buttons';
import useThreadLiveUpdatesStore from '../../../stores/use-thread-live-updates-store';
import useHiddenCatalogThreadsStore from '../../../stores/use-hidden-catalog-threads-store';
import useMultiboardModalStore from '../../../stores/use-multiboard-modal-store';
import { clearStableLastVisitTimeFilterName, LAST_VISIT_STORAGE_KEY } from '../../../lib/utils/time-filter-utils';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type DirectoryEntry = {
  address: string;
  directoryCode?: string;
  features?: { requirePostLinkIsMedia?: boolean };
  name?: string;
  nsfw?: boolean;
  publicKey?: string;
  title?: string;
};

const testState = vi.hoisted(() => ({
  account: { blockedCids: {} as Record<string, boolean>, subscriptions: [] as string[] },
  accountAuthorAddress: 'account-address',
  multiboards: [] as Array<{ id: string; name: string; boards: string[] }>,
  communitiesByAddress: {} as Record<string, { pageSorts?: object; roles?: Record<string, { role: string }>; settings?: Record<string, unknown> }>,
  accountCommunityAddresses: [] as string[],
  accountComment: undefined as { communityAddress?: string } | undefined,
  alertThresholdUnit: 'minutes' as 'hours' | 'minutes',
  alertThresholdValue: 5,
  boardHasArchive: true,
  commentsByCid: {} as Record<string, any>,
  directories: [
    { address: 'music-posting.bso', features: {}, name: 'music-posting.bso', publicKey: 'music-public-key', title: '/mu/ - Music' },
    { address: 'tech-posting.bso', features: { requirePostLinkIsMedia: true }, title: '/g/ - Technology' },
  ] as DirectoryEntry[],
  enableInfiniteScroll: false,
  filter: 'all' as 'all' | 'nsfw' | 'sfw',
  filteredCount: 0,
  filteredDirectoryAddresses: ['music-posting.bso', 'tech-posting.bso'] as string[],
  hiddenThreadsByScope: {} as Record<string, Array<{ cid: string }>>,
  imageSize: 'Small' as 'Small' | 'Large',
  isMobile: true,
  linkCount: 3,
  navigateMock: vi.fn(),
  pageNumber: 7 as number | null,
  resetMock: vi.fn(),
  resolvedCommunityAddress: 'music-posting.bso' as string | undefined,
  searchText: '',
  setAlertThresholdMock: vi.fn(),
  setFilterMock: vi.fn(),
  setImageSizeMock: vi.fn(),
  setShowOPCommentMock: vi.fn(),
  setSortTypeMock: vi.fn(),
  setViewModeMock: vi.fn(),
  showOPComment: false,
  sortType: 'active' as 'active' | 'new' | 'replyCount',
  subscribeMock: vi.fn(),
  subscribed: false,
  unsubscribeMock: vi.fn(),
  useCommentCalls: [] as Array<{ commentCid?: string; community?: { name?: string; publicKey?: string } }>,
  viewMode: 'compact' as 'compact' | 'feed',
}));

function useCatalogFiltersStoreMock<T>(selector?: (state: { filteredCount: number; searchText: string }) => T) {
  const state = {
    filteredCount: testState.filteredCount,
    searchText: testState.searchText,
  };
  return selector ? selector(state) : (state as T);
}

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => testState.navigateMock,
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useAccountComment: () => testState.accountComment,
  useAccountComments: () => ({ accountComments: [] }),
  useComment: ({ commentCid, community }: { commentCid?: string; community?: { name?: string; publicKey?: string } }) => {
    testState.useCommentCalls.push({ commentCid, community });
    return commentCid ? testState.commentsByCid[commentCid] : undefined;
  },
  useSubscribe: () => ({
    subscribe: testState.subscribeMock,
    subscribed: testState.subscribed,
    unsubscribe: testState.unsubscribeMock,
  }),
}));

vi.mock('../../../hooks/use-account-community-addresses', () => ({
  useAccountCommunityAddresses: () => testState.accountCommunityAddresses,
}));

vi.mock('../../../hooks/use-filtered-directory-addresses', () => ({
  useFilteredDirectoryAddresses: () => testState.filteredDirectoryAddresses,
}));

vi.mock('../../../hooks/use-hidden-catalog-threads', () => ({
  default: ({ communityAddresses }: { communityAddresses: string[] }) => {
    const scopeKey = communityAddresses.filter(Boolean).slice().sort().join('\u0000');
    return {
      hiddenCatalogThreads: testState.hiddenThreadsByScope[scopeKey] || [],
      hiddenThreadCandidates: testState.hiddenThreadsByScope[scopeKey] || [],
      isLoadingHiddenCatalogThreads: false,
      scopeKey,
    };
  },
}));

vi.mock('../../../hooks/use-post-page-number', () => ({
  usePostPageNumber: () => testState.pageNumber,
}));

vi.mock('../../../hooks/use-directories', () => ({
  findDirectoryByAddress: (directories: DirectoryEntry[], address?: string) =>
    directories.find((entry) => address && [entry.address, entry.name, entry.publicKey, entry.directoryCode].includes(address)),
  useDirectories: () => testState.directories,
  useDirectoryByAddress: (address: string | undefined) => testState.directories.find((entry) => entry.address === address),
}));

vi.mock('../../../hooks/use-active-account-field', () => ({
  useActiveAccountField: <T,>(selector: (account: { author: { address: string }; multiboards: typeof testState.multiboards }) => T) =>
    selector({ author: { address: testState.accountAuthorAddress }, multiboards: testState.multiboards }),
}));

vi.mock('../../../hooks/use-stable-community', () => ({
  useCommunityField: <T,>(address: string | undefined, selector: (community: unknown) => T) =>
    address && testState.communitiesByAddress[address] ? selector(testState.communitiesByAddress[address]) : undefined,
}));

vi.mock('../../../hooks/use-board-has-archive', () => ({
  useBoardHasArchive: () => testState.boardHasArchive,
}));

vi.mock('../../../hooks/use-resolved-community-address', () => ({
  useResolvedCommunityAddress: () => testState.resolvedCommunityAddress,
}));

vi.mock('../../../stores/use-catalog-filters-store', () => ({
  default: useCatalogFiltersStoreMock,
}));

vi.mock('../../../stores/use-catalog-style-store', () => ({
  default: () => ({
    imageSize: testState.imageSize,
    setImageSize: testState.setImageSizeMock,
    setShowOPComment: testState.setShowOPCommentMock,
    showOPComment: testState.showOPComment,
  }),
}));

vi.mock('../../../stores/use-feed-reset-store', () => ({
  default: (selector: (state: { reset: typeof testState.resetMock }) => unknown) =>
    selector({
      reset: testState.resetMock,
    }),
}));

vi.mock('../../../stores/use-sorting-store', () => ({
  default: (selector?: (state: { setSortType: typeof testState.setSortTypeMock; sortType: typeof testState.sortType }) => unknown) => {
    const state = {
      setSortType: testState.setSortTypeMock,
      sortType: testState.sortType,
    };
    return selector ? selector(state) : state;
  },
}));

vi.mock('../../../stores/use-all-feed-filter-store', () => ({
  default: () => ({
    filter: testState.filter,
    setFilter: testState.setFilterMock,
  }),
}));

vi.mock('../../../stores/use-mod-queue-store', () => ({
  default: () => ({
    alertThresholdUnit: testState.alertThresholdUnit,
    alertThresholdValue: testState.alertThresholdValue,
    setAlertThreshold: testState.setAlertThresholdMock,
    setViewMode: testState.setViewModeMock,
    viewMode: testState.viewMode,
  }),
}));

vi.mock('../../../stores/use-feed-view-settings-store', () => ({
  default: (selector: (state: { enableInfiniteScroll: boolean }) => unknown) =>
    selector({
      enableInfiniteScroll: testState.enableInfiniteScroll,
    }),
}));

vi.mock('../../../hooks/use-count-links-in-replies', () => ({
  default: () => testState.linkCount,
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../../catalog-filters/catalog-filters', () => ({
  default: () => createElement('div', { 'data-testid': 'catalog-filters' }, 'catalog-filters'),
}));

vi.mock('../../catalog-search/catalog-search', () => ({
  default: () => createElement('div', { 'data-testid': 'catalog-search' }, 'catalog-search'),
}));

vi.mock('../../tooltip/tooltip', () => ({
  default: ({ content, children }: { content: string; children: React.ReactNode }) =>
    createElement('span', { 'data-content': content, 'data-testid': 'tooltip' }, children),
}));

vi.mock('../../mod-queue-button/mod-queue-button', () => ({
  ModQueueButton: ({ boardIdentifier, isMobile }: { boardIdentifier?: string; isMobile?: boolean }) =>
    createElement('div', { 'data-mobile': String(!!isMobile), 'data-testid': 'mod-queue-button' }, boardIdentifier || 'global-mod-queue'),
}));

let container: HTMLDivElement;
let root: Root;

const renderWithRoute = async (element: React.ReactElement, initialEntry: string) => {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(
          Routes,
          {},
          createElement(Route, { path: '/all', element }),
          createElement(Route, { path: '/all/catalog', element }),
          createElement(Route, { path: '/subs', element }),
          createElement(Route, { path: '/subs/catalog', element }),
          createElement(Route, { path: '/mod', element }),
          createElement(Route, { path: '/mod/catalog', element }),
          createElement(Route, { path: '/mod/queue', element }),
          createElement(Route, { path: '/:boardIdentifier/catalog', element }),
          createElement(Route, { path: '/:boardIdentifier/archive', element }),
          createElement(Route, { path: '/:boardIdentifier/thread/:commentCid', element }),
          createElement(Route, { path: '/:boardIdentifier', element }),
        ),
      ),
    );
  });
};

const clickButton = async (text: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === text);
  await act(async () => {
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

const findButtonLink = (text: string) => Array.from(container.querySelectorAll<HTMLAnchorElement>('a.button')).find((candidate) => candidate.textContent === text);

const changeSelect = async (select: HTMLSelectElement, value: string) => {
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
};

const setTrackedInputValue = (input: HTMLInputElement, value: string) => {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
};

const getScopeKey = (communityAddresses: string[]) => communityAddresses.filter(Boolean).slice().sort().join('\u0000');

describe('BoardButtons', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.account = { blockedCids: {}, subscriptions: [] };
    testState.accountAuthorAddress = 'account-address';
    testState.communitiesByAddress = {};
    testState.accountCommunityAddresses = [];
    testState.accountComment = undefined;
    testState.alertThresholdUnit = 'minutes';
    testState.alertThresholdValue = 5;
    testState.multiboards = [];
    testState.boardHasArchive = true;
    testState.commentsByCid = {};
    testState.directories = [
      { address: 'music-posting.bso', features: {}, name: 'music-posting.bso', publicKey: 'music-public-key', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', features: { requirePostLinkIsMedia: true }, title: '/g/ - Technology' },
    ];
    testState.enableInfiniteScroll = false;
    testState.filter = 'all';
    testState.filteredCount = 0;
    testState.filteredDirectoryAddresses = ['music-posting.bso', 'tech-posting.bso'];
    testState.hiddenThreadsByScope = {};
    testState.imageSize = 'Small';
    testState.isMobile = true;
    testState.linkCount = 3;
    testState.pageNumber = 7;
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.searchText = '';
    testState.showOPComment = false;
    testState.sortType = 'active';
    testState.subscribed = false;
    testState.useCommentCalls = [];
    testState.viewMode = 'compact';
    useThreadLiveUpdatesStore.getState().resetState();
    useHiddenCatalogThreadsStore.setState({ hiddenCommentsByCid: {}, scopeHiddenThreadsCounts: {}, shownScopeKey: null });
    clearStableLastVisitTimeFilterName();
    localStorage.setItem(LAST_VISIT_STORAGE_KEY, String(Date.now()));
    Object.defineProperty(globalThis, 'alert', {
      configurable: true,
      value: vi.fn(),
      writable: true,
    });
    Object.defineProperty(window, 'scrollTo', {
      configurable: true,
      value: vi.fn(),
      writable: true,
    });
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      configurable: true,
      value: 2400,
      writable: true,
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    useHiddenCatalogThreadsStore.setState({ hiddenCommentsByCid: {}, scopeHiddenThreadsCounts: {}, shownScopeKey: null });
    clearStableLastVisitTimeFilterName();
    localStorage.clear();
  });

  it('renders desktop board actions for browsing boards, then searches OPs and triggers refresh, directory, subscribe, and archive flows', async () => {
    await renderWithRoute(createElement(DesktopBoardButtons), '/mu');

    expect(container.querySelector('[data-testid="mod-queue-button"]')?.textContent).toBe('mu');
    expect(container.textContent).toContain('subscribe');
    expect(container.textContent).toContain('directory');
    expect(findButtonLink('catalog')?.getAttribute('href')).toBe('/mu/catalog');
    expect(findButtonLink('directory')?.getAttribute('href')).toBe('/mu/directory');

    const searchInput = container.querySelector<HTMLInputElement>('input[type="text"]');
    expect(searchInput).toBeTruthy();

    await act(async () => {
      if (searchInput) {
        searchInput.value = 'cats';
        searchInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
      }
    });

    expect(testState.navigateMock).toHaveBeenCalledWith('/mu/catalog?q=cats');

    await clickButton('refresh');
    await clickButton('subscribe');
    await clickButton('archive');

    expect(testState.resetMock).toHaveBeenCalledTimes(1);
    expect(testState.subscribeMock).toHaveBeenCalledTimes(1);
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu/archive');
    expect(globalThis.alert).not.toHaveBeenCalled();
  });

  it('hides the archive button without leaving empty brackets on a board without an archive', async () => {
    testState.boardHasArchive = false;

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu');
    expect(container.textContent).not.toContain('archive');
    expect(container.textContent).not.toMatch(/\[\s*\]/);

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu/catalog');
    expect(container.textContent).not.toContain('archive');
    expect(container.textContent).not.toMatch(/\[\s*\]/);

    await renderWithRoute(createElement(MobileBoardButtons), '/mu/catalog');
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'archive')).toBe(false);
  });

  it('does not render the directory button on a full board address route', async () => {
    await renderWithRoute(createElement(DesktopBoardButtons), '/music-posting.bso');

    expect(container.textContent).not.toContain('directory');
  });

  it('does not render catalog or OP search controls on flash upload boards', async () => {
    testState.directories = [
      { address: 'music-posting.bso', features: {}, name: 'music-posting.bso', publicKey: 'music-public-key', title: '/mu/ - Music' },
      { address: 'flash-posting.bso', directoryCode: 'f', title: '/f/ - Flash' },
    ];
    testState.resolvedCommunityAddress = 'flash-posting.bso';

    await renderWithRoute(createElement(DesktopBoardButtons), '/f');

    expect(findButtonLink('catalog')).toBeUndefined();
    expect(container.querySelector('input[type="text"]')).toBeNull();
    expect(container.textContent).not.toMatch(/\[\s*\]/);
  });

  it('does not render bracketed catalog controls on flash upload boards', async () => {
    testState.directories = [{ address: 'flash-posting.bso', directoryCode: 'f', title: '/f/ - Flash' }];

    await renderWithRoute(createElement(BracketedCatalogButton, { address: 'flash-posting.bso' }), '/f');

    expect(container.textContent?.trim()).toBe('');
  });

  it('renders desktop catalog controls and wires sort, style, filter, and refresh updates', async () => {
    testState.filteredCount = 4;

    await renderWithRoute(createElement(DesktopBoardButtons), '/all/catalog?t=24h');

    expect(container.textContent).toContain('filtered_threads');
    expect(container.textContent).toContain('4');
    expect(container.textContent).not.toContain('archive');
    expect(container.querySelector('[data-testid="catalog-filters"]')?.textContent).toBe('catalog-filters');
    expect(container.querySelector('[data-testid="catalog-search"]')?.textContent).toBe('catalog-search');
    expect(findButtonLink('return')?.getAttribute('href')).toBe('/all?t=24h');

    const selects = Array.from(container.querySelectorAll<HTMLSelectElement>('select'));
    expect(selects).toHaveLength(6);

    await changeSelect(selects[0]!, 'replyCount');
    await changeSelect(selects[1]!, 'Large');
    await changeSelect(selects[2]!, 'On');
    await changeSelect(selects[3]!, 'nsfw');
    await changeSelect(selects[4]!, 'video-games');
    await changeSelect(selects[5]!, '1w');
    await clickButton('refresh');

    expect(testState.setSortTypeMock).toHaveBeenCalledWith('replyCount');
    expect(testState.setImageSizeMock).toHaveBeenCalledWith('Large');
    expect(testState.setShowOPCommentMock).toHaveBeenCalledWith(true);
    expect(testState.setFilterMock).toHaveBeenCalledWith('nsfw');
    expect(testState.navigateMock).toHaveBeenCalledWith({ pathname: '/all/catalog', search: '?t=24h&c=video-games' });
    expect(testState.navigateMock).toHaveBeenCalledWith({ pathname: '/all/catalog', search: '?t=1w' });
    expect(testState.resetMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['/all?c=misc', false],
    ['/all?c=japanese-culture', true],
    ['/all', true],
  ])('offers the NSFW filter only where it can narrow the boards: %s', async (route, isOffered) => {
    testState.directories = [
      { address: 'random.bso', directoryCode: 'b', nsfw: true },
      { address: 'politics.bso', directoryCode: 'pol', nsfw: true },
      { address: 'anime.bso', directoryCode: 'a', nsfw: false },
      { address: 'flash.bso', directoryCode: 'f', nsfw: true },
    ];

    await renderWithRoute(createElement(DesktopBoardButtons), route);

    expect(container.querySelector('option[value="sfw"]') !== null).toBe(isOffered);
  });

  it('defaults a category to all threads without putting that in links', async () => {
    await renderWithRoute(createElement(DesktopBoardButtons), '/all?c=misc');

    expect(Array.from(container.querySelectorAll<HTMLSelectElement>('select')).at(-1)?.value).toBe('all');
    expect(findButtonLink('catalog')?.getAttribute('href')).toBe('/all/catalog?c=misc');
  });

  it('opens the board picker from the category select without leaving the current feed', async () => {
    useMultiboardModalStore.setState({ modal: null });

    await renderWithRoute(createElement(DesktopBoardButtons), '/all/catalog?c=g,sci');

    const categorySelect = container.querySelector<HTMLSelectElement>('select[aria-label="Board category"]')!;
    expect(categorySelect.value).toBe('__custom__');

    await changeSelect(categorySelect, '__custom__');

    expect(useMultiboardModalStore.getState().modal).toEqual({ kind: 'editor' });
    expect(testState.navigateMock).not.toHaveBeenCalled();
    useMultiboardModalStore.setState({ modal: null });
  });

  it('lists the saved multiboards in the category select', async () => {
    testState.multiboards = [{ id: 'tech', name: 'Tech', boards: ['g'] }];

    await renderWithRoute(createElement(DesktopBoardButtons), '/all?c=@tech');

    const categorySelect = container.querySelector<HTMLSelectElement>('select[aria-label="Board category"]')!;
    expect(categorySelect.value).toBe('@tech');
    expect(categorySelect.querySelector('optgroup')?.getAttribute('label')).toBe('Custom Multiboards');
    expect(categorySelect.options[categorySelect.options.length - 1]?.textContent).toBe('Add Custom…');

    await changeSelect(categorySelect, 'creative');
    expect(testState.navigateMock).toHaveBeenCalledWith({ pathname: '/all', search: '?c=creative' });
  });

  it('adds a directory board to a multiboard by its code, and another board by its address', async () => {
    useMultiboardModalStore.setState({ modal: null });

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu');
    await clickButton('add_to_multiboard');
    // Opened by code; a multiboard may hold the same board by its address instead.
    expect(useMultiboardModalStore.getState().modal).toEqual({ kind: 'add', board: 'mu', boardLabel: '/mu/', aliases: ['music-posting.bso'] });

    testState.directories = [];
    await renderWithRoute(createElement(DesktopBoardButtons), '/music-posting.bso');
    await clickButton('add_to_multiboard');
    expect(useMultiboardModalStore.getState().modal).toEqual({ kind: 'add', board: 'music-posting.bso', boardLabel: 'music-posting.bso', aliases: [] });
    useMultiboardModalStore.setState({ modal: null });
  });

  it('renders the desktop hidden-thread catalog control immediately after refresh', async () => {
    testState.hiddenThreadsByScope[getScopeKey(['music-posting.bso'])] = [{ cid: 'hidden-thread' }];

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu/catalog');

    const control = container.querySelector<HTMLElement>('[data-testid="hidden-threads-control"]');
    expect(control?.dataset.placement).toBe('desktop');
    expect(control?.textContent).toContain('Hidden threads: 1');
    expect(control?.querySelector('strong')?.textContent).toBe('1');
    expect(container.textContent?.indexOf('refresh')).toBeLessThan(container.textContent?.indexOf('Hidden threads') ?? -1);

    await clickButton('Show');

    expect(useHiddenCatalogThreadsStore.getState().shownScopeKey).toBe(getScopeKey(['music-posting.bso']));
    expect(container.querySelector<HTMLElement>('[data-testid="hidden-threads-control"]')?.textContent).toContain('Back');
  });

  it('renders the mobile hidden-thread catalog control below the refresh row', async () => {
    testState.hiddenThreadsByScope[getScopeKey(['music-posting.bso'])] = [{ cid: 'hidden-thread' }, { cid: 'second-hidden-thread' }];

    await renderWithRoute(createElement(MobileBoardButtons), '/mu/catalog');

    const control = container.querySelector<HTMLElement>('[data-testid="hidden-threads-control"]');
    expect(control?.dataset.placement).toBe('mobile');
    expect(control?.className).toContain('mobileHiddenCatalogThreadsToggle');
    expect(control?.textContent).toContain('Hidden threads: 2');
    expect(container.textContent?.indexOf('refresh')).toBeLessThan(container.textContent?.indexOf('Hidden threads') ?? -1);
  });

  it('counts hidden threads for every board in the all catalog scope', async () => {
    testState.hiddenThreadsByScope[getScopeKey(['music-posting.bso', 'tech-posting.bso'])] = [{ cid: 'hidden-music' }, { cid: 'hidden-tech' }];

    await renderWithRoute(createElement(DesktopBoardButtons), '/all/catalog?t=24h');

    expect(container.querySelector<HTMLElement>('[data-testid="hidden-threads-control"]')?.textContent).toContain('Hidden threads: 2');
  });

  it('uses the catalog-provided hidden count when the blocked cid lookup has not resolved yet', async () => {
    useHiddenCatalogThreadsStore.getState().setScopeHiddenThreadsCount(getScopeKey(['music-posting.bso']), 1);

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu/catalog');

    expect(container.querySelector<HTMLElement>('[data-testid="hidden-threads-control"]')?.textContent).toContain('Hidden threads: 1');
  });

  it('preserves the current multiboard time filter when searching OPs', async () => {
    localStorage.setItem(LAST_VISIT_STORAGE_KEY, String(Date.now() - 3 * 24 * 60 * 60 * 1000));

    await renderWithRoute(createElement(DesktopBoardButtons), '/all?t=last');

    const searchInput = container.querySelector<HTMLInputElement>('input[type="text"]');
    expect(searchInput).toBeTruthy();

    await act(async () => {
      if (searchInput) {
        searchInput.value = 'cats';
        searchInput.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter' }));
      }
    });

    expect(testState.navigateMock).toHaveBeenCalledWith({ pathname: '/all/catalog', search: '?t=last&q=cats' });
  });

  it('lets multiboard views switch back to the last-visit filter alias', async () => {
    localStorage.setItem(LAST_VISIT_STORAGE_KEY, String(Date.now() - (2 * 24 * 60 * 60 + 1) * 1000));

    await renderWithRoute(createElement(DesktopBoardButtons), '/all/catalog?t=1w');

    const timeFilterSelect = Array.from(container.querySelectorAll<HTMLSelectElement>('select')).at(-1);
    expect(timeFilterSelect).toBeTruthy();
    expect(Array.from(timeFilterSelect?.options || []).some((option) => option.value === 'last')).toBe(true);

    await changeSelect(timeFilterSelect!, 'last');

    expect(testState.navigateMock).toHaveBeenCalledWith({ pathname: '/all/catalog', search: '?t=last' });
  });

  it('renders thread actions and post stats, toggles auto updates, and scrolls to the bottom', async () => {
    testState.commentsByCid = {
      'comment-1': {
        cid: 'comment-1',
        archived: true,
        closed: true,
        number: 99,
        pinned: true,
        postCid: 'comment-1',
        replyCount: 9,
      },
    };

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu/thread/comment-1');

    const tooltips = Array.from(container.querySelectorAll<HTMLElement>('[data-testid="tooltip"]'));
    expect(tooltips.map((tooltip) => tooltip.dataset.content)).toEqual(['Replies', 'Links', 'pagination.pageLabel']);
    expect(tooltips.map((tooltip) => tooltip.textContent)).toEqual(['9', '3', '7']);
    expect(container.textContent).toContain('Archived /');
    expect(container.textContent).toContain('Sticky /');
    expect(container.textContent).toContain('Closed /');
    expect(testState.useCommentCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          commentCid: 'comment-1',
          community: { name: 'music-posting.bso', publicKey: 'music-public-key' },
        }),
      ]),
    );

    await clickButton('bottom');
    expect(window.scrollTo).toHaveBeenCalledWith({ behavior: 'instant', top: 2400 });

    useThreadLiveUpdatesStore.getState().openThread('comment-1');

    const autoCheckbox = container.querySelector<HTMLInputElement>('input[type="checkbox"]');
    expect(autoCheckbox?.checked).toBe(false);
    expect(autoCheckbox?.title).toBe('fetch_new_replies_automatically');
    await act(async () => {
      autoCheckbox?.click();
    });

    expect(useThreadLiveUpdatesStore.getState().enabled).toBe(true);
    expect(autoCheckbox?.checked).toBe(true);
    expect(container.textContent).toContain('[update] [ Auto] 10');
  });

  it('runs a thread update from the update button and shows its progress', async () => {
    testState.commentsByCid = {
      'comment-1': {
        cid: 'comment-1',
        postCid: 'comment-1',
        replyCount: 9,
      },
    };
    const refreshThread = vi.fn(() => new Promise<boolean>(() => undefined));
    useThreadLiveUpdatesStore.getState().openThread('comment-1');
    useThreadLiveUpdatesStore.getState().setRefreshThread(refreshThread);

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu/thread/comment-1');
    await clickButton('update');

    expect(refreshThread).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('thread_update_updating');

    const updateButton = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === 'update');
    expect(updateButton?.hasAttribute('disabled')).toBe(false);
    await clickButton('update');
    expect(refreshThread).toHaveBeenCalledTimes(1);
  });

  it('shows thread stats from the thread page copy of the post', async () => {
    testState.commentsByCid = {
      'comment-1': {
        cid: 'comment-1',
        postCid: 'comment-1',
        replyCount: 9,
      },
    };
    useThreadLiveUpdatesStore.getState().setThreadPost({ cid: 'comment-1', postCid: 'comment-1', replyCount: 12 } as never);

    await renderWithRoute(createElement(DesktopBoardButtons), '/mu/thread/comment-1');

    const tooltips = Array.from(container.querySelectorAll<HTMLElement>('[data-testid="tooltip"]'));
    expect(tooltips[0]?.textContent).toBe('12');
  });

  it('marks the reply count once the thread reaches the bump limit its board publishes', async () => {
    testState.communitiesByAddress = {
      'music-posting.bso': { pageSorts: { posts: { active: { name: '@pkcprotocol/active-page-sort', publicOptions: { bumpLimit: '300' } } } } },
    };
    const renderReplyCount = async (replyCount: number) => {
      testState.commentsByCid = { 'comment-1': { cid: 'comment-1', postCid: 'comment-1', replyCount } };
      await renderWithRoute(createElement(DesktopBoardButtons), '/mu/thread/comment-1');
      const tooltip = container.querySelector<HTMLElement>('[data-testid="tooltip"]');
      return { isItalic: tooltip?.querySelector('em') !== null, label: tooltip?.dataset.content, text: tooltip?.textContent };
    };

    expect(await renderReplyCount(299)).toEqual({ isItalic: false, label: 'Replies', text: '299' });
    expect(await renderReplyCount(300)).toEqual({ isItalic: true, label: 'Replies (bump_limit_reached)', text: '300' });

    testState.communitiesByAddress = { 'music-posting.bso': {} };
    expect(await renderReplyCount(300)).toEqual({ isItalic: false, label: 'Replies', text: '300' });
  });

  it('drops Update and Auto when the thread dies while open and keeps its status in red text', async () => {
    testState.commentsByCid = {
      'comment-1': {
        cid: 'comment-1',
        postCid: 'comment-1',
        replyCount: 9,
      },
    };
    useThreadLiveUpdatesStore.getState().openThread('comment-1');
    useThreadLiveUpdatesStore.getState().markThreadDead('archived', true);

    for (const BoardButtons of [DesktopBoardButtons, MobileBoardButtons]) {
      await renderWithRoute(createElement(BoardButtons), '/mu/thread/comment-1');

      expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'update')).toBe(false);
      expect(container.querySelector('input[type="checkbox"]')).toBeNull();
      const errorText = Array.from(container.querySelectorAll('span')).findLast((span) => span.textContent === 'thread_update_thread_archived');
      expect(errorText?.className).toContain('threadUpdateError');
    }
  });

  it('renders no Update, Auto, or status line on a thread that was already archived', async () => {
    testState.commentsByCid = {
      'comment-1': {
        cid: 'comment-1',
        postCid: 'comment-1',
        replyCount: 9,
      },
    };
    useThreadLiveUpdatesStore.getState().openThread('comment-1');
    useThreadLiveUpdatesStore.getState().markThreadDead('archived', false);

    for (const BoardButtons of [DesktopBoardButtons, MobileBoardButtons]) {
      await renderWithRoute(createElement(BoardButtons), '/mu/thread/comment-1');

      expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'update')).toBe(false);
      expect(container.querySelector('input[type="checkbox"]')).toBeNull();
      expect(container.querySelector('[data-testid="thread-update-status"]')).toBeNull();
    }
  });

  it('renders mobile mod-queue controls and clamps alert threshold updates', async () => {
    testState.alertThresholdValue = 60;

    await renderWithRoute(createElement(MobileBoardButtons), '/mod/queue');

    expect(findButtonLink('return')?.getAttribute('href')).toBe('/mod');

    const thresholdInput = container.querySelector<HTMLInputElement>('input[type="number"]');
    const selects = Array.from(container.querySelectorAll<HTMLSelectElement>('select'));
    expect(thresholdInput).toBeTruthy();
    expect(selects).toHaveLength(2);

    await act(async () => {
      if (thresholdInput) {
        setTrackedInputValue(thresholdInput, '0');
        thresholdInput.dispatchEvent(new Event('input', { bubbles: true }));
        thresholdInput.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    expect(testState.setAlertThresholdMock).toHaveBeenCalledWith(1, 'minutes');

    testState.setAlertThresholdMock.mockClear();
    await changeSelect(selects[0]!, 'hours');
    await changeSelect(selects[1]!, 'feed');
    await clickButton('refresh');

    expect(testState.setAlertThresholdMock).toHaveBeenCalledWith(1, 'hours');
    expect(testState.setViewModeMock).toHaveBeenCalledWith('feed');
    expect(testState.resetMock).toHaveBeenCalledTimes(1);
  });

  it('shows [Board Settings] only to board owners, admins, or the node hosting the board', async () => {
    testState.isMobile = false;
    testState.communitiesByAddress = { 'music-posting.bso': { roles: { 'account-address': { role: 'moderator' } } } };
    await renderWithRoute(createElement(DesktopBoardButtons), '/mu');
    expect(findButtonLink('board_settings')).toBeUndefined();

    testState.communitiesByAddress = { 'music-posting.bso': { roles: { 'account-address': { role: 'admin' } } } };
    await renderWithRoute(createElement(DesktopBoardButtons), '/mu');
    expect(findButtonLink('board_settings')?.getAttribute('href')).toBe('/mu/board-settings');

    testState.communitiesByAddress = { 'music-posting.bso': { settings: { fetchThumbnailUrls: true } } };
    await renderWithRoute(createElement(MobileBoardButtons), '/mu');
    expect(findButtonLink('board_settings')?.getAttribute('href')).toBe('/mu/board-settings');

    testState.resolvedCommunityAddress = undefined;
    await renderWithRoute(createElement(DesktopBoardButtons), '/all');
    expect(findButtonLink('board_settings')).toBeUndefined();
  });
});
