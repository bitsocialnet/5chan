import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, parsePath, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import useCreateBoardModalStore from '../stores/use-create-board-modal-store';
import useFailedPostRetryStore from '../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../stores/use-pending-post-navigation-store';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type ReplyModalShape = {
  activeCid: string | null;
  closeModal: ReturnType<typeof vi.fn>;
  parentNumber: number | null;
  scrollY: number;
  showReplyModal: boolean;
  communityAddress: string | null;
  threadCid: string | null;
  threadNumber: number | null;
};

const testState = vi.hoisted(() => ({
  account: { author: { address: '0x123' } } as unknown,
  accountComments: {} as Record<number, { communityAddress?: string }>,
  accountCommunityAddresses: [] as string[],
  closeCreateBoardModalMock: vi.fn(),
  directories: [
    { address: 'music-posting.bso', title: '/mu/ - Music', nsfw: false },
    { address: 'tech-posting.bso', title: '/g/ - Technology', nsfw: false },
  ] as Array<{ address: string; title?: string; nsfw?: boolean; directoryCode?: string }>,
  blotterLoaded: false,
  directoryLoaded: false,
  idlePreloads: [] as Array<() => void>,
  initSnowMock: vi.fn(),
  isMobile: false,
  isSpecialEnabled: false,
  shouldShowSnow: true,
  createAccountMock: vi.fn().mockResolvedValue(undefined),
  removeSnowMock: vi.fn(),
  setActiveAccountMock: vi.fn().mockResolvedValue(undefined),
  setAccountMock: vi.fn().mockResolvedValue(undefined),
  replyModalState: {
    activeCid: null,
    closeModal: vi.fn(),
    parentNumber: null,
    scrollY: 0,
    showReplyModal: false,
    communityAddress: null,
    threadCid: null,
    threadNumber: null,
  } as ReplyModalShape,
  resolvedCommunityAddress: undefined as string | undefined,
  resolvedDirectoryBoardPath: undefined as string | undefined,
  isDirectoryCandidate: false,
  communities: {} as Record<string, unknown>,
  boardsBarError: undefined as Error | undefined,
  directoryVoteRefreshDownloadFailed: false,
  offline: false,
  retryFailedComment: vi.fn(async () => {}),
  useThemeMock: vi.fn(),
}));

vi.mock('../lib/import-failures', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/import-failures')>();
  return {
    ...actual,
    lazyImport: (load: Parameters<typeof actual.lazyImport>[0]) =>
      actual.lazyImport(() => (testState.offline ? Promise.reject(new TypeError('Failed to fetch dynamically imported module')) : load())),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  usePublishComment: () => ({ retryFailedComment: testState.retryFailedComment }),
  createAccount: () => testState.createAccountMock(),
  setActiveAccount: (accountName: string) => testState.setActiveAccountMock(accountName),
  setAccount: (account: unknown) => testState.setAccountMock(account),
  useAccount: () => testState.account,
  useAccounts: () => ({ accounts: testState.account ? [testState.account] : [] }),
  useAccountComment: ({ commentIndex }: { commentIndex?: number }) => (typeof commentIndex === 'number' ? testState.accountComments[commentIndex] : undefined),
  useCommunity: (options?: { communityAddress?: string; community?: { name?: string; publicKey?: string } }) => {
    const communityAddress = options?.communityAddress ?? options?.community?.name ?? options?.community?.publicKey;
    return communityAddress ? testState.communities[communityAddress] : undefined;
  },
  useAccountCommunities: () => ({
    accountCommunities: Object.fromEntries(testState.accountCommunityAddresses.map((address) => [address, { address }])),
  }),
}));

vi.mock('../hooks/use-account-community-addresses', () => ({
  useAccountCommunityAddresses: () => testState.accountCommunityAddresses,
}));

vi.mock('../hooks/use-directories', () => ({
  useDirectories: () => testState.directories,
  findDirectoryByAddress: (directories: Array<{ address: string; title?: string; directoryCode?: string }>, address: string) =>
    directories.find((entry) => entry.address === address || entry.directoryCode === address || entry.title === address),
}));

vi.mock('../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../hooks/use-directory-candidate-records', () => ({
  useDirectoryCandidateRecords: () => undefined,
}));

vi.mock('../hooks/use-resolved-community-address', () => ({
  useResolvedCommunityAddress: (boardIdentifier?: string) => testState.resolvedCommunityAddress ?? boardIdentifier,
  useResolvedDirectoryBoardPath: () => ({
    boardPath: testState.resolvedDirectoryBoardPath,
    isDirectoryCandidate: testState.isDirectoryCandidate,
  }),
}));

vi.mock('../hooks/use-directory-vote-refresh', () => ({
  useDirectoryVoteRefresh: () => testState.directoryVoteRefreshDownloadFailed,
}));

vi.mock('../hooks/use-theme', () => ({
  default: () => testState.useThemeMock(),
}));

vi.mock('../stores/use-reply-modal-store', () => ({
  default: <T,>(selector?: (state: { closeModal: ReplyModalShape['closeModal']; modals: Record<string, ReplyModalShape> }) => T) => {
    const state = {
      closeModal: testState.replyModalState.closeModal,
      modals: new Proxy({} as Record<string, ReplyModalShape>, {
        get: () => testState.replyModalState,
      }),
    };
    return selector ? selector(state) : (state as T);
  },
}));

vi.mock('../stores/use-special-theme-store', () => ({
  default: <T,>(selector: (state: { isEnabled: boolean | null }) => T) => selector({ isEnabled: testState.isSpecialEnabled }),
  selectIsSpecialThemeEnabled: (state: { isEnabled: boolean | null }) => state.isEnabled,
  shouldShowSnow: () => testState.shouldShowSnow,
}));

vi.mock('../lib/snow', () => ({
  initSnow: (options: unknown) => testState.initSnowMock(options),
  removeSnow: () => testState.removeSnowMock(),
}));

vi.mock('../lib/utils/preload-utils', () => ({
  preloadThemeAssets: vi.fn(),
  preloadUiIcons: vi.fn(),
  resolveAssetUrl: (path: string) => path,
  scheduleIdlePreload: (load: () => void) => testState.idlePreloads.push(load),
}));

vi.mock('react-i18next', () => ({
  Trans: ({ components, i18nKey }: { components?: Record<number, React.ReactNode>; i18nKey: string }) => createElement(React.Fragment, {}, i18nKey, components?.[1]),
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

function makeNamedComponent(name: string) {
  return () => createElement('div', { 'data-testid': name }, name);
}

const MockBoardsBar = () => {
  if (testState.boardsBarError) {
    throw testState.boardsBarError;
  }
  const location = useLocation();
  const settingsPath = !location.pathname.endsWith('settings') ? location.pathname.replace(/\/$/, '') + '/settings' : location.pathname;
  return createElement('div', { 'data-testid': 'boards-bar' }, createElement(Link, { to: settingsPath }, 'Settings'));
};

const MockPostForm = () => {
  const [showForm, setShowForm] = React.useState(false);
  const [draft, setDraft] = React.useState('');
  return createElement(
    'div',
    { 'data-testid': 'post-form' },
    showForm
      ? createElement('textarea', {
          'aria-label': 'comment',
          onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setDraft(event.target.value),
          value: draft,
        })
      : createElement('button', { onClick: () => setShowForm(true) }, 'Start a New Thread'),
  );
};

const MockSettingsModal = () => {
  const location = useLocation();
  const navigate = useNavigate();
  return createElement(
    'div',
    { 'data-testid': 'settings-modal' },
    createElement('button', { 'aria-label': 'close', onClick: () => navigate(location.pathname.replace(/\/settings$/, '')) }, 'close'),
  );
};

vi.mock('../components/board-buttons/board-buttons', () => ({
  DesktopBoardButtons: makeNamedComponent('desktop-board-buttons'),
  MobileAllFeedFilter: makeNamedComponent('mobile-all-feed-filter'),
  MobileBoardButtons: makeNamedComponent('mobile-board-buttons'),
}));

vi.mock('../components/board-header/board-header', () => ({
  default: makeNamedComponent('board-header'),
}));

vi.mock('../components/prefetcher', () => ({
  default: () => null,
}));

vi.mock('../components/feed-cache-container', () => ({
  default: makeNamedComponent('feed-cache-container'),
}));

vi.mock('../components/post-form/post-form', () => ({
  default: MockPostForm,
}));

vi.mock('../components/board-blotter/board-blotter', () => ({
  default: makeNamedComponent('board-blotter'),
}));

vi.mock('../components/boards-bar/boards-bar', () => ({
  default: MockBoardsBar,
}));

vi.mock('../views/board', () => ({
  default: makeNamedComponent('board-view'),
}));

vi.mock('../views/blotter/blotter', () => {
  testState.blotterLoaded = true;
  return { default: makeNamedComponent('blotter-view') };
});

vi.mock('../views/catalog', () => ({
  default: makeNamedComponent('catalog-view'),
}));

vi.mock('../views/directory', () => {
  testState.directoryLoaded = true;
  return { default: makeNamedComponent('directory-view') };
});

vi.mock('../views/faq/faq', () => ({
  default: makeNamedComponent('faq-view'),
}));

vi.mock('../views/home/home', () => ({
  default: makeNamedComponent('home-view'),
}));

vi.mock('../views/mod-queue/mod-queue', () => ({
  default: makeNamedComponent('mod-queue-view'),
}));

vi.mock('../views/not-allowed/not-allowed', () => ({
  default: makeNamedComponent('not-allowed-view'),
}));

vi.mock('../views/not-found/not-found', () => ({
  default: makeNamedComponent('not-found-view'),
}));

vi.mock('../views/pass/pass', () => ({
  default: makeNamedComponent('pass-view'),
}));

vi.mock('../views/pass-auth/pass-auth', () => ({
  default: makeNamedComponent('pass-auth-view'),
}));

vi.mock('../views/pending-post/pending-post', () => ({
  default: makeNamedComponent('pending-post-view'),
}));

vi.mock('../views/post/post', () => ({
  default: makeNamedComponent('post-view'),
}));

vi.mock('../components/post', () => ({
  Post: makeNamedComponent('post'),
}));

vi.mock('../views/rules/rules', () => ({
  default: makeNamedComponent('rules-view'),
}));

vi.mock('../views/raw-data-editor', () => ({
  default: makeNamedComponent('raw-data-editor-view'),
}));

vi.mock('../views/archive/archive', () => ({
  default: makeNamedComponent('archive-view'),
}));

vi.mock('../views/search/search', () => ({
  default: makeNamedComponent('search-view'),
}));

vi.mock('../views/search-directory/search-directory', () => ({
  default: makeNamedComponent('search-directory-view'),
}));

vi.mock('../components/boards-bar-edit-modal', () => ({
  default: makeNamedComponent('boards-bar-edit-modal'),
}));

vi.mock('../components/create-board-modal', () => ({
  default: makeNamedComponent('create-board-modal'),
}));

vi.mock('../components/challenge-modal', () => ({
  default: makeNamedComponent('challenge-modal'),
}));

vi.mock('../components/directory-modal', () => ({
  default: makeNamedComponent('directory-modal'),
}));

vi.mock('../components/disclaimer-modal', () => ({
  default: makeNamedComponent('disclaimer-modal'),
}));

vi.mock('../components/settings-modal', () => ({
  default: MockSettingsModal,
}));

vi.mock('../components/reply-modal', () => ({
  default: ({ parentCid, postCid }: { parentCid: string; postCid: string }) => createElement('div', { 'data-testid': 'reply-modal' }, `${parentCid}:${postCid}`),
}));

let latestHash = '';
let latestLocation = '';
let latestLocationState: unknown;
let navigateFromTest: ReturnType<typeof useNavigate> | undefined;
let container: HTMLDivElement;
let root: Root;
let App: typeof import('../app').default | null = null;
let loadRouteModules: typeof import('../route-modules').loadRouteModules;
let rendersBoardRoutes: typeof import('../route-modules').rendersBoardRoutes;

const LocationProbe = () => {
  const location = useLocation();
  const navigate = useNavigate();
  React.useLayoutEffect(() => {
    latestLocation = `${location.pathname}${location.search}`;
    latestHash = location.hash;
    latestLocationState = location.state;
    navigateFromTest = navigate;
  }, [location.hash, location.pathname, location.search, location.state, navigate]);
  return null;
};

const flushEffects = async (count = 8) => {
  for (let i = 0; i < count; i += 1) {
    await Promise.resolve();
    await new Promise<void>((resolve) => queueMicrotask(resolve));
  }
  act(() => {});
};

const renderApp = async (initialEntry: string | { pathname: string; search?: string; hash?: string; state?: unknown }) => {
  if (!App) {
    App = (await import('../app')).default;
    ({ loadRouteModules } = await import('../route-modules'));
  }
  // As index.tsx does, so the first render does not suspend on the route's code-split modules.
  await loadRouteModules(parsePath(typeof initialEntry === 'string' ? initialEntry : initialEntry.pathname).pathname || '/');

  latestHash = '';
  latestLocation = typeof initialEntry === 'string' ? initialEntry : initialEntry.pathname;
  // Awaited: lazy views suspend, and React only retries them after an awaited act.
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: [initialEntry] }, createElement(App!), createElement(LocationProbe)));
  });
  // Secondary views are lazy; let their modules resolve so React retries the suspended route.
  await act(async () => {
    await vi.dynamicImportSettled();
  });
  await flushEffects();
};

const clickButtonByText = async (text: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === text) as HTMLButtonElement | undefined;
  if (!button) {
    throw new Error(`Button not found: ${text}`);
  }
  await act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
  await flushEffects();
};

const clickLinkByText = async (text: string) => {
  const link = Array.from(container.querySelectorAll('a')).find((candidate) => candidate.textContent === text) as HTMLAnchorElement | undefined;
  if (!link) {
    throw new Error(`Link not found: ${text}`);
  }
  await act(async () => {
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
  await flushEffects();
};

const dispatchTextInput = async (element: HTMLTextAreaElement, value: string) => {
  await act(async () => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');
    descriptor?.set?.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await flushEffects();
};

describe('App', () => {
  beforeAll(async () => {
    App = (await import('../app')).default;
    ({ loadRouteModules, rendersBoardRoutes } = await import('../route-modules'));
  }, 30000);

  beforeEach(() => {
    vi.clearAllMocks();
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
    latestHash = '';
    latestLocation = '';
    navigateFromTest = undefined;
    testState.account = { author: { address: '0x123' } };
    testState.accountComments = {};
    testState.accountCommunityAddresses = [];
    testState.directories = [
      { address: 'music-posting.bso', title: '/mu/ - Music', nsfw: false },
      { address: 'tech-posting.bso', title: '/g/ - Technology', nsfw: false },
    ];
    testState.isMobile = false;
    testState.isSpecialEnabled = false;
    testState.shouldShowSnow = true;
    testState.replyModalState = {
      activeCid: null,
      closeModal: vi.fn(),
      parentNumber: null,
      scrollY: 0,
      showReplyModal: false,
      communityAddress: null,
      threadCid: null,
      threadNumber: null,
    } as ReplyModalShape;
    testState.resolvedCommunityAddress = undefined;
    testState.resolvedDirectoryBoardPath = undefined;
    testState.isDirectoryCandidate = false;
    testState.communities = {};
    testState.boardsBarError = undefined;
    testState.directoryVoteRefreshDownloadFailed = false;
    testState.useThemeMock.mockReset();
    testState.createAccountMock.mockReset().mockResolvedValue(undefined);
    testState.setActiveAccountMock.mockReset().mockResolvedValue(undefined);
    testState.setAccountMock.mockReset().mockResolvedValue(undefined);
    testState.closeCreateBoardModalMock.mockReset();
    useCreateBoardModalStore.setState({ showModal: false, closeCreateBoardModal: testState.closeCreateBoardModalMock });
    testState.initSnowMock.mockReset();
    testState.removeSnowMock.mockReset();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
  });

  it('can hand off a retry and release the draft controls without downloading another chunk', async () => {
    await renderApp('/mu');
    const failed = { accountId: 'owner', index: 0, publishAttemptId: 'failed' };
    const store = useFailedPostRetryStore.getState();
    testState.offline = true;
    try {
      await act(async () => {
        store.startRetry('owner', 'failed');
        store.enqueue({ failed, options: { communityAddress: 'music-posting.bso' } });
      });
      expect(testState.retryFailedComment).toHaveBeenCalledExactlyOnceWith(failed);
      expect(useFailedPostRetryStore.getState().busy).toHaveLength(0);
      expect(useFailedPostRetryStore.getState().requests).toHaveLength(0);
    } finally {
      testState.offline = false;
      act(() => store.finishRetry('owner', 'failed'));
    }
  });

  it('leaves the directory and its verification preview out of idle downloads until navigation', async () => {
    await renderApp('/mu');
    expect(testState.idlePreloads.length).toBeGreaterThan(0);
    for (const load of testState.idlePreloads) load();
    await vi.dynamicImportSettled();
    expect(testState.directoryLoaded).toBe(false);

    await act(async () => {
      navigateFromTest!('/mu/directory');
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector('[data-testid="directory-view"]')).toBeTruthy();
  });

  it('leaves the full blotter out of idle downloads until navigation', async () => {
    await renderApp('/mu');
    expect(testState.idlePreloads.length).toBeGreaterThan(0);
    for (const load of testState.idlePreloads) load();
    await vi.dynamicImportSettled();
    expect(testState.blotterLoaded).toBe(false);

    await act(async () => {
      navigateFromTest!('/blotter');
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector('[data-testid="blotter-view"]')).toBeTruthy();
  });

  it('renders board layout chrome on multiboard routes', async () => {
    await renderApp('/all');

    expect(container.querySelector('[data-testid="boards-bar"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="board-header"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="post-form"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="feed-cache-container"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="desktop-board-buttons"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="board-blotter"]')).toBeTruthy();
    expect(latestLocation).toBe('/all');
  });

  it.each(['/', '/g', '/faq'])('mounts navigation dialogs once on %s for the persistent sidebar', async (path) => {
    await renderApp(path);
    expect(container.querySelectorAll('[data-testid="directory-modal"]')).toHaveLength(1);
    expect(container.querySelectorAll('[data-testid="disclaimer-modal"]')).toHaveLength(1);
    expect(container.querySelector('[data-testid="create-board-modal"]')).toBeNull();
    await act(async () => useCreateBoardModalStore.getState().openCreateBoardModal());
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(container.querySelectorAll('[data-testid="create-board-modal"]')).toHaveLength(1);
  });

  it('keeps the board chrome and cached feed mounted during the immediate pending handoff', async () => {
    await renderApp('/mu');
    const boardsBar = container.querySelector('[data-testid="boards-bar"]');
    const boardHeader = container.querySelector('[data-testid="board-header"]');
    const feedCache = container.querySelector('[data-testid="feed-cache-container"]');

    await act(async () => {
      usePendingPostNavigationStore.getState().beginPendingPostNavigation(0);
      navigateFromTest?.('/pending/0', {
        state: { boardPath: 'mu', pendingPost: { communityAddress: 'music-posting.bso', index: 0 } },
      });
    });
    await flushEffects();

    expect(container.querySelector('[data-testid="pending-post-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="boards-bar"]')).toBe(boardsBar);
    expect(container.querySelector('[data-testid="board-header"]')).toBe(boardHeader);
    expect(feedCache?.isConnected).toBe(true);
  });

  it('restores the pending board shell from route state before the account row is addressable', async () => {
    testState.accountComments = { 0: {} };

    await renderApp({
      pathname: '/pending/0',
      state: { pendingPost: { communityAddress: 'music-posting.bso', index: 0 } },
    });

    expect(container.querySelector('[data-testid="pending-post-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="board-header"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="post-form"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="feed-cache-container"]')).toBeTruthy();
  });

  it('keeps an open post form and its draft when settings opens from a trailing-slash board route', async () => {
    await renderApp('/mu/');

    await clickButtonByText('Start a New Thread');
    const textarea = container.querySelector<HTMLTextAreaElement>('textarea[aria-label="comment"]');
    expect(textarea).toBeTruthy();

    await dispatchTextInput(textarea as HTMLTextAreaElement, 'draft before settings');
    await clickLinkByText('Settings');

    expect(latestLocation).toBe('/mu/settings');
    expect(container.querySelector('[data-testid="settings-modal"]')).toBeTruthy();
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="comment"]')?.value).toBe('draft before settings');

    await clickButtonByText('close');

    expect(latestLocation).toBe('/mu');
    expect(container.querySelector<HTMLTextAreaElement>('textarea[aria-label="comment"]')?.value).toBe('draft before settings');
  });

  it.each(['/all', '/subs', '/mod'])('renders board blotter on desktop multiboard route %s', async (route) => {
    await renderApp(route);

    expect(container.querySelector('[data-testid="board-blotter"]')).toBeTruthy();
  });

  it.each([
    ['/mu/1', '/mu'],
    ['/mu/1?focus=1', '/mu?focus=1'],
    ['/mu/1/settings?focus=1', '/mu/settings?focus=1'],
  ])('canonicalizes board page 1 route %s to %s', async (initialEntry, expectedLocation) => {
    await renderApp(initialEntry);

    expect(latestLocation).toBe(expectedLocation);
    expect(container.querySelector('[data-testid="board-header"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="not-found-view"]')).toBeNull();
  });

  it('redirects unknown board subpaths to catalog search params', async () => {
    await renderApp('/mu/test');

    expect(latestLocation).toBe('/mu/catalog?s=test');
    expect(latestHash).toBe('');
  });

  it('redirects unknown board settings subpaths to catalog search settings params', async () => {
    await renderApp('/mu/test/settings');

    expect(latestLocation).toBe('/mu/catalog/settings?s=test');
    expect(latestHash).toBe('');
    expect(container.querySelector('[data-testid="settings-modal"]')).toBeTruthy();
  });

  it('redirects flash board catalog routes to not-found', async () => {
    testState.directories = [
      { address: 'music-posting.bso', title: '/mu/ - Music', nsfw: false },
      { address: 'flash-posting.bso', directoryCode: 'f', title: '/f/ - Flash', nsfw: true },
    ];

    await renderApp('/f/catalog');

    expect(latestLocation).toBe('/not-found');
    expect(container.querySelector('[data-testid="not-found-view"]')).toBeTruthy();
  });

  it('renders the pass route as a global static page', async () => {
    await renderApp('/pass');

    expect(latestLocation).toBe('/pass');
    expect(container.querySelector('[data-testid="pass-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="boards-bar"]')).toBeNull();
  });

  it('renders the rules route as a global static page', async () => {
    await renderApp('/rules#mu');

    expect(latestLocation).toBe('/rules');
    expect(container.querySelector('[data-testid="rules-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="boards-bar"]')).toBeNull();
  });

  it('rejects legacy rules subpaths instead of treating them as board routes', async () => {
    await renderApp('/rules/music-posting.bso');

    expect(latestLocation).toBe('/not-found');
    expect(container.querySelector('[data-testid="not-found-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="rules-view"]')).toBeNull();
  });

  it("sends the raw data editor's former path to the editor instead of the board routes", async () => {
    await renderApp('/settings/account-data');

    expect(latestLocation).toBe('/settings/raw-data');
    expect(container.querySelector('[data-testid="raw-data-editor-view"]')).toBeTruthy();
  });

  it('canonicalizes board address routes to directory codes while preserving query strings', async () => {
    await renderApp('/music-posting.bso/thread/comment-1?focus=1');

    expect(latestLocation).toBe('/mu/thread/comment-1?focus=1');
    expect(container.querySelector('[data-testid="post-view"]')).toBeTruthy();
  });

  it('canonicalizes board address catalog routes while preserving search params', async () => {
    await renderApp('/music-posting.bso/catalog?s=test');

    expect(latestLocation).toBe('/mu/catalog?s=test');
    expect(latestHash).toBe('');
  });

  it.each([
    ['/music-posting.eth/thread', { archiveBoardAddress: 'music-posting.eth' }],
    ['/unlisted.eth/thread', {}],
    ['/thread', {}],
  ])('opens %s links by CID, with settings, query, fragment and navigation state', async (path, archiveState) => {
    const commentCid = 'QmdgqXYdYS9RmR4iteLi7HazsW954ZXd2uv4f77THUSztZ';
    const replyCid = 'Qmb4NxbRDVVJF7w9QtwXuY94jqGAAx7Thx3JPuofDVPKY1';
    const routeState = { threadTopCid: commentCid };
    await renderApp({
      pathname: `${path}/${commentCid}/settings`,
      search: '?focus=1',
      hash: `#${replyCid}`,
      state: routeState,
    });

    expect(latestLocation).toBe(`/thread/${commentCid}/settings?focus=1`);
    expect(latestHash).toBe(`#${replyCid}`);
    expect(latestLocationState).toEqual({ ...routeState, ...archiveState });
    expect(container.querySelector('[data-testid="post-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="post-form"]')).toBeNull();
  });

  it.each(['/music-posting.eth', '/music-posting.eth/catalog', '/music-posting.eth/board-settings', '/off-topic.eth'])(
    'rejects the retired board path %s',
    async (path) => {
      await renderApp(path);

      expect(latestLocation).toBe('/not-found');
      expect(container.querySelector('[data-testid="not-found-view"]')).toBeTruthy();
    },
  );

  it('canonicalizes a direct route for the current resolved directory board', async () => {
    testState.resolvedDirectoryBoardPath = 'biz';
    testState.isDirectoryCandidate = true;

    await renderApp('/bizraelis.bso/thread/comment-1?focus=1');

    expect(latestLocation).toBe('/biz/thread/comment-1?focus=1');
    expect(container.querySelector('[data-testid="post-view"]')).toBeTruthy();
  });

  it('does not canonicalize a directory candidate address when another board is resolved', async () => {
    testState.directories = [{ address: 'business-and-finance.bso', directoryCode: 'biz', title: '/biz/ - Business & Finance', nsfw: false }];
    testState.isDirectoryCandidate = true;

    await renderApp('/business-and-finance.bso?focus=1');

    expect(latestLocation).toBe('/business-and-finance.bso?focus=1');
  });

  it('routes invalid mod aliases and unknown mod paths to not-found', async () => {
    await renderApp('/mu/modqueue');
    expect(latestLocation).toBe('/not-found');
    expect(container.querySelector('[data-testid="not-found-view"]')).toBeTruthy();

    await renderApp('/mod/asdf');
    expect(latestLocation).toBe('/mod/asdf');
    expect(container.querySelector('[data-testid="not-found-view"]')).toBeTruthy();
  });

  it('shows the mod empty state from the global mod queue when the account moderates no boards', async () => {
    testState.accountCommunityAddresses = ['music-posting.bso'];
    await renderApp('/mod/queue');

    expect(container.querySelector('[data-testid="mod-queue-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="feed-cache-container"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);

    testState.accountCommunityAddresses = [];
    await renderApp('/mod/queue');

    expect(latestLocation).toBe('/mod/queue');
    expect(container.textContent).toContain('not_mod_of_any_board');
    expect(container.textContent).toContain('go_to_settings_to_import_mod_account');
    expect(container.querySelector('output')?.className).toContain('modEmptyState');
    expect(container.querySelector('output a')?.getAttribute('href')).toBe('/mod/settings?section=advanced-settings');
    expect(container.querySelector('[data-testid="not-allowed-view"]')).toBeNull();
  });

  it('renders board archive routes and hides board form/buttons on that dedicated page', async () => {
    await renderApp('/mu/archive');

    expect(latestLocation).toBe('/mu/archive');
    expect(container.querySelector('[data-testid="post-form"]')).toBeNull();
    expect(container.querySelector('[data-testid="board-blotter"]')).toBeNull();
    expect(container.querySelector('[data-testid="desktop-board-buttons"]')).toBeNull();
    expect(container.querySelector('[data-testid="boards-bar"]')).toBeTruthy();
  });

  it('renders archive settings route as archive view', async () => {
    await renderApp('/mu/archive/settings');

    expect(latestLocation).toBe('/mu/archive/settings');
    expect(container.querySelector('[data-testid="archive-view"]')).toBeTruthy();
  });

  it('does not route /all/archive to a board archive page', async () => {
    await renderApp('/all/archive');

    expect(container.querySelector('[data-testid="archive-view"]')).toBeNull();
    expect(container.querySelector('[data-testid="not-found-view"]')).toBeTruthy();
  });

  it('renders search and provider directory routes inside the board shell without a feed', async () => {
    await renderApp('/search?q=archive');

    expect(container.querySelector('[data-testid="search-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="boards-bar"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="feed-cache-container"]')).toBeNull();
    expect(container.querySelector('[data-testid="post-form"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    await renderApp('/search/directory');

    expect(container.querySelector('[data-testid="search-directory-view"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="feed-cache-container"]')).toBeNull();
  });

  it('enforces board-scoped mod queue access by account role', async () => {
    testState.resolvedCommunityAddress = 'music-posting.bso';
    testState.communities = {
      'music-posting.bso': {
        state: 'succeeded',
        roles: {
          '0x123': { role: 'moderator' },
        },
      },
    };

    await renderApp('/mu/mod/queue');
    expect(container.querySelector('[data-testid="mod-queue-view"]')).toBeTruthy();

    act(() => root.unmount());
    root = createRoot(container);

    testState.communities = {
      'music-posting.bso': {
        state: 'succeeded',
        roles: {
          '0x123': { role: 'user' },
        },
      },
    };

    await renderApp('/mu/mod/queue');
    expect(latestLocation).toBe('/not-allowed');
    expect(container.querySelector('[data-testid="not-allowed-view"]')).toBeTruthy();
  });

  it('starts and cleans up snow on desktop special-theme board layouts and closes create-board modal on mount', async () => {
    testState.isSpecialEnabled = true;

    await renderApp('/mu');

    // 4chan's count: 50 to 99 flakes per page load.
    const [{ flakeCount }] = testState.initSnowMock.mock.calls[0] as [{ flakeCount: number }];
    expect(flakeCount).toBeGreaterThanOrEqual(50);
    expect(flakeCount).toBeLessThanOrEqual(99);
    expect(testState.closeCreateBoardModalMock).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    expect(testState.removeSnowMock).toHaveBeenCalled();

    root = createRoot(container);
  });

  it('does not start snow for non-christmas special themes', async () => {
    testState.isSpecialEnabled = true;
    testState.shouldShowSnow = false;

    await renderApp('/mu');

    expect(testState.initSnowMock).not.toHaveBeenCalled();
    expect(testState.closeCreateBoardModalMock).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    expect(testState.removeSnowMock).toHaveBeenCalled();

    root = createRoot(container);
  });

  it('renders board, thread, and pending-post routes in the first commit once loadRouteModules resolved', async () => {
    testState.accountComments = { 0: {} };
    for (const [entry, view] of [
      ['/mu', 'feed-cache-container'],
      ['/mu/thread/comment-1', 'post-view'],
      [{ pathname: '/pending/0', state: { pendingPost: { communityAddress: 'music-posting.bso', index: 0 } } }, 'pending-post-view'],
    ] as const) {
      const pathname = typeof entry === 'string' ? entry : entry.pathname;
      expect(rendersBoardRoutes(pathname)).toBe(true);
      await loadRouteModules(pathname);
      // Not awaited: a route that suspended here would not have committed by the next line.
      act(() => {
        root.render(createElement(MemoryRouter, { initialEntries: [entry] }, createElement(App!), createElement(LocationProbe)));
      });
      expect(container.querySelector('[data-testid="board-header"]')).toBeTruthy();
      expect(container.querySelector(`[data-testid="${view}"]`)).toBeTruthy();
      act(() => root.unmount());
      root = createRoot(container);
    }
  });

  it("preloads the board routes from index.html on every route that renders them, by the app's route tree", async () => {
    const { ROUTE_PRELOAD_SCRIPT } = await import('../../scripts/vite-app-preload.mjs');
    const preloads = (pathname: string) => {
      const appended: unknown[] = [];
      new Function('location', 'document', ROUTE_PRELOAD_SCRIPT)(
        { hash: `#${pathname}` },
        {
          getElementById: () => ({ textContent: '["./assets/board-routes.js"]' }),
          createElement: () => ({ setAttribute() {} }),
          head: { appendChild: (link: unknown) => appended.push(link) },
        },
      );
      return appended.length > 0;
    };
    const boardPaths = [
      '/all',
      '/all/catalog/settings',
      '/subs',
      '/mod',
      '/mod/queue',
      '/search',
      '/search/directory',
      '/mu',
      '/mu/',
      '/mu/2',
      '/mu/settings',
      '/mu/catalog',
      '/mu/archive',
      '/mu/directory',
      '/mu/thread/comment-1',
      '/mu/thread/comment-1/settings',
      '/mu/mod/queue',
      '/pending/0',
      '/faq/2',
      '/directory',
    ];
    const otherPaths = ['/', '/faq', '/pass', '/pass/auth', '/rules', '/rules/mu', '/blotter', '/settings/raw-data', '/mu/board-settings', '/not-allowed', '/not-found'];
    for (const pathname of boardPaths) {
      expect([pathname, rendersBoardRoutes(pathname), preloads(pathname)]).toEqual([pathname, true, true]);
    }
    for (const pathname of otherPaths) {
      expect([pathname, rendersBoardRoutes(pathname), preloads(pathname)]).toEqual([pathname, false, false]);
    }
    // HashRouter reads a hash without its leading slash the same way.
    expect(rendersBoardRoutes('mu')).toBe(true);
  });

  it('offers a reload at the top of the screen when the directory vote refresh failed to download', async () => {
    await renderApp('/');
    expect(container.querySelector('[role="alert"]')).toBeNull();

    // A new root: the layout is part of a constant route tree, so a re-render would not reach it.
    act(() => root.unmount());
    root = createRoot(container);
    testState.directoryVoteRefreshDownloadFailed = true;
    await renderApp('/');
    expect(container.querySelector('[role="alert"]')?.className).toContain('floating');
    expect(container.querySelector('[data-testid="home-view"]')).toBeTruthy();
  });

  it('lets an error other than a failed import reach the root', async () => {
    const error = new Error('boards bar failed');
    testState.boardsBarError = error;
    // act rethrows an error that reaches the root uncaught.
    await expect(renderApp('/mu')).rejects.toBe(error);
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  describe('when a lazily imported module failed to download', () => {
    const originalLocation = window.location;
    let calls: string[];
    let cleanups: Array<() => void>;
    let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

    // A fresh App whose import of `path` fails, as after its chunk failed to download. `mock` restores
    // the module's mock from the top of this file afterwards.
    const importFailingApp = async (path: string, mock?: () => object, error: Error = new TypeError('Importing a module script failed.')) => {
      vi.resetModules();
      vi.doMock(path, () => {
        throw error;
      });
      cleanups.push(() => (mock ? vi.doMock(path, mock) : vi.doUnmock(path)));
      const { default: FailingApp } = await import('../app');
      const { loadRouteModules: loadFailingRouteModules } = await import('../route-modules');
      return { FailingApp, loadFailingRouteModules };
    };
    const settle = async () => {
      await act(async () => {
        await vi.dynamicImportSettled();
      });
      await flushEffects();
    };
    const renderFailingApp = async (FailingApp: React.ComponentType, entry: string) => {
      await act(async () => {
        root.render(createElement(MemoryRouter, { initialEntries: [entry] }, createElement(FailingApp), createElement(LocationProbe)));
      });
      await settle();
    };
    const navigateTo = async (to: string) => {
      await act(async () => {
        navigateFromTest!(to);
      });
      await settle();
    };
    const alert = () => container.querySelector('[role="alert"]');

    beforeEach(() => {
      calls = [];
      cleanups = [];
      Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, reload: vi.fn(() => calls.push('reload')) } });
      vi.stubGlobal(
        'fetch',
        vi.fn(async (file: string, init?: RequestInit) => {
          calls.push(`fetch ${file} ${init?.cache}`);
          return new Response();
        }),
      );
      consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      cleanups.forEach((cleanup) => cleanup());
      document.head.querySelectorAll('link[data-fivechan-route-preload]').forEach((link) => link.remove());
      consoleErrorSpy.mockRestore();
      vi.unstubAllGlobals();
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    });

    it('offers a reload instead of a blank page on the board routes', async () => {
      // index.html's preloads of the board routes on a cold board load, which the reload fetches again.
      const routePreloads = ['/assets/board-routes.js', '/assets/post.js'].map((href) => {
        const link = document.createElement('link');
        link.rel = 'modulepreload';
        link.href = href;
        link.setAttribute('data-fivechan-route-preload', '');
        document.head.appendChild(link);
        return link.href;
      });
      const { FailingApp, loadFailingRouteModules } = await importFailingApp('../board-routes');

      // From the home page, the first board navigation downloads the board routes.
      await renderFailingApp(FailingApp, '/');
      expect(container.querySelector('[data-testid="home-view"]')).toBeTruthy();
      await navigateTo('/mu');
      expect(alert()?.textContent).toContain('thread_update_connection_error');
      await clickButtonByText('refresh');
      // WebKit would serve the failed download again after a plain reload.
      expect(calls).toEqual([...routePreloads.map((href) => `fetch ${href} reload`), 'reload']);

      // The first render after loadRouteModules failed, as on a cold board load.
      act(() => root.unmount());
      root = createRoot(container);
      await expect(loadFailingRouteModules('/mu/thread/comment-1')).rejects.toThrow();
      await renderFailingApp(FailingApp, '/mu/thread/comment-1');
      expect(alert()?.textContent).toContain('thread_update_connection_error');
    });

    it('offers a reload in place of a lazy view, and other pages still render', async () => {
      const { FailingApp } = await importFailingApp('../views/faq');
      await renderFailingApp(FailingApp, '/');
      await navigateTo('/faq');
      expect(alert()?.textContent).toContain('thread_update_connection_error');
      await navigateTo('/');
      expect(container.querySelector('[data-testid="home-view"]')).toBeTruthy();
      expect(alert()).toBeNull();
    });

    it('lets an error a lazy view throws while evaluating reach the root', async () => {
      const error = new ReferenceError('faq is not defined');
      const { FailingApp } = await importFailingApp('../views/faq', undefined, error);
      await renderFailingApp(FailingApp, '/');
      // act rethrows an error that reaches the root uncaught (Vitest wraps a mock's error as its cause).
      await expect(navigateTo('/faq')).rejects.toMatchObject({ cause: error });
      expect(alert()).toBeNull();
    });

    it('offers a reload at the top of the screen in place of a modal', async () => {
      const { FailingApp, loadFailingRouteModules } = await importFailingApp('../components/settings-modal', () => ({ default: MockSettingsModal }));
      await loadFailingRouteModules('/mu');
      await renderFailingApp(FailingApp, '/mu');
      await navigateTo('/mu/settings');
      expect(alert()?.textContent).toContain('thread_update_connection_error');
      expect(alert()?.className).toContain('floating');
      expect(container.querySelector('[data-testid="boards-bar"]')).toBeTruthy();
    });

    it('reports a modal that downloads with the first render without blanking the page or the other modals', async () => {
      const { FailingApp } = await importFailingApp('../components/directory-modal', () => ({ default: makeNamedComponent('directory-modal') }));
      await renderFailingApp(FailingApp, '/');
      expect(alert()?.textContent).toContain('thread_update_connection_error');
      expect(alert()?.className).toContain('floating');
      expect(container.querySelector('[data-testid="home-view"]')).toBeTruthy();
      // Posting needs the challenge modal.
      expect(container.querySelector('[data-testid="challenge-modal"]')).toBeTruthy();
      expect(container.querySelector('[data-testid="disclaimer-modal"]')).toBeTruthy();
    });
  });
});
