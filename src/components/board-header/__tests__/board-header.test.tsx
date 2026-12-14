import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import BoardHeader from '../board-header';
import { TRASH_BOARD_ADDRESS, TRASH_BOARD_TITLE } from '../../../lib/special-boards';
import useSearchSummaryStore from '../../../stores/use-search-summary-store';
import useMultiboardModalStore from '../../../stores/use-multiboard-modal-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  accountComment: undefined as { communityAddress?: string } | undefined,
  community: { address: 'music-posting.bso' } as { address?: string; name?: string; publicKey?: string } | undefined,
  communityIdentifier: { name: 'music-posting.bso' } as { name?: string; publicKey?: string } | undefined,
  directories: [{ address: 'music-posting.bso', title: '/mu/ - Music' }] as Array<{ address: string; title?: string }>,
  isMobile: false,
  navigateMock: vi.fn(),
  offlineIconClass: 'offline',
  offlineTitle: 'Board offline',
  resolvedAddress: 'music-posting.bso' as string | undefined,
  resolvedAddressListeners: [] as Array<() => void>,
  shouldShowSnow: false,
  stableCommunity: {
    address: 'music-posting.bso',
    shortAddress: 'music-posting.bso',
    title: '/mu/ - Music',
  } as { address?: string; shortAddress?: string; title?: string } | undefined,
  subscriptionsCount: 2,
  multiboards: [] as Array<{ id: string; name: string; boards: string[] }>,
  communities: {
    'music-posting.bso': { address: 'music-posting.bso' },
  } as Record<string, unknown>,
  useIsCommunityOfflineValue: {
    isOffline: false,
    isOnlineStatusLoading: false,
    offlineIconClass: 'offline',
    offlineTitle: 'Board offline',
  },
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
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
  useAccount: () => undefined,
  useAccountComment: () => testState.accountComment,
  useCommunity: () => testState.community,
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts', () => ({
  default: (selector: (state: { activeAccountId?: string; accounts: Record<string, { subscriptions?: string[]; multiboards?: unknown }> }) => unknown) =>
    selector({
      accounts: {
        active: {
          subscriptions: Array.from({ length: testState.subscriptionsCount }, () => 'sub'),
          multiboards: testState.multiboards,
        },
      },
      activeAccountId: 'active',
    }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities', () => ({
  default: (selector: (state: { communities: typeof testState.communities }) => unknown) =>
    selector({
      communities: testState.communities,
    }),
}));

vi.mock('../../../hooks/use-stable-community', () => ({
  useStableCommunity: () => testState.stableCommunity,
}));

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => testState.directories,
}));

vi.mock('../../../hooks/use-community-identifiers', () => ({
  useCommunityIdentifier: () => testState.communityIdentifier,
}));

vi.mock('../../../hooks/use-resolved-community-address', () => ({
  useResolvedCommunityAddress: () =>
    React.useSyncExternalStore(
      (listener) => {
        testState.resolvedAddressListeners.push(listener);
        return () => {
          testState.resolvedAddressListeners = testState.resolvedAddressListeners.filter((candidate) => candidate !== listener);
        };
      },
      () => testState.resolvedAddress,
      () => testState.resolvedAddress,
    ),
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../../../hooks/use-is-community-offline', () => ({
  default: () => testState.useIsCommunityOfflineValue,
}));

vi.mock('../../../stores/use-special-theme-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../stores/use-special-theme-store')>()),
  shouldShowSnow: () => testState.shouldShowSnow,
}));

vi.mock('../../tooltip/tooltip', () => ({
  default: ({ content, children }: { content: string; children: React.ReactNode }) =>
    createElement('span', { 'data-testid': 'tooltip', 'data-content': content }, children),
}));

vi.mock('../../../generated/asset-manifest', () => ({
  BANNERS: ['banner-a.png', 'banner-b.png'],
}));

let container: HTMLDivElement;
let root: Root;

const renderHeader = async (initialEntry: string | { pathname: string; state?: unknown }) => {
  // Route patterns mirror the app's board routes so the component sees real params (e.g. boardIdentifier).
  const element = createElement(BoardHeader);
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [initialEntry] },
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/all', element }),
          createElement(Route, { path: '/subs', element }),
          createElement(Route, { path: '/pending/:accountCommentIndex', element }),
          createElement(Route, { path: '/search', element }),
          createElement(Route, { path: '/search/catalog', element }),
          createElement(Route, { path: '/search/directory', element }),
          createElement(Route, { path: '/:boardIdentifier', element }),
        ),
      ),
    );
  });
};

describe('BoardHeader', () => {
  let mathRandomSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    vi.clearAllMocks();
    useSearchSummaryStore.setState({ providerId: null, query: '', postStatus: 'active', status: 'pending', total: null });
    testState.accountComment = undefined;
    testState.community = { address: 'music-posting.bso' };
    testState.communityIdentifier = { name: 'music-posting.bso' };
    testState.directories = [{ address: 'music-posting.bso', title: '/mu/ - Music' }];
    testState.isMobile = false;
    testState.navigateMock.mockReset();
    testState.offlineIconClass = 'offline';
    testState.offlineTitle = 'Board offline';
    testState.resolvedAddress = 'music-posting.bso';
    testState.resolvedAddressListeners = [];
    testState.shouldShowSnow = false;
    testState.stableCommunity = {
      address: 'music-posting.bso',
      shortAddress: 'music-posting.bso',
      title: '/mu/ - Music',
    };
    testState.subscriptionsCount = 2;
    testState.multiboards = [];
    testState.communities = {
      'music-posting.bso': { address: 'music-posting.bso' },
    };
    testState.useIsCommunityOfflineValue = {
      isOffline: false,
      isOnlineStatusLoading: false,
      offlineIconClass: 'offline',
      offlineTitle: 'Board offline',
    };
    mathRandomSpy = vi.spyOn(Math, 'random').mockReturnValue(0);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mathRandomSpy.mockRestore();
  });

  it('renders the all view title and banner chrome on desktop', async () => {
    await renderHeader('/all');

    expect(container.textContent).toContain('/all/ - All 5chan Directories');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('banner-a.png');
    expect(container.textContent).not.toContain('subscriptions_subtitle');
    expect(container.textContent).toContain('all_subtitle');
  });

  it('titles a custom board list and reopens the picker on its boards from its board row', async () => {
    useMultiboardModalStore.setState({ modal: null });

    await renderHeader('/all?c=mu,nope,jazz-posting.bso');

    expect(container.textContent).toContain('/all/ - /mu/+/nope/+jazz-posting.bso');
    const links = Array.from(container.querySelectorAll('[class*="boardCategoryList"] a')).map((link) => [link.textContent, link.getAttribute('href')]);
    expect(links).toEqual([
      ['mu', '/mu'],
      ['jazz-posting.bso', '/jazz-posting.bso'],
    ]);
    const editButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Edit');

    await act(async () => {
      editButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(useMultiboardModalStore.getState().modal).toEqual({ kind: 'editor', boards: ['mu', 'nope', 'jazz-posting.bso'] });
    useMultiboardModalStore.setState({ modal: null });
  });

  it('titles a saved multiboard from the account and edits it', async () => {
    testState.multiboards = [{ id: 'tech', name: 'Tech', boards: ['mu'] }];
    useMultiboardModalStore.setState({ modal: null });

    try {
      await renderHeader('/all?c=@tech');
      expect(container.textContent).toContain('/all/ - Tech');
      const editButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'Edit');
      await act(async () => {
        editButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
      });
      expect(useMultiboardModalStore.getState().modal).toEqual({ kind: 'editor', multiboardId: 'tech' });
    } finally {
      useMultiboardModalStore.setState({ modal: null });
    }
  });

  it('says when the account does not have the saved multiboard a link names', async () => {
    await renderHeader('/all?c=@gone');

    expect(container.textContent).toContain('/all/ - @gone');
    expect(container.textContent).toContain('multiboard_not_saved');
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Edit')).toBe(false);
  });

  it('does not offer the picker on a named category', async () => {
    await renderHeader('/all?c=creative');

    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'Edit')).toBe(false);
  });

  it('titles the archive search with its query and provider, without board status chrome', async () => {
    await renderHeader('/search?q=esteban');

    expect(container.textContent).toContain('5chan Search `esteban`');
    expect(container.textContent).toContain('results_provided_by 5archive.org');
    // The subtitle is plain text, like the board address one; the directory has its own button.
    expect(container.querySelector('[class*="boardSubtitle"] a')).toBeNull();
    expect(container.querySelector('[data-testid="tooltip"]')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    await renderHeader('/search/directory');
    expect(container.textContent).toContain('search_provider_directory_subtitle');
  });

  it('credits no indexer when the search failed', async () => {
    useSearchSummaryStore.getState().setSummary('esteban', 'active', 'failed');
    await renderHeader('/search?q=esteban');

    expect(container.textContent).toContain('5chan Search `esteban`');
    expect(container.textContent).not.toContain('results_provided_by');
  });

  it('adds the matched comment count to the archive search title once the results report it', async () => {
    useSearchSummaryStore.getState().setSummary('esteban', 'active', 'answered', 29, '5archive');
    await renderHeader('/search?q=esteban');

    expect(container.textContent).toContain('5chan Search `esteban` 29 comments');

    // A count from an earlier query is never shown for the current one.
    act(() => root.unmount());
    root = createRoot(container);
    await renderHeader('/search?q=other');
    expect(container.textContent).toContain('5chan Search `other`');
    expect(container.textContent).not.toContain('29 comments');
  });

  it('hides a count and failure belonging to another post status', async () => {
    useSearchSummaryStore.getState().setSummary('esteban', 'archived', 'answered', 29, '5archive');
    await renderHeader('/search?q=esteban');
    expect(container.textContent).not.toContain('29 comments');

    await act(async () => useSearchSummaryStore.getState().setSummary('esteban', 'archived', 'failed'));
    expect(container.textContent).toContain('results_provided_by 5archive.org');

    await act(async () => useSearchSummaryStore.getState().setSummary('esteban', 'active', 'answered', 7, '5archive'));
    expect(container.textContent).toContain('7 comments');
  });

  it('renders a clickable subscriptions subtitle that navigates to subscription settings', async () => {
    await renderHeader('/subs');

    expect(container.textContent).toContain('/subs/ - Subscriptions');
    expect(container.textContent).toContain('subscriptions_subtitle:{"count":2}');

    const clickableSubtitle = Array.from(container.querySelectorAll('button')).find((button) => button.textContent?.includes('subscriptions_subtitle'));
    await act(async () => {
      clickableSubtitle?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(testState.navigateMock).toHaveBeenCalledWith('/subs/settings?section=subscriptions-settings');
  });

  it('renders the board title, address subtitle, and offline indicator for board routes', async () => {
    testState.useIsCommunityOfflineValue = {
      isOffline: true,
      isOnlineStatusLoading: false,
      offlineIconClass: 'offline',
      offlineTitle: 'Board offline',
    };

    await renderHeader('/mu');

    expect(container.textContent).toContain('/mu/ - Music');
    expect(container.textContent).toContain('music-posting.bso');
    expect(container.querySelector('[data-testid="tooltip"]')?.getAttribute('data-content')).toBe('Board offline');
    expect(container.querySelector('img')?.getAttribute('src')).toBe('banner-a.png');
  });

  it('renders the current directory winner subtitle as plain text on directory-code routes', async () => {
    testState.community = { address: 'bizraelis.bso' };
    testState.communityIdentifier = { name: 'bizraelis.bso' };
    testState.directories = [{ address: 'bizraelis.bso', title: '/biz/ - Business & Finance' }];
    testState.resolvedAddress = 'bizraelis.bso';
    testState.stableCommunity = { address: 'bizraelis.bso', shortAddress: 'bizraelis.bso', title: '/biz/ - Business & Finance' };

    await renderHeader('/biz');

    expect(container.textContent).toContain('/biz/ - Business & Finance');

    // The subtitle explains the directory mechanism on hover; navigation stays with the [Directory] board button.
    const winnerSubtitle = container.querySelector('span[title^="directory_subtitle"]');
    expect(winnerSubtitle?.textContent).toBe('directory_winner_subtitle:{"boardIdentifier":"biz","address":"bizraelis.bso"}');
    expect(winnerSubtitle?.getAttribute('title')).toBe('directory_subtitle:{"boardIdentifier":"biz"}');
    expect(container.querySelector('a')).toBeNull();
  });

  it('keeps the raw address subtitle for direct board-address routes', async () => {
    testState.directories = [];

    await renderHeader('/music-posting.bso');

    const addressSubtitle = container.querySelector('span[title="board_address_tooltip"]');
    expect(addressSubtitle?.textContent).toBe('music-posting.bso');
    expect(container.querySelector('a[href$="/directory"]')).toBeNull();
  });

  it('titles an untitled board by its .bso name without the suffix', async () => {
    testState.directories = [];
    testState.stableCommunity = { address: 'music-posting.bso', shortAddress: 'music-posting.bso' };

    await renderHeader('/music-posting.bso');

    expect(container.querySelector('[class*="boardTitle"]')?.textContent).toBe('music-posting');
  });

  it('keeps the banner stable while a directory route resolves different board candidates', async () => {
    await renderHeader('/biz');
    const banner = container.querySelector('img');
    expect(banner?.getAttribute('src')).toBe('banner-a.png');
    mathRandomSpy.mockReturnValue(0.75);

    await act(async () => {
      testState.resolvedAddress = 'bizraelis.bso';
      testState.resolvedAddressListeners.forEach((listener) => listener());
    });

    expect(container.querySelector('img')?.getAttribute('src')).toBe('banner-a.png');
    expect(container.querySelector('img')).toBe(banner);
  });

  it('keeps board metadata while an optimistic pending post is being persisted', async () => {
    testState.accountComment = undefined;
    testState.resolvedAddress = undefined;

    await renderHeader({ pathname: '/pending/0', state: { pendingPost: { communityAddress: 'music-posting.bso', index: 0 } } });

    expect(container.textContent).toContain('/mu/ - Music');
    expect(container.textContent).toContain('music-posting.bso');
  });

  it('renders hidden special board metadata without a directory entry', async () => {
    testState.directories = [];
    testState.resolvedAddress = TRASH_BOARD_ADDRESS;
    testState.stableCommunity = undefined;

    await renderHeader('/trash');

    expect(container.textContent).toContain(TRASH_BOARD_TITLE);
    expect(container.textContent).toContain(TRASH_BOARD_ADDRESS);
  });

  it('keeps hidden special board subtitles on the canonical BSO address', async () => {
    testState.directories = [{ address: 'off-topic.eth', title: '/trash/ - Off-topic' }];
    testState.resolvedAddress = TRASH_BOARD_ADDRESS;
    testState.stableCommunity = {
      address: 'off-topic.eth',
      shortAddress: 'off-topic.eth',
      title: '/trash/ - Off-topic',
    };

    await renderHeader('/trash');

    expect(container.textContent).toContain(TRASH_BOARD_TITLE);
    expect(container.textContent).toContain(TRASH_BOARD_ADDRESS);
    expect(container.textContent).not.toContain('off-topic.eth');
  });

  it('renders the board loading indicator while online status is still loading', async () => {
    testState.useIsCommunityOfflineValue = {
      isOffline: false,
      isOnlineStatusLoading: true,
      offlineIconClass: 'yellowOfflineIcon',
      offlineTitle: 'downloading board...',
    };

    await renderHeader('/mu');

    expect(container.querySelector('[data-testid="tooltip"]')?.getAttribute('data-content')).toBe('downloading board...');
    expect(container.querySelector('.yellowOfflineIcon')).not.toBeNull();
  });
});
