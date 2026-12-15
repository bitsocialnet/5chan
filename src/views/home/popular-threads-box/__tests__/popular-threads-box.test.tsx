import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedStateString } from '../../../../hooks/use-state-string';
import usePopularPosts from '../../../../hooks/use-popular-posts';
import { getProviderPopularPosts, getStatsProviderSnapshot } from '../../../../lib/stats-provider-snapshot';
import usePrefetchStore from '../../../../stores/use-prefetch-store';
import useStatsProvidersStore from '../../../../stores/use-stats-providers-store';
import PopularThreadsBox from '../popular-threads-box';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  communities: [] as unknown[],
  feedStateString: 'Downloading boards',
  isLoading: false,
  requestedCommunityIdentifiers: [] as string[][],
  requestedCommunities: [] as unknown[][],
  revealedPopularPosts: undefined as
    | Array<{
        cid: string;
        communityAddress: string;
        content: string;
        link: string;
        thumbnailUrl: string;
        title: string;
      }>
    | undefined,
  popularPosts: [] as Array<{
    author?: { address: string };
    cid: string;
    communityAddress: string;
    content: string;
    link: string;
    thumbnailUrl: string;
    title: string;
  }>,
  providerPopularPosts: [] as unknown[] | Promise<unknown[]>,
  providerSnapshot: null as unknown,
  account: { id: 'account' } as unknown,
  rolesByCommunity: {} as Record<string, Record<string, { role: string }>>,
}));

// The app requests each result once, so every render reads the same promise.
const requests = new Map<unknown, Promise<unknown>>();
const request = (value: unknown) => {
  if (!requests.has(value)) requests.set(value, Promise.resolve(value));
  return requests.get(value);
};

vi.mock('../../../../lib/stats-provider-snapshot', () => ({
  getStatsProviderSnapshot: vi.fn(() => request(testState.providerSnapshot)),
  getProviderPopularPosts: vi.fn(() => request(testState.providerPopularPosts)),
}));

vi.mock('../../../../lib/stats-provider-verification', () => ({
  verifyProviderThread: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('../../../../hooks/use-active-account-field', () => ({
  useActiveAccountField: (select: (account: unknown) => unknown) => select(testState.account),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', async (importOriginal) => ({
  getCommentMedia: (await importOriginal<typeof import('@bitsocial/bitsocial-react-hooks')>()).getCommentMedia,
  useCommunities: ({ communities }: { communities: unknown[] }) => {
    testState.requestedCommunities.push(communities);
    return { communities: testState.communities };
  },
}));

vi.mock('../../../../hooks/use-community-identifiers', () => ({
  useCommunityIdentifiers: (addresses?: string[]) => {
    testState.requestedCommunityIdentifiers.push(addresses || []);
    return (addresses || []).map((address) => ({ name: address, publicKey: `${address}-key` }));
  },
}));

// A board missing here is one the communities store has not loaded.
vi.mock('../../../../hooks/use-stable-community', () => ({
  useCommunityField: (address: string | undefined, selector: (community: { roles: Record<string, { role: string }> }) => unknown) =>
    address && testState.rolesByCommunity[address] ? selector({ roles: testState.rolesByCommunity[address] }) : undefined,
}));

vi.mock('../../../../hooks/use-state-string', () => ({
  useFeedStateString: vi.fn(() => testState.feedStateString),
}));

vi.mock('../../../../hooks/use-popular-posts', () => ({
  getRevealedPopularPosts: vi.fn(() => testState.revealedPopularPosts),
  default: vi.fn(() => ({
    error: null,
    isLoading: testState.isLoading,
    popularPosts: testState.popularPosts,
  })),
}));

vi.mock('../../../../components/catalog-post-media', () => ({
  CatalogPostMedia: ({ cid, commentMediaInfo }: { cid: string; commentMediaInfo?: unknown }) =>
    createElement('div', { 'data-testid': 'popular-thread-media', 'data-preview': commentMediaInfo ? 'ready' : 'waiting' }, cid),
}));

vi.mock('../../box-modal', () => ({
  default: () => createElement('button', { 'aria-label': 'filters' }),
}));

const directories = [
  { address: 'music-posting.bso', title: '/mu/ - Music' },
  { address: 'tech-posting.bso', title: '/g/ - Technology' },
  { address: 'tv-posting.bso', title: '/tv/ - Television & Film Directory' },
];

let container: HTMLDivElement;
let root: Root;

const renderPopularThreadsBox = async () => {
  await act(async () => {
    root.render(createElement(MemoryRouter, {}, createElement(PopularThreadsBox, { directories, directoryAddresses: directories.map((entry) => entry.address) })));
  });
};

describe('PopularThreadsBox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requests.clear();
    usePrefetchStore.setState({ popularThreadsReady: false });
    testState.communities = directories.map((entry) => ({ address: entry.address }));
    testState.feedStateString = 'Downloading boards';
    testState.isLoading = false;
    testState.requestedCommunityIdentifiers = [];
    testState.requestedCommunities = [];
    testState.revealedPopularPosts = undefined;
    testState.providerPopularPosts = [];
    testState.providerSnapshot = null;
    testState.account = { id: 'account' };
    testState.rolesByCommunity = {};
    useStatsProvidersStore.setState({ usePureP2PStats: false });
    testState.popularPosts = [
      {
        cid: 'thread-1',
        communityAddress: 'music-posting.bso',
        content: 'thread content',
        link: 'https://cdn.example/thread-1.jpg',
        thumbnailUrl: 'https://cdn.example/thread-1-thumb.jpg',
        title: 'thread title',
      },
    ];

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('does not subscribe to feed state once popular threads are visible', async () => {
    await renderPopularThreadsBox();

    expect(container.textContent).toContain('Music');
    expect(container.textContent).toContain('thread title');
    expect(vi.mocked(useFeedStateString)).not.toHaveBeenCalled();
  });

  it('does not subscribe to board communities once the popular posts cache is revealed', async () => {
    testState.revealedPopularPosts = testState.popularPosts;

    await renderPopularThreadsBox();

    expect(testState.requestedCommunityIdentifiers.at(-1)).toEqual([]);
    expect(testState.requestedCommunities).toEqual([[]]);
    expect(container.textContent).toContain('thread title');
  });

  it('preserves literal preview markers without applying body markdown styles', async () => {
    testState.popularPosts = [
      {
        cid: 'thread-markers',
        communityAddress: 'music-posting.bso',
        content: '>we got 5chan before Half Life 3\n*poisons u*',
        link: 'https://cdn.example/thread-markers.jpg',
        thumbnailUrl: 'https://cdn.example/thread-markers-thumb.jpg',
        title: '',
      },
    ];

    await renderPopularThreadsBox();

    expect(container.textContent).toContain('>we got 5chan before Half Life 3');
    expect(container.textContent).toContain('*poisons u*');
    expect(container.querySelector('.greentext')).toBeNull();
    expect(container.querySelector('.spoilertext')).toBeNull();
  });

  it('shows no title separator when the body is only a fortune or dice marker', async () => {
    const thread = testState.popularPosts[0];
    testState.popularPosts = [
      // /b/ reads fortunes and /tg/ reads dice; /mu/ reads neither, so its marker stays text.
      { ...thread, cid: 'thread-fortune', communityAddress: 'random-nsfw.bso', content: '[fortune]' },
      { ...thread, cid: 'thread-dice', communityAddress: 'traditional-games.bso', content: '[dice=1d6]rolling', title: 'dice title' },
      { ...thread, cid: 'thread-typed', content: '[dice=1d6] syntax', title: 'typed title' },
    ];

    await renderPopularThreadsBox();

    expect(container.textContent).toContain('thread title');
    expect(container.textContent).not.toContain('thread title:');
    expect(container.textContent).toContain('dice title: rolling');
    expect(container.textContent).toContain('typed title: [dice=1d6] syntax');
  });

  it('drops BBCode tags unless the board shows the author is not staff', async () => {
    testState.rolesByCommunity = { 'music-posting.bso': { 'mod-address': { role: 'moderator' } } };
    const thread = { ...testState.popularPosts[0], content: '[b][color=red]Rules[/color][/b] [u]here[/u]', title: '' };
    testState.popularPosts = [
      { ...thread, author: { address: 'mod-address' }, cid: 'thread-staff' },
      { ...thread, author: { address: 'user-address' }, cid: 'thread-user' },
      // tech-posting.bso is not in the store yet, as on a stats provider's list.
      { ...thread, author: { address: 'user-address' }, cid: 'thread-unloaded-board', communityAddress: 'tech-posting.bso' },
    ];

    await renderPopularThreadsBox();

    const previews = [...container.querySelectorAll('[class*="threadContent"]')].map((preview) => preview.textContent);
    expect(previews).toEqual(['Rules here', '[b][color=red]Rules[/color][/b] [u]here[/u]', 'Rules here']);
  });

  it('does not show a stale directory suffix in board titles', async () => {
    testState.popularPosts = [
      {
        cid: 'thread-tv',
        communityAddress: 'tv-posting.bso',
        content: 'thread content',
        link: 'https://cdn.example/thread-tv.jpg',
        thumbnailUrl: 'https://cdn.example/thread-tv-thumb.jpg',
        title: '',
      },
    ];

    await renderPopularThreadsBox();

    expect(container.textContent).toContain('Television & Film');
    expect(container.textContent).not.toContain('Television & Film Directory');
  });

  it('releases startup downloads when P2P threads appear, not on the loading or empty state', async () => {
    useStatsProvidersStore.setState({ usePureP2PStats: true });
    testState.isLoading = true;
    await renderPopularThreadsBox();
    expect(usePrefetchStore.getState().popularThreadsReady).toBe(false);
    testState.isLoading = false;
    const posts = testState.popularPosts;
    testState.popularPosts = [];
    await renderPopularThreadsBox();
    expect(usePrefetchStore.getState().popularThreadsReady).toBe(false);
    testState.popularPosts = posts;
    await renderPopularThreadsBox();
    expect(usePrefetchStore.getState().popularThreadsReady).toBe(true);
  });

  it('shows verified provider threads without loading the boards over P2P', async () => {
    testState.providerSnapshot = { boards: new Map(), generatedAt: 1, providerId: 'stats-bitsocial-net' };
    testState.providerPopularPosts = [{ ...testState.popularPosts[0], cid: 'provider-thread', title: 'provider thread title' }];

    await renderPopularThreadsBox();

    expect(container.textContent).toContain('provider thread title');
    expect(usePrefetchStore.getState().popularThreadsReady).toBe(true);
    expect(vi.mocked(getStatsProviderSnapshot).mock.calls).toEqual(expect.arrayContaining([['boards']]));
    expect(vi.mocked(getStatsProviderSnapshot)).not.toHaveBeenCalledWith('stats');
    expect(vi.mocked(getProviderPopularPosts)).toHaveBeenCalledWith(
      testState.providerSnapshot,
      directories.map((entry) => ({ address: entry.address, publicKey: `${entry.address}-key` })),
      expect.any(Function),
    );
    expect(vi.mocked(usePopularPosts)).not.toHaveBeenCalled();
    expect(testState.requestedCommunities).toEqual([]);
  });

  it('shows only verified threads before account startup finishes and keeps them after it finishes', async () => {
    testState.providerSnapshot = { boards: new Map(), generatedAt: 1, providerId: 'stats-bitsocial-net' };
    testState.account = undefined;
    const posts = [{ ...testState.popularPosts[0], cid: 'verified', title: 'verified title' }];
    let finishVerification!: (posts: typeof testState.popularPosts) => void;
    testState.providerPopularPosts = new Promise<typeof testState.popularPosts>((resolve) => {
      finishVerification = resolve;
    });
    await renderPopularThreadsBox();
    expect(getProviderPopularPosts).toHaveBeenCalled();
    expect(container.textContent).toContain('loading');
    expect(container.querySelector('a')).toBeNull();

    await act(async () => finishVerification(posts));
    const link = container.querySelector('a');
    expect(link?.getAttribute('href')).toContain('/thread/verified');
    expect(container.textContent).toContain('verified title');
    expect(link?.getAttribute('aria-label')).toBe('verified title');
    expect(link?.querySelector('[data-preview="waiting"]')).toBeTruthy();
    expect(usePrefetchStore.getState().popularThreadsReady).toBe(false);

    testState.account = { id: 'account' };
    await renderPopularThreadsBox();
    expect(container.querySelector('a')).toBe(link);
    expect(link?.querySelector('[data-preview="ready"]')).toBeTruthy();
    expect(usePrefetchStore.getState().popularThreadsReady).toBe(true);
    expect(vi.mocked(usePopularPosts)).not.toHaveBeenCalled();
    expect(testState.requestedCommunities).toEqual([]);
  });

  it('releases previews and preloads even when account startup stalls', async () => {
    vi.useFakeTimers();
    try {
      testState.providerSnapshot = { boards: new Map(), generatedAt: 1, providerId: 'stats-bitsocial-net' };
      testState.providerPopularPosts = testState.popularPosts;
      testState.account = undefined;
      await renderPopularThreadsBox();

      expect(container.querySelector('a')?.getAttribute('href')).toContain('/thread/thread-1');
      await act(async () => {
        vi.advanceTimersByTime(2999);
      });
      expect(container.querySelector('[data-preview="waiting"]')).toBeTruthy();
      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(container.querySelector('[data-preview="ready"]')).toBeTruthy();
      expect(usePrefetchStore.getState().popularThreadsReady).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('falls back to P2P when the provider has no usable threads', async () => {
    testState.providerSnapshot = { boards: new Map(), generatedAt: 1, providerId: 'stats-bitsocial-net' };

    await renderPopularThreadsBox();

    expect(container.textContent).toContain('thread title');
    expect(vi.mocked(usePopularPosts)).toHaveBeenCalled();
  });

  it('falls back to P2P when no stats provider answers', async () => {
    await renderPopularThreadsBox();

    expect(vi.mocked(getProviderPopularPosts)).not.toHaveBeenCalled();
    expect(container.textContent).toContain('thread title');
    expect(testState.requestedCommunities.at(-1)).toEqual(directories.map((entry) => ({ name: entry.address, publicKey: `${entry.address}-key` })));
  });

  it('does not contact a stats provider in pure P2P mode', async () => {
    useStatsProvidersStore.setState({ usePureP2PStats: true });

    await renderPopularThreadsBox();

    expect(vi.mocked(getStatsProviderSnapshot)).not.toHaveBeenCalled();
    expect(container.textContent).toContain('thread title');
  });

  it('subscribes to feed state only while popular threads are loading', async () => {
    testState.isLoading = true;
    testState.popularPosts = [];

    await renderPopularThreadsBox();

    expect(container.textContent).toContain('Downloading boards');
    expect(vi.mocked(useFeedStateString)).toHaveBeenCalledWith(['music-posting.bso', 'tech-posting.bso', 'tv-posting.bso']);
  });

  it('still loads boards after a reload when the worksafe-only and nsfw-only options were both saved as on', async () => {
    // Two tabs can each save one of the old per-option flags, leaving both on.
    localStorage.setItem('showWorksafeContentOnly', 'true');
    localStorage.setItem('showNsfwContentOnly', 'true');
    vi.resetModules();
    // A second copy of the media utils would open its thumbnail cache twice.
    vi.doMock('../../../../lib/utils/media-utils', () => ({ getCommentCoverMediaInfo: () => undefined }));
    try {
      const { MemoryRouter: FreshMemoryRouter } = await import('react-router-dom');
      const { default: FreshPopularThreadsBox } = await import('../popular-threads-box');

      await act(async () => {
        root.render(
          createElement(FreshMemoryRouter, {}, createElement(FreshPopularThreadsBox, { directories, directoryAddresses: directories.map((entry) => entry.address) })),
        );
      });

      expect(testState.requestedCommunityIdentifiers[0]).toEqual(['music-posting.bso', 'tech-posting.bso', 'tv-posting.bso']);
    } finally {
      vi.doUnmock('../../../../lib/utils/media-utils');
      localStorage.clear();
    }
  });
});
