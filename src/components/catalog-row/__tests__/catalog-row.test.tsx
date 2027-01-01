import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { useReplies } from '@bitsocial/bitsocial-react-hooks';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CatalogRow from '../catalog-row';
import { CatalogPostMedia } from '../../catalog-post-media';
import usePinnedCatalogThreadsStore from '../../../stores/use-pinned-catalog-threads-store';
import useImageFiltersStore from '../../../stores/use-image-filters-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type TestComment = {
  author?: {
    address?: string;
    displayName?: string;
    shortAddress?: string;
  };
  cid: string;
  content?: string;
  crosspost?: { cid: string; comment: Record<string, unknown> };
  commentModeration?: {
    archived?: boolean;
  };
  link?: string;
  linkHeight?: number;
  linkWidth?: number;
  locked?: boolean;
  parentCid?: string;
  pinned?: boolean;
  postCid?: string;
  removed?: boolean;
  replyCount?: number;
  replies?: {
    pages?: Record<
      string,
      {
        comments?: TestComment[];
      }
    >;
  };
  spoiler?: boolean;
  communityAddress?: string;
  thumbnailUrl?: string;
  timestamp?: number;
  title?: string;
};

const stillRequests = vi.hoisted(() => new Map<string, (still?: { height: number; width: number }) => void>());

const testState = vi.hoisted(() => ({
  crosspostSources: {} as Record<string, Record<string, unknown>>,
  directories: [{ address: 'music-posting.bso', features: {}, title: '/mu/ - Music' }] as Array<{
    address: string;
    features?: Record<string, unknown>;
    title?: string;
  }>,
  gifFrameStatus: 'idle' as 'failed' | 'idle' | 'ready',
  gifFrameUrl: undefined as string | undefined,
  hiddenCids: new Set<string>(),
  imageSize: 'Small' as 'Large' | 'Small',
  linkCount: 0,
  mediaInfoByLink: {} as Record<string, { patternThumbnailUrl?: string; thumbnail?: string; type: string; url: string }>,
  lastRepliesComment: undefined as TestComment | undefined,
  replies: [] as TestComment[],
  replyListeners: new Set<() => void>(),
  roleByAddress: {} as Record<string, { commentAuthorRole?: string; isCommentAuthorMod: boolean }>,
  showOPComment: true,
  showSnow: false,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCrosspost: ({ crosspost }: { crosspost?: { cid: string } }) => (crosspost && testState.crosspostSources[crosspost.cid]) || {},
  useReplies: vi.fn(({ comment, sortType }: { comment?: TestComment; sortType?: string }) => {
    const replies = React.useSyncExternalStore(
      (listener) => {
        testState.replyListeners.add(listener);
        return () => testState.replyListeners.delete(listener);
      },
      () => testState.replies,
    );
    if (comment) {
      testState.lastRepliesComment = comment;
    }

    const preloadedReplies =
      comment?.replies?.pages?.[sortType || 'best']?.comments ?? Object.values(comment?.replies?.pages ?? {}).find((page) => page?.comments?.length)?.comments;

    const compatiblePreloadedReplies: TestComment[] = [];
    if (preloadedReplies?.length && comment?.communityAddress) {
      for (const reply of preloadedReplies) {
        if (!reply?.communityAddress || reply.communityAddress !== comment.communityAddress) {
          break;
        }
        compatiblePreloadedReplies.push(reply);
      }
    }

    return {
      replies: comment ? (compatiblePreloadedReplies.length ? compatiblePreloadedReplies : replies) : [],
    };
  }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js', () => ({
  default: {
    createInstance: () => ({
      entries: vi.fn().mockResolvedValue([]),
      getItem: vi.fn(),
      removeItem: vi.fn(),
      setItem: vi.fn(),
    }),
  },
}));

vi.mock('@floating-ui/react', () => ({
  offset: () => ({}),
  size: () => ({}),
  useFloating: () => ({
    floatingStyles: {},
    refs: {
      floating: { current: null },
      reference: { current: null },
      setFloating: () => undefined,
      setReference: () => undefined,
    },
    update: () => undefined,
  }),
}));

vi.mock('../../../lib/get-short-address', () => ({
  default: () => 'mu',
}));

vi.mock('../../../stores/use-special-theme-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../stores/use-special-theme-store')>()),
  shouldShowSnow: () => testState.showSnow,
}));

vi.mock('../../../hooks/use-post-page-number', () => ({
  usePostPageNumber: ({ postCid }: { postCid?: string }) => (postCid ? 2 : undefined),
}));

vi.mock('../../../lib/utils/time-utils', () => ({
  getFormattedTimeAgo: (timestamp?: number) => `ago:${timestamp}`,
}));

vi.mock('../../../lib/utils/post-menu-props', () => ({
  selectPostMenuProps: (post?: TestComment) => ({ cid: post?.cid }),
}));

vi.mock('../../../hooks/use-directories', () => ({
  findDirectoryByAddress: (directories: typeof testState.directories, address?: string) => directories.find((entry) => entry.address === address),
  useDirectories: () => testState.directories,
}));

vi.mock('../../../stores/use-catalog-style-store', () => ({
  default: <T,>(selector?: (state: { imageSize: 'Large' | 'Small'; showOPComment: boolean }) => T) => {
    const state = { imageSize: testState.imageSize, showOPComment: testState.showOPComment };
    return selector ? selector(state) : state;
  },
}));

vi.mock('../../../hooks/use-author-privileges', () => ({
  default: ({ commentAuthorAddress }: { commentAuthorAddress?: string }) =>
    testState.roleByAddress[commentAuthorAddress || ''] || {
      commentAuthorRole: undefined,
      isCommentAuthorMod: false,
    },
}));

vi.mock('../../../hooks/use-comment-media-info', () => ({
  useCommentMediaInfo: ({ link }: { link?: string } = {}) => (link ? testState.mediaInfoByLink[link] : undefined),
}));

vi.mock('../../../hooks/use-count-links-in-replies', () => ({
  default: () => testState.linkCount,
}));

vi.mock('../../../lib/video-stills', () => ({
  requestVideoStill: (url: string, callback: (still?: { height: number; width: number }) => void) => {
    stillRequests.set(url, callback);
    return () => stillRequests.delete(url);
  },
}));

vi.mock('../../../hooks/use-fetch-gif-first-frame', () => ({
  default: (url?: string) => ({
    frameUrl: testState.gifFrameUrl,
    status: url ? testState.gifFrameStatus : 'idle',
  }),
}));

vi.mock('../../../hooks/use-hide', () => ({
  default: ({ cid }: { cid: string }) => ({
    hidden: testState.hiddenCids.has(cid),
  }),
}));

vi.mock('../../post-menu-desktop/post-menu-desktop', () => ({
  default: ({ postMenu }: { postMenu: { cid?: string } }) => createElement('span', { 'data-testid': `post-menu-${postMenu.cid}` }, 'menu'),
}));

let container: HTMLDivElement;
let root: Root;

const flushEffects = async (count = 3) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const renderWithRouter = async (element: React.ReactNode, initialEntry = '/mu/catalog') => {
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: [initialEntry] }, element));
  });
  await flushEffects();
};

describe('CatalogRow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    testState.directories = [{ address: 'music-posting.bso', features: {}, title: '/mu/ - Music' }];
    testState.crosspostSources = {};
    testState.gifFrameStatus = 'idle';
    testState.gifFrameUrl = undefined;
    testState.hiddenCids = new Set<string>();
    testState.imageSize = 'Small';
    testState.linkCount = 0;
    testState.mediaInfoByLink = {};
    testState.lastRepliesComment = undefined;
    testState.replies = [];
    testState.replyListeners.clear();
    testState.roleByAddress = {};
    testState.showOPComment = true;
    testState.showSnow = false;
    usePinnedCatalogThreadsStore.setState({ pinnedThreads: {} });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => root.unmount());
    container.remove();
  });

  it('starts fetching a catalog GIF frame only when its wrapper approaches the viewport and keeps it loaded', async () => {
    const observe = vi.fn();
    const disconnect = vi.fn();
    let intersect: (visible: boolean) => void;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(callback: (entries: { isIntersecting: boolean }[]) => void) {
          intersect = (isIntersecting) => callback([{ isIntersecting }]);
        }
        observe = observe;
        disconnect = disconnect;
      },
    );

    try {
      testState.gifFrameStatus = 'ready';
      testState.gifFrameUrl = 'blob:first-frame';
      const props = { cid: 'gif', commentMediaInfo: { type: 'gif' as const, url: 'https://example.com/file.gif' } };
      await act(async () => root.render(createElement(CatalogPostMedia, props)));
      expect(container.querySelector('img')).toBeNull();
      expect(observe).toHaveBeenCalledWith(container.firstElementChild);
      await act(async () => intersect(false));
      expect(container.querySelector('img')).toBeNull();
      await act(async () => intersect(true));
      const frame = container.querySelector('img');
      expect(frame?.getAttribute('src')).toBe('blob:first-frame');
      expect(disconnect).toHaveBeenCalledOnce();
      await act(async () => root.render(createElement(CatalogPostMedia, { ...props, pinned: true })));
      expect(container.querySelector('img')).toBe(frame);
      expect(observe).toHaveBeenCalledOnce();

      await act(async () => root.render(createElement(CatalogPostMedia, { ...props, key: 'home', isOutOfFeed: true })));
      expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:first-frame');
      expect(observe).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('renders gif frames with matched filter borders and falls back to deleted media on load errors', async () => {
    testState.gifFrameStatus = 'ready';
    testState.gifFrameUrl = 'https://cdn.example/frame.png';

    await act(async () => {
      root.render(
        createElement(CatalogPostMedia, {
          cid: 'post-1',
          commentMediaInfo: { type: 'gif', url: 'https://example.com/source.gif' },
          linkHeight: 200,
          linkWidth: 400,
          matchedFilterColor: 'red',
        }),
      );
    });

    const wrapper = container.firstElementChild as HTMLElement | null;
    const frameImage = container.querySelector<HTMLImageElement>('img[src="https://cdn.example/frame.png"]');

    expect(wrapper?.style.border).toContain('red');
    expect(frameImage).toBeTruthy();
    expect(frameImage?.getAttribute('width')).toBe('150');
    expect(frameImage?.getAttribute('height')).toBe('75');

    await act(async () => {
      frameImage?.dispatchEvent(new Event('error', { bubbles: true }));
    });

    expect(container.querySelector<HTMLImageElement>('img[src="assets/filedeleted-res.gif"]')).toBeTruthy();
  });

  it('offers each loaded catalog image to the MD5 filter for hashing', async () => {
    const hashLoadedImage = vi.fn();
    const originalHashLoadedImage = useImageFiltersStore.getState().hashLoadedImage;
    useImageFiltersStore.setState({ hashLoadedImage });
    try {
      await act(async () => {
        root.render(createElement(CatalogPostMedia, { cid: 'post-1', commentMediaInfo: { type: 'image', url: 'https://files.catbox.moe/a.png' } }));
      });
      await act(async () => {
        container.querySelector('img[src="https://files.catbox.moe/a.png"]')?.dispatchEvent(new Event('load', { bubbles: true }));
      });

      expect(hashLoadedImage).toHaveBeenCalledWith('https://files.catbox.moe/a.png');
      expect(container.querySelector<HTMLImageElement>('img[src="https://files.catbox.moe/a.png"]')?.style.opacity).toBe('1');
    } finally {
      useImageFiltersStore.setState({ hashLoadedImage: originalHashLoadedImage });
    }
  });

  it('renders a still canvas instead of the animated GIF when the first-frame fetch fails', async () => {
    testState.gifFrameStatus = 'failed';

    await act(async () => {
      root.render(
        createElement(CatalogPostMedia, {
          cid: 'post-1',
          commentMediaInfo: { type: 'gif', url: 'https://example.com/source.gif' },
        }),
      );
    });

    expect(container.querySelector('canvas')).toBeTruthy();
    expect(container.querySelector('img[src="https://example.com/source.gif"]')).toBeNull();
  });

  it('marks a pinned thread like 4chan: dashed thumbnail, new replies since it was read, and its board page', async () => {
    testState.mediaInfoByLink['https://example.com/media.png'] = { type: 'image', url: 'https://example.com/media.png' };
    const pinnedPost: TestComment = { cid: 'pinned-post', link: 'https://example.com/media.png', replyCount: 7, communityAddress: 'music-posting.bso', title: 'Pinned' };
    const otherPost: TestComment = { cid: 'other-post', link: 'https://example.com/media.png', replyCount: 7, communityAddress: 'music-posting.bso', title: 'Other' };
    usePinnedCatalogThreadsStore.setState({ pinnedThreads: { 'pinned-post': { communityAddress: 'music-posting.bso', pinnedAt: 1, readReplyCount: 4 } } });

    await renderWithRouter(createElement(CatalogRow, { row: [pinnedPost, otherPost], showPinnedThreads: true }));

    const [pinnedMeta, otherMeta] = Array.from(container.querySelectorAll<HTMLElement>('[title^="(R)eplies"]'));
    expect(pinnedMeta.textContent).toBe('R: 7 (+3) / P: 2menu');
    expect(pinnedMeta.title).toBe('(R)eplies / (L)ink Replies / (P)age');
    expect(otherMeta.textContent).toBe('R: 7menu');
    const [pinnedMedia, otherMedia] = Array.from(container.querySelectorAll<HTMLElement>('img[src="https://example.com/media.png"]')).map((image) => image.parentElement);
    expect(pinnedMedia?.className).toContain('pinned');
    expect(otherMedia?.className).not.toContain('pinned');

    await act(async () => {
      usePinnedCatalogThreadsStore.getState().markThreadRead('pinned-post', 7);
    });
    expect(pinnedMeta.textContent).toBe('R: 7(+0) / P: 2menu');
  });

  it('shows pinned threads plainly in the hidden threads list', async () => {
    testState.mediaInfoByLink['https://example.com/media.png'] = { type: 'image', url: 'https://example.com/media.png' };
    const pinnedPost: TestComment = { cid: 'pinned-post', link: 'https://example.com/media.png', replyCount: 7, communityAddress: 'music-posting.bso', title: 'Pinned' };
    usePinnedCatalogThreadsStore.setState({ pinnedThreads: { 'pinned-post': { communityAddress: 'music-posting.bso', pinnedAt: 1, readReplyCount: 4 } } });

    await renderWithRouter(createElement(CatalogRow, { row: [pinnedPost], showHiddenPosts: true, showPinnedThreads: true }));

    expect(container.querySelector<HTMLElement>('[title^="(R)eplies"]')?.textContent).toBe('R: 7menu');
    expect(container.querySelector<HTMLElement>('img[src="https://example.com/media.png"]')?.parentElement?.className).not.toContain('pinned');

    // Search results render catalog rows too, without marking pins.
    await renderWithRouter(createElement(CatalogRow, { row: [pinnedPost] }));
    expect(container.querySelector<HTMLElement>('[title^="(R)eplies"]')?.textContent).toBe('R: 7menu');
  });

  it('renders the archived icon for archived threads', async () => {
    const post: TestComment = {
      author: { address: 'author-1', displayName: 'Alice' },
      cid: 'post-archived',
      commentModeration: {
        archived: true,
      },
      content: 'Archived thread',
      replyCount: 3,
      communityAddress: 'music-posting.bso',
      title: 'Old thread',
    };

    testState.mediaInfoByLink['https://example.com/media.png'] = { type: 'image', url: 'https://example.com/media.png' };
    await renderWithRouter(createElement(CatalogRow, { row: [post] }));

    expect(container.querySelector('[title="archived"]')).toBeTruthy();
  });

  it('chooses each catalog spoiler from its post board in a mixed-board feed', async () => {
    testState.directories = [
      { address: 'anime.example.bso', title: '/a/ - Anime' },
      { address: 'games.example.bso', title: '/v/ - Video Games' },
    ];
    const link = 'https://example.com/hidden.png';
    testState.mediaInfoByLink[link] = { type: 'image', url: link };
    const row = ['anime.example.bso', 'games.example.bso', 'independent.example'].map((communityAddress, index) => ({
      cid: `spoiler-${index}`,
      communityAddress,
      link,
      spoiler: true,
    }));

    await renderWithRouter(createElement(CatalogRow, { row }), '/all/catalog');

    expect(Array.from(container.querySelectorAll('img'), (image) => image.getAttribute('src'))).toEqual([
      'assets/spoilers/a.png',
      'assets/spoilers/v.png',
      'assets/spoiler.png',
    ]);
    expect(container.querySelector('img[src="https://example.com/hidden.png"]')).toBeNull();
  });

  it('renders audio players and video first-frame fallbacks for media without thumbnails', async () => {
    await act(async () => {
      root.render(
        createElement(CatalogPostMedia, {
          cid: 'audio-post',
          commentMediaInfo: { type: 'audio', url: 'https://example.com/file.mp3' },
        }),
      );
    });

    expect(container.querySelector<HTMLAudioElement>('audio[src="https://example.com/file.mp3"]')).toBeTruthy();

    await act(async () => {
      root.render(
        createElement(CatalogPostMedia, {
          cid: 'video-post',
          commentMediaInfo: { type: 'video', url: 'https://example.com/file.mp4' },
        }),
      );
    });
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(container.querySelector('canvas[aria-label="Video thumbnail"]')).toBeTruthy();
    expect(container.querySelector('video')).toBeNull();
    await act(async () => stillRequests.get('https://example.com/file.mp4')?.());
    expect(container.querySelector('img[src="assets/filedeleted-res.gif"]')).toBeTruthy();
  });

  it('swaps the still of an MP4 that holds only sound for an audio player', async () => {
    const url = 'https://example.com/track.mp4';
    await act(async () => root.render(createElement(CatalogPostMedia, { cid: 'mp4-post', commentMediaInfo: { type: 'video', url } })));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    await act(async () => stillRequests.get(url)?.({ height: 0, width: 0 }));
    const player = container.querySelector<HTMLAudioElement>('audio[aria-label="Audio preview"]')!;
    expect(player.getAttribute('src')).toBe(url);
    expect(player.controls).toBe(true);
    expect(player.muted || player.autoplay || player.loop).toBe(false);
    expect(container.querySelector('canvas')).toBeNull();
    await act(async () =>
      root.render(createElement(CatalogPostMedia, { cid: 'mp4-post', commentMediaInfo: { type: 'audio', url: 'https://example.com/live?name=clip.mp4' } })),
    );
    expect(container.querySelector('video')).toBeNull();
    expect(container.querySelector('audio')?.controls).toBe(true);
  });

  it('does not force square dimensions on images when media metadata is missing', async () => {
    await act(async () => {
      root.render(
        createElement(CatalogPostMedia, {
          cid: 'image-post',
          commentMediaInfo: { type: 'image', url: 'https://example.com/file.png' },
        }),
      );
    });

    const image = container.querySelector<HTMLImageElement>('img[src="https://example.com/file.png"]');

    expect(image).toBeTruthy();
    expect(image?.getAttribute('width')).toBeNull();
    expect(image?.getAttribute('height')).toBeNull();
  });

  it('lazy-loads catalog images while keeping popular thread images eager and small', async () => {
    testState.imageSize = 'Large';
    const renderImage = async (isOutOfFeed: boolean) => {
      await act(async () => {
        root.render(
          createElement(CatalogPostMedia, {
            cid: 'image-post',
            commentMediaInfo: { type: 'image', url: 'https://example.com/file.png' },
            isOutOfFeed,
            linkHeight: 200,
            linkWidth: 400,
          }),
        );
      });
      const image = container.querySelector<HTMLImageElement>('img[src="https://example.com/file.png"]');
      return { image, wrapper: image?.parentElement };
    };

    const catalogMedia = await renderImage(false);
    expect(catalogMedia.image?.getAttribute('loading')).toBe('lazy');
    expect(catalogMedia.wrapper?.style.getPropertyValue('--width')).toBe('250px');
    expect(catalogMedia.image?.getAttribute('width')).toBe('250');

    const popularThreadMedia = await renderImage(true);
    expect(popularThreadMedia.image?.hasAttribute('loading')).toBe(false);
    expect(popularThreadMedia.wrapper?.style.getPropertyValue('--width')).toBe('150px');
    expect(popularThreadMedia.wrapper?.style.getPropertyValue('--height')).toBe('75px');
    expect(popularThreadMedia.wrapper?.style.getPropertyValue('--maxWidth')).toBe('150px');
    expect(popularThreadMedia.image?.getAttribute('width')).toBe('150');
    expect(popularThreadMedia.image?.getAttribute('height')).toBe('75');
  });

  it('renders media posts with board links, counts, and hover previews in all view', async () => {
    testState.directories = [{ address: 'music-posting.bso', features: { requirePostLinkIsMedia: true }, title: '/mu/ - Music' }];
    testState.linkCount = 2;
    testState.mediaInfoByLink['https://example.com/media.png'] = { type: 'image', url: 'https://example.com/media.png' };
    testState.replies = [
      {
        author: { address: 'author-2', displayName: 'Bob' },
        cid: 'reply-1',
        timestamp: 200,
      },
    ];
    testState.roleByAddress = {
      'author-1': { commentAuthorRole: 'Owner', isCommentAuthorMod: true },
      'author-2': { commentAuthorRole: 'Janitor', isCommentAuthorMod: true },
    };

    const post: TestComment = {
      author: { address: 'author-1', displayName: 'Alice' },
      cid: 'post-1',
      content: 'Hello **world**',
      link: 'https://example.com/media.png',
      linkHeight: 120,
      linkWidth: 200,
      locked: true,
      pinned: true,
      replyCount: 5,
      communityAddress: 'music-posting.bso',
      timestamp: 100,
      title: 'Thread title',
    };

    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/all/catalog');
    vi.useFakeTimers();

    const postLink = document.body.querySelector<HTMLAnchorElement>('a[href="/mu/thread/post-1"]');
    expect(postLink).toBeTruthy();
    expect(container.textContent).toContain('R: 5');
    expect(container.textContent).toContain('/ I: 2');
    expect(container.querySelector('[data-testid="post-menu-post-1"]')?.textContent).toBe('menu');

    expect(useReplies).not.toHaveBeenCalled();
    const previewTrigger = document.body.querySelector('a[href="/mu/thread/post-1"] > div');
    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(249);
    });
    expect(useReplies).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('Thread title by Alice ## Board Owner');
    expect(document.body.textContent).toContain('to mu');
    expect(document.body.textContent).toContain('last_reply_by Bob ## Board Janitor');
    expect(document.body.textContent).toContain('ago:100');
    expect(document.body.textContent).toContain('ago:200');
    expect(useReplies).toHaveBeenCalledWith({ comment: post, flat: true });

    await act(async () => {
      testState.replies = [{ author: { address: 'author-3', displayName: 'Carol' }, cid: 'reply-2', timestamp: 300 }];
      testState.roleByAddress['author-3'] = { commentAuthorRole: 'Moderator', isCommentAuthorMod: true };
      testState.replyListeners.forEach((listener) => listener());
    });
    expect(document.body.textContent).toContain('last_reply_by Carol ## Board mod');
    expect(document.body.textContent).toContain('ago:300');
    expect(document.body.textContent).not.toContain('last_reply_by Bob');

    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
    });
    expect(document.body.textContent).not.toContain('last_reply_by');
    expect(testState.replyListeners.size).toBe(0);
  });

  it('waits for a loaded last reply before showing its metadata', async () => {
    testState.mediaInfoByLink['https://example.com/pending.png'] = { type: 'image', url: 'https://example.com/pending.png' };
    const post: TestComment = {
      author: { address: 'author-1', displayName: 'Alice' },
      cid: 'post-pending',
      link: 'https://example.com/pending.png',
      communityAddress: 'music-posting.bso',
      replyCount: 1,
      timestamp: 100,
    };
    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/all/catalog');
    vi.useFakeTimers();
    const postLink = container.querySelector<HTMLAnchorElement>('a[href="/mu/thread/post-pending"]');
    await act(async () => {
      postLink?.focus();
      vi.advanceTimersByTime(250);
    });
    expect(container.textContent).toContain('R: 1');
    expect(document.body.textContent).toContain('posted_by Alice');
    expect(document.body.textContent).not.toContain('last_reply_by');
    expect(document.body.textContent).not.toContain('ago:undefined');

    await act(async () => {
      testState.replies = [{ author: { displayName: 'Bob' }, cid: 'reply-loaded', timestamp: 200 }];
      testState.replyListeners.forEach((listener) => listener());
    });
    expect(document.body.textContent).toContain('last_reply_by Bob');
    expect(document.body.textContent).toContain('ago:200');

    await act(async () => {
      root.render(createElement(MemoryRouter, { initialEntries: ['/all/catalog'] }, createElement(CatalogRow, { row: [{ ...post, replyCount: 0 }] })));
    });
    expect(container.textContent).toContain('R: 0');
    expect(document.body.textContent).toContain('posted_by Alice');
    expect(document.body.textContent).not.toContain('last_reply_by');
  });

  it('opens keyboard previews after the same delay and releases reply subscriptions on blur', async () => {
    testState.mediaInfoByLink['https://example.com/focus.png'] = { type: 'image', url: 'https://example.com/focus.png' };
    testState.roleByAddress = { 'author-1': { commentAuthorRole: 'Owner', isCommentAuthorMod: true } };
    const post: TestComment = {
      author: { address: 'author-1', displayName: 'Alice' },
      cid: 'post-focus',
      link: 'https://example.com/focus.png',
      communityAddress: 'music-posting.bso',
      replyCount: 0,
      timestamp: 100,
    };
    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/subs/catalog');
    vi.useFakeTimers();
    const postLink = container.querySelector<HTMLAnchorElement>('a[href="/mu/thread/post-focus"]');
    await act(async () => {
      postLink?.focus();
      vi.advanceTimersByTime(249);
    });
    expect(useReplies).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(document.activeElement).toBe(postLink);
    expect(document.body.textContent).toContain('posted_by Alice ## Board Owner to mu');
    expect(document.body.textContent).toContain('ago:100');
    expect(document.body.textContent).not.toContain('last_reply_by');
    expect(useReplies).toHaveBeenCalledWith({ comment: post, flat: true });

    await act(async () => {
      postLink?.blur();
    });
    expect(document.body.textContent).not.toContain('posted_by');
    expect(testState.replyListeners.size).toBe(0);
  });

  it('uses developer badges and keeps anonymous as the default name in hover previews', async () => {
    testState.mediaInfoByLink['https://example.com/dev.png'] = { type: 'image', url: 'https://example.com/dev.png' };
    testState.replies = [
      {
        author: { address: 'rinse12.bso', shortAddress: 'rinse12.bso' },
        cid: 'reply-dev',
        timestamp: 200,
      },
    ];
    testState.roleByAddress = {
      'bitsocialist.bso': { commentAuthorRole: 'owner', isCommentAuthorMod: true },
    };

    const post: TestComment = {
      author: { address: 'bitsocialist.bso', shortAddress: 'bitsocialist.bso' },
      cid: 'post-dev',
      content: 'Developer post',
      link: 'https://example.com/dev.png',
      replyCount: 1,
      communityAddress: 'music-posting.bso',
      timestamp: 100,
      title: 'Dev thread',
    };

    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/all/catalog');
    vi.useFakeTimers();

    const previewTrigger = document.body.querySelector('a[href="/mu/thread/post-dev"] > div');
    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(260);
      await Promise.resolve();
    });

    expect(document.body.textContent).toContain('Dev thread by Anonymous ## 5chan Dev');
    expect(document.body.textContent).toContain('last_reply_by Anonymous ## 5chan Dev');
  });

  it('keeps historical posts from inheriting features from a similarly named board', async () => {
    testState.directories = [{ address: 'music-posting.bso', features: { requirePostLinkIsMedia: true }, title: '/mu/ - Music' }];
    testState.linkCount = 3;
    testState.mediaInfoByLink['https://example.com/media.png'] = { type: 'image', url: 'https://example.com/media.png' };

    const post: TestComment = {
      author: { address: 'author-1', displayName: 'Alice' },
      cid: 'post-historical',
      content: 'Historical post',
      link: 'https://example.com/media.png',
      replyCount: 4,
      communityAddress: 'music-posting.eth',
      title: 'Historical title',
    };

    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/mu/catalog');

    expect(container.textContent).toContain('R: 4');
    expect(container.textContent).toContain('/ L: 3');
    expect(container.textContent).not.toContain('/ I: 3');
    expect(document.body.querySelector('a[href="/music-posting.eth/thread/post-historical"]')).toBeTruthy();
    expect(container.querySelector('[title="(R)eplies / (L)ink Replies"]')).toBeTruthy();
  });

  it('normalizes legacy board addresses before fetching hover preview replies', async () => {
    testState.directories = [{ address: 'music-posting.bso', features: {}, title: '/mu/ - Music' }];
    testState.mediaInfoByLink['https://example.com/legacy.png'] = { type: 'image', url: 'https://example.com/legacy.png' };
    testState.replies = [];

    const post: TestComment = {
      author: { address: 'author-1', displayName: 'Alice' },
      cid: 'post-legacy',
      content: 'Legacy address thread',
      link: 'https://example.com/legacy.png',
      replyCount: 1,
      replies: {
        pages: {
          new: {
            comments: [
              {
                author: { address: 'author-2', displayName: 'Bob' },
                cid: 'reply-legacy',
                communityAddress: 'music-posting.bso',
                timestamp: 200,
              },
            ],
          },
        },
      },
      communityAddress: 'music-posting.bso',
      timestamp: 100,
      title: 'Legacy title',
    };

    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/all/catalog');
    vi.useFakeTimers();

    const previewTrigger = document.body.querySelector('a[href="/mu/thread/post-legacy"] > div');
    await act(async () => {
      previewTrigger?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
      vi.advanceTimersByTime(260);
      await Promise.resolve();
    });

    expect(testState.lastRepliesComment?.communityAddress).toBe('music-posting.bso');
    expect(testState.lastRepliesComment?.replies?.pages?.new?.comments?.[0]?.communityAddress).toBe('music-posting.bso');
    expect(document.body.textContent).toContain('Legacy title by Alice');
    expect(document.body.textContent).toContain('last_reply_by Bob');
  });

  it('renders hidden and text-only threads with canonical board thread links', async () => {
    testState.hiddenCids = new Set(['hidden-1']);
    testState.showOPComment = false;

    const hiddenPost: TestComment = {
      author: { address: 'hidden-author', displayName: 'Ghost' },
      cid: 'hidden-1',
      content: 'hidden text',
      link: 'https://example.com/hidden.png',
      communityAddress: 'music-posting.bso',
    };
    const posts: TestComment[] = [
      hiddenPost,
      {
        author: { address: 'text-author', displayName: 'Anon' },
        cid: 'text-1',
        content: 'Plain thread body',
        replyCount: 1,
        communityAddress: 'music-posting.bso',
        title: 'Text title',
      },
    ];

    await renderWithRouter(createElement(CatalogRow, { row: posts }), '/mu/catalog');

    const links = Array.from(document.body.querySelectorAll<HTMLAnchorElement>('a')).map((link) => link.getAttribute('href'));
    expect(links).toContain('/mu/thread/hidden-1');
    expect(links).toContain('/mu/thread/text-1');
    expect(container.textContent).toContain('(hidden)');
    expect(container.textContent).not.toContain('hidden text');
    expect(container.textContent).toContain('Text title: Plain thread body');

    await renderWithRouter(createElement(CatalogRow, { row: [hiddenPost], showHiddenPosts: true }), '/mu/catalog');

    expect(container.textContent).toContain('hidden text');
    expect(container.textContent).not.toContain('(hidden)');
  });

  it('fills the cell of a crosspost that adds nothing with the reposted comment, labeled, and without its board-set thumbnail', async () => {
    testState.mediaInfoByLink = { 'https://example.com/source.png': { type: 'image', url: 'https://example.com/source.png' } };
    const crosspost = {
      cid: 'source-cid',
      comment: { content: 'Source body', link: 'https://example.com/source.png', thumbnailUrl: 'https://board-set.example/thumbnail.png', title: 'Source title' },
    };

    await renderWithRouter(createElement(CatalogRow, { row: [{ cid: 'bare-crosspost', communityAddress: 'music-posting.bso', crosspost }] }), '/mu/catalog');

    expect(container.textContent).toContain('crosspost: Source title: Source body');
    expect(Array.from(container.querySelectorAll('img')).map((image) => image.getAttribute('src'))).toEqual(['https://example.com/source.png']);

    await renderWithRouter(
      createElement(CatalogRow, { row: [{ cid: 'crosspost-with-title', communityAddress: 'music-posting.bso', crosspost, title: 'My take' }] }),
      '/mu/catalog',
    );

    expect(container.textContent).toContain('My take');
    expect(container.textContent).not.toContain('Source title');
    expect(container.querySelector('img')).toBeNull();
  });

  it.each([
    ['removed', { removed: true }],
    ['deleted', { deleted: true }],
    ['purged', { commentModeration: { purged: true } }],
  ])('stops showing a reposted comment its board says was %s', async (_state, update) => {
    testState.mediaInfoByLink = { 'https://example.com/source.png': { type: 'image', url: 'https://example.com/source.png' } };
    testState.crosspostSources = { 'source-cid': { ...update, isCommunityVerified: true } };
    const crosspost = { cid: 'source-cid', comment: { content: 'Source body', link: 'https://example.com/source.png', title: 'Source title' } };

    await renderWithRouter(createElement(CatalogRow, { row: [{ cid: 'bare-crosspost', communityAddress: 'music-posting.bso', crosspost }] }), '/mu/catalog');

    expect(container.textContent).not.toContain('Source title');
    expect(container.textContent).not.toContain('Source body');
    expect(container.querySelector('img')).toBeNull();
  });

  it("keeps the crossposter's spoiler mark over the reposted file and leaves the reposted text's markers as written", async () => {
    testState.mediaInfoByLink = { 'https://example.com/source.png': { type: 'image', url: 'https://example.com/source.png' } };
    const crosspost = { cid: 'source-cid', comment: { content: 'use [fortune] for luck', link: 'https://example.com/source.png' } };

    await renderWithRouter(
      createElement(CatalogRow, { row: [{ cid: 'bare-crosspost', communityAddress: 'music-posting.bso', crosspost, spoiler: true, timestamp: 4102444800 }] }),
      '/mu/catalog',
    );

    expect(container.textContent).toContain('use [fortune] for luck');
    expect(Array.from(container.querySelectorAll('img')).map((image) => image.getAttribute('src'))).not.toContain('https://example.com/source.png');
  });

  it("shows the reposted comment's edited text once its board confirms it", async () => {
    testState.crosspostSources = { 'source-cid': { content: 'Edited body', isCommunityVerified: true } };
    const crosspost = { cid: 'source-cid', comment: { content: 'Source body', title: 'Source title' } };

    await renderWithRouter(createElement(CatalogRow, { row: [{ cid: 'edited-crosspost', communityAddress: 'music-posting.bso', crosspost }] }), '/mu/catalog');

    expect(container.textContent).toContain('Source title: Edited body');
    expect(container.textContent).not.toContain('Source body');
  });

  it('follows a chain of bare crossposts, keeping a spoiler mark from the middle and stopping at one taken down', async () => {
    testState.mediaInfoByLink = { 'https://example.com/origin.png': { type: 'image', url: 'https://example.com/origin.png' } };
    const origin = { content: 'Origin body', link: 'https://example.com/origin.png' };
    const row = (cid: string, spoiler: boolean) => [
      {
        cid,
        communityAddress: 'music-posting.bso',
        crosspost: { cid: 'middle-cid', comment: { spoiler, crosspost: { cid: 'origin-cid', comment: origin } } },
      },
    ];
    const getImageSources = () => Array.from(container.querySelectorAll('img')).map((image) => image.getAttribute('src'));

    await renderWithRouter(createElement(CatalogRow, { row: row('plain-chain', false) }), '/mu/catalog');
    expect(container.textContent).toContain('Origin body');
    expect(getImageSources()).toContain('https://example.com/origin.png');

    await renderWithRouter(createElement(CatalogRow, { row: row('spoiler-chain', true) }), '/mu/catalog');
    expect(container.textContent).toContain('Origin body');
    expect(getImageSources()).not.toContain('https://example.com/origin.png');

    // a mark its board set on a step after the crosspost was made
    testState.crosspostSources = { 'middle-cid': { spoiler: true, isCommunityVerified: true } };
    await renderWithRouter(createElement(CatalogRow, { row: row('later-spoiler-chain', false) }), '/mu/catalog');
    expect(container.textContent).toContain('Origin body');
    expect(getImageSources()).not.toContain('https://example.com/origin.png');

    // a step given text after it was signed bare is shown itself
    testState.crosspostSources = { 'middle-cid': { content: 'Added later', isCommunityVerified: true } };
    await renderWithRouter(createElement(CatalogRow, { row: row('edited-chain', false) }), '/mu/catalog');
    expect(container.textContent).toContain('Added later');
    expect(container.textContent).not.toContain('Origin body');

    testState.crosspostSources = { 'middle-cid': { removed: true, isCommunityVerified: true } };
    await renderWithRouter(createElement(CatalogRow, { row: row('removed-chain', false) }), '/mu/catalog');
    expect(container.textContent).not.toContain('Origin body');
    expect(getImageSources()).not.toContain('https://example.com/origin.png');
  });

  it('preserves literal catalog teaser markers without applying body markdown styles', async () => {
    const post: TestComment = {
      cid: 'literal-markers',
      content: '>we got 5chan before Half Life 3\n*poisons u*',
      replyCount: 2,
      communityAddress: 'music-posting.bso',
    };

    await renderWithRouter(createElement(CatalogRow, { row: [post] }), '/mu/catalog');

    expect(container.textContent).toContain('>we got 5chan before Half Life 3');
    expect(container.textContent).toContain('*poisons u*');
    expect(container.querySelector('.greentext')).toBeNull();
    expect(container.querySelector('.spoilertext')).toBeNull();
  });

  it('drops the BBCode tags of a staff post from its teaser and keeps them for other authors', async () => {
    testState.roleByAddress = { 'mod-address': { commentAuthorRole: 'moderator', isCommentAuthorMod: true } };
    const content = 'Go /p/ro.\n[b][color=red]Only upload your own photos.[/color][/b]\n[u]Want[/u]: [spoiler]crit[/spoiler]';
    const staffPost: TestComment = { author: { address: 'mod-address' }, cid: 'staff-post', content, communityAddress: 'music-posting.bso' };
    const userPost: TestComment = { author: { address: 'user-address' }, cid: 'user-post', content, communityAddress: 'music-posting.bso' };

    await renderWithRouter(createElement(CatalogRow, { row: [staffPost, userPost] }), '/mu/catalog');

    const [staffTeaser, userTeaser] = [...container.querySelectorAll('[class*="teaser"]')].map((teaser) => teaser.textContent);
    expect(staffTeaser).toBe('Go /p/ro.\nOnly upload your own photos.\nWant: crit');
    expect(userTeaser).toBe('Go /p/ro.\n[b][color=red]Only upload your own photos.[/color][/b]\n[u]Want[/u]: crit');
  });

  it('applies the estimated row height to the virtualization wrapper', async () => {
    const post: TestComment = {
      cid: 'estimated-post',
      content: 'Estimated row body',
      communityAddress: 'music-posting.bso',
    };

    await renderWithRouter(createElement(CatalogRow, { estimatedHeight: 246, row: [post] }), '/mu/catalog');

    expect(container.querySelector('[data-pretext-height="246"]')).toBeTruthy();
  });
});
