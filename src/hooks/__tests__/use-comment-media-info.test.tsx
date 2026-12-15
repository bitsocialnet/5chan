import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommentMediaInfo } from '../../lib/utils/media-utils';
import { useCommentMediaInfo } from '../use-comment-media-info';
import { FeedCacheContext } from '../use-feed-cache-context';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  fetchWebpageThumbnailIfNeededMock: vi.fn<(mediaInfo: CommentMediaInfo) => Promise<CommentMediaInfo>>(),
  getCommentMediaInfoMock: vi.fn<typeof import('../../lib/utils/media-utils').getCommentMediaInfo>(),
  imageHeight: 360,
  imageWidth: 640,
  mediaInfo: undefined as CommentMediaInfo | undefined,
  params: {} as Record<string, string>,
  pathname: '/all',
  thumbnailMediaInfo: undefined as CommentMediaInfo | undefined,
  vimeoListeners: new Set<() => void>(),
  vimeoSubscribeMock: vi.fn<(vimeoUrl: string | undefined) => void>(),
  vimeoThumbnailUrls: new Map<string, string>(),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useLocation: () => ({ pathname: testState.pathname }),
    useParams: () => testState.params,
  };
});

vi.mock('../../lib/utils/media-utils', () => ({
  fetchWebpageThumbnailIfNeeded: (mediaInfo: CommentMediaInfo) => testState.fetchWebpageThumbnailIfNeededMock(mediaInfo),
  getCommentMediaInfo: testState.getCommentMediaInfoMock,
  getVimeoThumbnailLookupUrl: (mediaInfo?: CommentMediaInfo) =>
    mediaInfo?.type === 'iframe' && !mediaInfo.thumbnail && mediaInfo.url.startsWith('https://vimeo.com/') ? mediaInfo.url : undefined,
  getVimeoThumbnailUrlSnapshot: (vimeoUrl?: string) => (vimeoUrl ? testState.vimeoThumbnailUrls.get(vimeoUrl) : undefined),
  subscribeVimeoThumbnailUrl: (vimeoUrl: string | undefined, listener: () => void) => {
    testState.vimeoSubscribeMock(vimeoUrl);
    testState.vimeoListeners.add(listener);
    return () => testState.vimeoListeners.delete(listener);
  },
}));

let latestValue: CommentMediaInfo | undefined;
let container: HTMLDivElement;
let root: Root;
let originalImage: typeof globalThis.Image;

class MockImage {
  height = testState.imageHeight;
  onerror: ((this: GlobalEventHandlers, ev: Event | string) => any) | null = null;
  onload: ((this: GlobalEventHandlers, ev: Event) => any) | null = null;
  width = testState.imageWidth;

  set src(_value: string) {
    setTimeout(() => {
      this.onload?.call(this as never, new Event('load'));
    }, 0);
  }
}

type MediaProps = { link: string; linkHtmlTagName?: string; linkHeight: number; linkWidth: number; thumbnailUrl: string };

const HookHarness = (props: MediaProps) => {
  latestValue = useCommentMediaInfo(props);
  return null;
};

const flushEffects = async (count = 5) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const renderHook = async (props: MediaProps = { link: 'https://example.com', linkHeight: 360, linkWidth: 640, thumbnailUrl: '' }) => {
  await act(async () => {
    root.render(createElement(HookHarness, props));
  });
  await flushEffects();
};

describe('useCommentMediaInfo', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    latestValue = undefined;
    testState.imageHeight = 360;
    testState.imageWidth = 640;
    testState.mediaInfo = undefined;
    testState.params = {};
    testState.pathname = '/all';
    testState.thumbnailMediaInfo = undefined;
    testState.vimeoListeners = new Set();
    testState.vimeoThumbnailUrls = new Map();
    testState.getCommentMediaInfoMock.mockImplementation(() => testState.mediaInfo);
    testState.fetchWebpageThumbnailIfNeededMock.mockImplementation(async () => testState.thumbnailMediaInfo ?? (testState.mediaInfo as CommentMediaInfo));

    originalImage = globalThis.Image;
    globalThis.Image = MockImage as never;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    globalThis.Image = originalImage;
  });

  it('returns the current media info without fetching thumbnails outside post and pending views', async () => {
    testState.mediaInfo = {
      thumbnail: 'https://cdn.example.com/thumb.jpg',
      type: 'image',
      url: 'https://cdn.example.com/image.jpg',
    };

    await renderHook({
      link: 'https://cdn.example.com/image.jpg',
      linkHeight: 360,
      linkWidth: 640,
      thumbnailUrl: 'https://cdn.example.com/thumb.jpg',
    });

    expect(latestValue).toEqual(testState.mediaInfo);
    expect(testState.fetchWebpageThumbnailIfNeededMock).not.toHaveBeenCalled();
  });

  it('reclassifies the same URL when its media hint arrives without fetching a webpage in the feed', async () => {
    const props = { link: 'https://example.com/clip', linkHeight: 360, linkWidth: 640, thumbnailUrl: '' };
    testState.getCommentMediaInfoMock.mockImplementation((comment) => ({ type: comment?.linkHtmlTagName ?? 'webpage', url: props.link }));
    await renderHook(props);
    expect(latestValue?.type).toBe('webpage');
    await renderHook({ ...props, linkHtmlTagName: 'video' });
    expect(latestValue?.type).toBe('video');
    expect(testState.fetchWebpageThumbnailIfNeededMock).not.toHaveBeenCalled();
  });

  it('fetches webpage thumbnails on thread routes and stores the loaded dimensions', async () => {
    testState.pathname = '/biz/thread/post-1';
    testState.params = {
      boardIdentifier: 'biz',
      commentCid: 'post-1',
    };
    testState.mediaInfo = {
      type: 'webpage',
      url: 'https://example.com',
    };
    testState.thumbnailMediaInfo = {
      ...testState.mediaInfo,
      thumbnail: 'https://cdn.example.com/thumb.jpg',
    };

    await renderHook({
      link: 'https://example.com',
      linkHeight: 360,
      linkWidth: 640,
      thumbnailUrl: '',
    });

    expect(testState.fetchWebpageThumbnailIfNeededMock).toHaveBeenCalledWith(testState.mediaInfo);
    expect(latestValue).toMatchObject({
      thumbnailHeight: 360,
      thumbnailWidth: 640,
      type: 'webpage',
      url: 'https://example.com',
    });
  });

  it('skips webpage thumbnail fetching when the route is pending but a thumbnail already exists', async () => {
    testState.pathname = '/pending/42';
    testState.params = {
      accountCommentIndex: '42',
    };
    testState.mediaInfo = {
      thumbnail: 'https://cdn.example.com/existing-thumb.jpg',
      type: 'webpage',
      url: 'https://example.com/already-thumbnailed',
    };

    await renderHook({
      link: 'https://example.com/already-thumbnailed',
      linkHeight: 360,
      linkWidth: 640,
      thumbnailUrl: 'https://cdn.example.com/existing-thumb.jpg',
    });

    expect(latestValue).toEqual(testState.mediaInfo);
    expect(testState.fetchWebpageThumbnailIfNeededMock).not.toHaveBeenCalled();
  });

  it.each(['/biz/thread/post-1', '/pending/42'])('does not fetch thumbnails for cached feeds when navigating to %s', async (pathname) => {
    testState.mediaInfo = { type: 'webpage', url: 'https://example.com' };
    const props = { link: 'https://example.com', linkHeight: 360, linkWidth: 640, thumbnailUrl: '' };
    const renderCachedFeed = async () => {
      await act(async () => {
        root.render(createElement(FeedCacheContext.Provider, { value: true }, createElement(HookHarness, props)));
      });
      await flushEffects();
    };

    await renderCachedFeed();
    testState.pathname = pathname;
    testState.params = { boardIdentifier: 'biz', commentCid: 'post-1', accountCommentIndex: '42' };
    await renderCachedFeed();
    expect(testState.fetchWebpageThumbnailIfNeededMock).not.toHaveBeenCalled();
    expect(latestValue).toEqual(testState.mediaInfo);

    // The actual thread/pending post outside the cache still resolves its thumbnail.
    await renderHook(props);
    expect(testState.fetchWebpageThumbnailIfNeededMock).toHaveBeenCalledOnce();
  });

  it('adds the resolved oEmbed thumbnail to vimeo embeds without one', async () => {
    const vimeoUrl = 'https://vimeo.com/22439234';
    testState.mediaInfo = { type: 'iframe', url: vimeoUrl };

    await renderHook({ link: vimeoUrl, linkHeight: 0, linkWidth: 0, thumbnailUrl: '' });

    expect(testState.vimeoSubscribeMock).toHaveBeenCalledWith(vimeoUrl);
    expect(latestValue).toEqual(testState.mediaInfo);

    await act(async () => {
      testState.vimeoThumbnailUrls.set(vimeoUrl, 'https://i.vimeocdn.com/video/145027281-abc-d_640');
      testState.vimeoListeners.forEach((listener) => listener());
    });

    expect(latestValue).toEqual({ ...testState.mediaInfo, thumbnail: 'https://i.vimeocdn.com/video/145027281-abc-d_640' });
  });

  it('keeps the community thumbnail on vimeo embeds without an oEmbed lookup', async () => {
    testState.mediaInfo = { thumbnail: 'https://i.vimeocdn.com/video/community-d_1280x720', type: 'iframe', url: 'https://vimeo.com/22439234' };

    await renderHook({ link: 'https://vimeo.com/22439234', linkHeight: 0, linkWidth: 0, thumbnailUrl: 'https://i.vimeocdn.com/video/community-d_1280x720' });

    expect(testState.vimeoSubscribeMock).not.toHaveBeenCalledWith(expect.any(String));
    expect(latestValue).toEqual(testState.mediaInfo);
  });
});
