import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CommentMedia from '../comment-media';
import useImageFiltersStore from '../../../stores/use-image-filters-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  canEmbed: false,
  stillRequests: new Map<string, (still?: { height: number; width: number }) => void>(),
  fitExpandedImagesToScreen: false,
  getHasThumbnailResult: true,
  gifFrameStatus: 'idle' as 'failed' | 'idle' | 'loading' | 'ready',
  gifFrameUrl: null as string | null,
  gifFrameRequests: vi.fn(),
  fetchMediaFileSize: vi.fn(),
  hostname: 'example.com',
  isMobile: false,
  unmuteExpandedVideoSound: false,
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: { host?: string }) => (options?.host ? `${key}:${options.host}` : key),
  }),
}));

vi.mock('../../../lib/utils/media-utils', async (importOriginal) => {
  const { formatFileSize, getMobileFileSizeLabel } = await importOriginal<typeof import('../../../lib/utils/media-utils')>();
  return {
    fetchMediaFileSize: (url: string) => testState.fetchMediaFileSize(url),
    formatFileSize,
    getMobileFileSizeLabel,
    getDisplayMediaInfoType: (type: string) => type,
    getHasThumbnail: () => testState.getHasThumbnailResult,
    getMediaDimensions: () => '640x480',
    getYouTubeThumbnailFallbackUrls: (thumbnailUrl?: string) => {
      if (!thumbnailUrl?.includes('img.youtube.com/vi/')) return thumbnailUrl ? [thumbnailUrl] : [];
      const videoId = thumbnailUrl.split('/vi/')[1]?.split('/')[0];
      return [
        `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`,
        `https://img.youtube.com/vi/${videoId}/sddefault.jpg`,
        `https://img.youtube.com/vi/${videoId}/mqdefault.jpg`,
        `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`,
      ];
    },
    isMissingYouTubeThumbnailImage: (thumbnailUrl: string, width: number, height: number) =>
      thumbnailUrl.includes('img.youtube.com/vi/') && width === 120 && height === 90,
  };
});

vi.mock('../../../lib/utils/url-utils', () => ({
  getHostname: () => testState.hostname,
  parseHttpUrl: (value: string) => {
    try {
      const parsedUrl = new URL(value);
      return parsedUrl.protocol === 'http:' || parsedUrl.protocol === 'https:' ? parsedUrl : null;
    } catch {
      return null;
    }
  },
}));

vi.mock('../../../stores/use-expanded-media-store', () => {
  const getState = () => ({
    fitExpandedImagesToScreen: testState.fitExpandedImagesToScreen,
    unmuteExpandedVideoSound: testState.unmuteExpandedVideoSound,
  });
  return {
    default: (selector?: (s: ReturnType<typeof getState>) => unknown) => (selector ? selector(getState()) : getState()),
  };
});

vi.mock('../../../lib/video-stills', () => ({
  getCachedVideoStill: () => undefined,
  requestVideoStill: (url: string, callback: (still?: { height: number; width: number }) => void) => {
    testState.stillRequests.set(url, callback);
    return () => testState.stillRequests.delete(url);
  },
}));

vi.mock('../../../hooks/use-fetch-gif-first-frame', () => ({
  default: (url?: string) => {
    testState.gifFrameRequests(url);
    return {
      frameUrl: testState.gifFrameUrl,
      status: testState.gifFrameStatus,
    };
  },
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../../embed/embed', () => ({
  __esModule: true,
  default: ({ url }: { url: string }) => createElement('div', { 'data-testid': 'embed' }, url),
}));

vi.mock('../../../lib/utils/embed-utils', () => ({
  canEmbed: () => testState.canEmbed,
}));

let container: HTMLDivElement;
let root: Root;
let setShowThumbnailMock: ReturnType<typeof vi.fn>;

const renderMedia = async (props: Record<string, unknown>) => {
  await act(async () => {
    root.render(createElement(CommentMedia, props as any));
  });
  // The video player is a lazy chunk.
  await act(async () => {
    await vi.dynamicImportSettled();
  });
};

const deliverStill = (url: string, size: { height: number; width: number }) => act(async () => testState.stillRequests.get(url)?.(size));

/** jsdom loads no media, so this stands in for the browser reading the file's header. */
const loadMetadata = (video: HTMLVideoElement, size = { height: 180, width: 320 }) => {
  Object.defineProperties(video, {
    readyState: { configurable: true, value: 1 },
    videoHeight: { configurable: true, value: size.height },
    videoWidth: { configurable: true, value: size.width },
  });
  return act(async () => {
    video.dispatchEvent(new Event('loadedmetadata'));
  });
};

/** The frame mounts once Ruffle's scripts are fetched. */
const flushRuffleScripts = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Plays the sandboxed Ruffle frame's side: ready, then loaded (ruffle-player.test.tsx covers the protocol). */
const loadRuffleFrame = async () => {
  await flushRuffleScripts();
  const frameWindow = container.querySelector<HTMLIFrameElement>('iframe[data-testid="ruffle-player"]')?.contentWindow;
  expect(frameWindow).toBeTruthy();
  vi.spyOn(frameWindow!, 'postMessage').mockImplementation(() => undefined);
  for (const type of ['ruffle-frame-ready', 'ruffle-loaded']) {
    await act(async () => {
      window.dispatchEvent(new MessageEvent('message', { data: { type }, source: frameWindow }));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

describe('CommentMedia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.fetchMediaFileSize.mockResolvedValue(null);
    testState.canEmbed = false;
    testState.fitExpandedImagesToScreen = false;
    testState.getHasThumbnailResult = true;
    testState.gifFrameStatus = 'idle';
    testState.gifFrameUrl = null;
    testState.hostname = 'example.com';
    testState.isMobile = false;
    testState.unmuteExpandedVideoSound = false;
    testState.stillRequests.clear();
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    // Ruffle's frame script and runtime come from ruffle/; anything else is the SWF.
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        if (url.endsWith('/ruffle/ruffle.js')) return new Response('a.u=e=>"core.ruffle."+{482:"f00d"}[e]+".js"');
        if (url.includes('/ruffle/')) return new Response('');
        return new Response(new Uint8Array([70, 87, 83]));
      }),
    );
    setShowThumbnailMock = vi.fn();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('toggles image expansion on mobile and renders the media metadata', async () => {
    testState.isMobile = true;

    await renderMedia({
      commentMediaInfo: {
        linkHeight: 300,
        linkWidth: 600,
        type: 'image',
        url: 'https://cdn.example.com/image.jpg',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const image = container.querySelector('img[src="https://cdn.example.com/image.jpg"]');
    expect(image).toBeTruthy();
    expect(container.textContent).toContain('image');

    await act(async () => {
      image?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('https://cdn.example.com/image');
    expect(container.textContent).toContain('640x480');
  });

  it('replaces the mobile media type with the 4chan file size once the image loads', async () => {
    testState.isMobile = true;
    testState.fetchMediaFileSize.mockResolvedValue(19125);

    await renderMedia({
      commentMediaInfo: { linkHeight: 300, linkWidth: 300, type: 'image', url: 'https://files.example.com/v0zbnp.jpeg' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.textContent).toContain('image');
    const image = container.querySelector('img[src="https://files.example.com/v0zbnp.jpeg"]');
    await act(async () => {
      image?.dispatchEvent(new Event('load'));
      await Promise.resolve();
    });

    expect(testState.fetchMediaFileSize).toHaveBeenCalledWith('https://files.example.com/v0zbnp.jpeg');
    expect(container.textContent).toBe('19 KB JPEG');

    await act(async () => {
      image?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.textContent).toContain('(19 KB, 640x480)');
  });

  it('keeps the media type label and asks only once when the host does not expose the file size', async () => {
    testState.isMobile = true;
    testState.fetchMediaFileSize.mockResolvedValue(null);

    await renderMedia({
      commentMediaInfo: { linkHeight: 300, linkWidth: 300, type: 'image', url: 'https://no-cors.example.com/photo.jpg' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const image = container.querySelector('img[src="https://no-cors.example.com/photo.jpg"]');
    await act(async () => {
      image?.dispatchEvent(new Event('load'));
      await Promise.resolve();
    });
    await act(async () => {
      image?.dispatchEvent(new Event('load'));
      await Promise.resolve();
    });

    expect(testState.fetchMediaFileSize).toHaveBeenCalledTimes(1);
    expect(container.textContent).toBe(' image');
  });

  it('asks again on a later load when a file size read fails', async () => {
    testState.isMobile = true;
    testState.fetchMediaFileSize.mockResolvedValueOnce(undefined).mockResolvedValueOnce(19125);

    await renderMedia({
      commentMediaInfo: { linkHeight: 300, linkWidth: 300, type: 'image', url: 'https://slow.example.com/photo.jpg' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const image = container.querySelector('img[src="https://slow.example.com/photo.jpg"]');
    await act(async () => {
      image?.dispatchEvent(new Event('load'));
      await Promise.resolve();
    });
    expect(container.textContent).toBe(' image');
    await act(async () => {
      image?.dispatchEvent(new Event('load'));
      await Promise.resolve();
    });

    expect(testState.fetchMediaFileSize).toHaveBeenCalledTimes(2);
    expect(container.textContent).toBe('19 KB JPG');
  });

  it('asks for a video file size once its thumbnail loads', async () => {
    testState.fetchMediaFileSize.mockResolvedValue(2097152);
    const url = 'https://files.example.com/clip.webm';
    await renderMedia({ commentMediaInfo: { type: 'video', url }, setShowThumbnail: setShowThumbnailMock, showThumbnail: true });

    expect(testState.fetchMediaFileSize).not.toHaveBeenCalled();
    await deliverStill(url, { height: 180, width: 320 });

    expect(testState.fetchMediaFileSize).toHaveBeenCalledWith(url);
  });

  it('asks for an audio file size once its metadata loads and an SWF file size once Ruffle loads it', async () => {
    testState.fetchMediaFileSize.mockResolvedValue(3145728);

    await renderMedia({
      commentMediaInfo: { type: 'audio', url: 'https://files.example.com/track.mp3' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });
    await act(async () => {
      container.querySelector('audio')?.dispatchEvent(new Event('loadedmetadata'));
      await Promise.resolve();
    });
    expect(testState.fetchMediaFileSize).toHaveBeenCalledWith('https://files.example.com/track.mp3');

    await renderMedia({
      commentMediaInfo: { type: 'swf', url: 'https://files.example.com/game.swf' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });
    expect(testState.fetchMediaFileSize).not.toHaveBeenCalledWith('https://files.example.com/game.swf');
    await loadRuffleFrame();
    await vi.waitFor(() => expect(testState.fetchMediaFileSize).toHaveBeenCalledWith('https://files.example.com/game.swf'));
  });

  it('asks for the size of opened spoiler media, which never loads its thumbnail', async () => {
    testState.fetchMediaFileSize.mockResolvedValue(2097152);

    await renderMedia({
      commentMediaInfo: { type: 'video', url: 'https://files.example.com/spoiled.webm' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
      spoiler: true,
    });
    await loadMetadata(container.querySelector('video')!);
    expect(testState.fetchMediaFileSize).toHaveBeenCalledWith('https://files.example.com/spoiled.webm');

    await renderMedia({
      commentMediaInfo: { type: 'gif', url: 'https://files.example.com/spoiled.gif' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
      spoiler: true,
    });
    await act(async () => {
      container.querySelector('img[src="https://files.example.com/spoiled.gif"]')?.dispatchEvent(new Event('load'));
      await Promise.resolve();
    });
    expect(testState.fetchMediaFileSize).toHaveBeenCalledWith('https://files.example.com/spoiled.gif');
  });

  it('keeps the spoiler prefix on the mobile caption once the file size is known', async () => {
    testState.isMobile = true;
    testState.fetchMediaFileSize.mockResolvedValue(2097152);
    const commentMediaInfo = { type: 'video', url: 'https://files.example.com/reposted.webm' };

    await renderMedia({ commentMediaInfo, setShowThumbnail: setShowThumbnailMock, showThumbnail: true });
    await deliverStill(commentMediaInfo.url, { height: 180, width: 320 });
    expect(container.textContent).toContain('2 MB WEBM');

    await renderMedia({ commentMediaInfo, setShowThumbnail: setShowThumbnailMock, showThumbnail: true, spoiler: true });
    expect(container.textContent).toContain('spoiler - 2 MB WEBM');
  });

  it('marks expanded reply images so virtualized feed rows use live height', async () => {
    await renderMedia({
      commentMediaInfo: {
        linkHeight: 300,
        linkWidth: 600,
        type: 'image',
        url: 'https://cdn.example.com/reply-image.jpg',
      },
      parentCid: 'parent-cid',
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.querySelector('[data-expanded-media="true"]')).toBeNull();

    const image = container.querySelector('img[src="https://cdn.example.com/reply-image.jpg"]');
    await act(async () => {
      image?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(container.querySelector('[data-expanded-media="true"]')).toBeTruthy();
  });

  it('offers each loaded image to the MD5 filter for hashing', async () => {
    const hashLoadedImage = vi.fn();
    const originalHashLoadedImage = useImageFiltersStore.getState().hashLoadedImage;
    useImageFiltersStore.setState({ hashLoadedImage });
    try {
      await renderMedia({
        commentMediaInfo: { type: 'image', url: 'https://files.catbox.moe/a.jpg' },
        setShowThumbnail: setShowThumbnailMock,
        showThumbnail: true,
      });
      await act(async () => {
        container.querySelector('img[src="https://files.catbox.moe/a.jpg"]')?.dispatchEvent(new Event('load', { bubbles: true }));
      });

      expect(hashLoadedImage).toHaveBeenCalledWith('https://files.catbox.moe/a.jpg');
    } finally {
      useImageFiltersStore.setState({ hashLoadedImage: originalHashLoadedImage });
    }
  });

  it('shows a media-load warning when an image fails to load', async () => {
    testState.hostname = 'files.catbox.moe';
    const onMediaLoadFailureChange = vi.fn();

    await renderMedia({
      commentMediaInfo: {
        type: 'image',
        url: 'https://files.catbox.moe/missing.jpg',
      },
      onMediaLoadFailureChange,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const image = container.querySelector('img[src="https://files.catbox.moe/missing.jpg"]');
    expect(image).toBeTruthy();

    await act(async () => {
      image?.dispatchEvent(new Event('error', { bubbles: true }));
    });

    expect(container.querySelector('img[src="assets/filedeleted-res.gif"]')).toBeTruthy();
    expect(onMediaLoadFailureChange).toHaveBeenCalledWith('https://files.catbox.moe/missing.jpg');
    const status = container.querySelector('output');
    expect(status?.textContent).toContain('media_failed_to_load_inline:files.catbox.moe');
    expect(status?.textContent).toContain('media_failed_to_load_open_source');
    expect(status?.textContent).not.toContain('media_failed_to_load_hint');
    expect(status?.getAttribute('aria-label')).toBe(
      'media_failed_to_load. media_failed_to_load_source:files.catbox.moe. media_failed_to_load_hint. media_failed_to_load_open_source.',
    );
    expect(status?.getAttribute('title')).toBe(
      'media_failed_to_load. media_failed_to_load_source:files.catbox.moe. media_failed_to_load_hint. media_failed_to_load_open_source.',
    );
    expect(container.querySelector<HTMLAnchorElement>('a[href="https://files.catbox.moe/missing.jpg"]')?.textContent).toBe('media_failed_to_load_open_source');
  });

  it('moves media-load guidance below failed image thumbnails on mobile', async () => {
    testState.hostname = 'files.catbox.moe';
    testState.isMobile = true;
    const onMediaLoadFailureChange = vi.fn();

    await renderMedia({
      commentMediaInfo: {
        type: 'image',
        url: 'https://files.catbox.moe/missing.jpg',
      },
      onMediaLoadFailureChange,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const image = container.querySelector('img[src="https://files.catbox.moe/missing.jpg"]');
    expect(image).toBeTruthy();

    await act(async () => {
      image?.dispatchEvent(new Event('error', { bubbles: true }));
    });

    const status = container.querySelector('output');
    expect(status?.textContent).toBe('');
    expect(status?.getAttribute('aria-label')).toBe(
      'media_failed_to_load. media_failed_to_load_source:files.catbox.moe. media_failed_to_load_hint. media_failed_to_load_open_source.',
    );
    expect(onMediaLoadFailureChange).toHaveBeenCalledWith('https://files.catbox.moe/missing.jpg');
    expect(container.textContent).not.toContain('media_failed_to_load_inline:files.catbox.moe');
    expect(container.textContent).not.toContain('media_failed_to_load_open_source');
    expect(container.textContent).toContain('image');
  });

  it('renders GIF thumbnail states and toggles the media view from the placeholder', async () => {
    testState.isMobile = true;
    testState.gifFrameStatus = 'loading';

    await renderMedia({
      commentMediaInfo: {
        type: 'gif',
        url: 'https://cdn.example.com/animated.gif',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const placeholder = container.querySelector('[aria-label="Loading GIF thumbnail"]');
    expect(placeholder).toBeTruthy();

    await act(async () => {
      placeholder?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(setShowThumbnailMock).toHaveBeenCalledWith(false);

    testState.gifFrameStatus = 'ready';
    testState.gifFrameUrl = 'https://cdn.example.com/frame.png';
    await renderMedia({
      commentMediaInfo: {
        type: 'gif',
        url: 'https://cdn.example.com/animated.gif',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.textContent).toContain('animated gif');
    expect(container.querySelector('img[src="https://cdn.example.com/frame.png"]')).toBeTruthy();
  });

  it('renders a still canvas instead of the animated GIF when the first-frame fetch fails', async () => {
    testState.gifFrameStatus = 'failed';

    await renderMedia({
      commentMediaInfo: { type: 'gif', url: 'https://cdn.example.com/animated.gif' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.querySelector('[aria-label="Open GIF"] canvas')).toBeTruthy();
    expect(container.querySelector('img[src="https://cdn.example.com/animated.gif"]')).toBeNull();
  });

  it.each(['spoiler', 'deleted', 'purged', 'removed'])('does not request a GIF frame behind a %s thumbnail', async (flag) => {
    const url = 'https://cdn.example.com/private.gif';
    await renderMedia({ commentMediaInfo: { type: 'gif', url }, setShowThumbnail: setShowThumbnailMock, showThumbnail: true, [flag]: true });

    expect(testState.gifFrameRequests).not.toHaveBeenCalledWith(url);
    expect(container.querySelector('canvas')).toBeNull();
    expect(container.querySelector('img')?.getAttribute('src')).toBe(flag === 'spoiler' ? 'assets/spoiler.png' : 'assets/filedeleted-res.gif');
  });

  it('opens an inline GIF without fetching or mounting an unused still thumbnail', async () => {
    const url = 'https://cdn.example.com/inline.gif';
    await renderMedia({
      commentMediaInfo: { type: 'gif', url },
      disableToggle: true,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });

    expect(testState.gifFrameRequests).toHaveBeenLastCalledWith(undefined);
    expect(container.querySelectorAll('img')).toHaveLength(1);
    expect(container.querySelector('img')?.getAttribute('src')).toBe(url);
    expect(container.querySelector('[aria-label="Open GIF"]')).toBeNull();
  });

  it.each(['webm', 'mp4'])('keeps no player behind a %s thumbnail and only one for the opened video', async (extension) => {
    const commentMediaInfo = { type: 'video', url: `https://cdn.example.com/clip.${extension}` };
    await renderMedia({ commentMediaInfo, setShowThumbnail: setShowThumbnailMock, showThumbnail: true });
    expect(container.querySelector('canvas[aria-label="Video thumbnail"]')).toBeTruthy();
    expect(container.querySelector('video')).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Open video"]')!.click());
    expect(setShowThumbnailMock).toHaveBeenCalledWith(false);

    await renderMedia({ commentMediaInfo, setShowThumbnail: setShowThumbnailMock, showThumbnail: false });
    const video = container.querySelector('video')!;
    expect(container.querySelectorAll('video, canvas')).toHaveLength(1);
    expect(video.controls && video.playsInline).toBe(true);
    // A start time is a seek, which Safari never finishes in a WebM with Vorbis sound.
    expect(video.getAttribute('src')).toBe(extension === 'webm' ? commentMediaInfo.url : `${commentMediaInfo.url}#t=0.001`);
    await loadMetadata(video);
    expect(video.play).toHaveBeenCalledOnce();

    await renderMedia({ commentMediaInfo, setShowThumbnail: setShowThumbnailMock, showThumbnail: true });
    expect(container.querySelector('video')).toBeNull();
    // iOS keeps the decoder and download of a removed video unless its source is cleared.
    expect(video.hasAttribute('src')).toBe(false);
    expect(video.load).toHaveBeenCalled();
  });

  it('does not load an unused YouTube thumbnail for an expanded inline embed', async () => {
    await renderMedia({
      commentMediaInfo: { type: 'iframe', url: 'https://youtu.be/inline', patternThumbnailUrl: 'https://img.youtube.com/vi/inline/maxresdefault.jpg' },
      disableToggle: true,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });

    expect(container.querySelector('[data-testid="embed"]')).toBeTruthy();
    expect(container.querySelector('img')).toBeNull();
  });

  it('keeps the surrounding post visible and offers refresh if the video player chunk fails to download', async () => {
    vi.resetModules();
    vi.doMock('../video-player', () => {
      throw new TypeError('Failed to fetch dynamically imported module: https://5chan.app/assets/video-player.js');
    });
    try {
      const { default: ColdMedia } = await import('../comment-media');
      await act(async () => {
        root.render(
          <div>
            Post body
            <ColdMedia commentMediaInfo={{ type: 'audio', url: 'https://cdn.example.com/movie.mp4' }} setShowThumbnail={() => {}} showThumbnail />
          </div>,
        );
      });
      expect(container.textContent).toContain('Post body');
      expect(container.querySelector('[role="alert"] button')?.textContent).toBe('thread_update_connection_error [refresh]');
      expect(container.querySelector('audio, video')).toBeNull();
    } finally {
      vi.doUnmock('../video-player');
      vi.resetModules();
    }
  });

  it('shows an MP4 that holds only sound as a player that never starts by itself', async () => {
    const song = { url: 'https://cdn.example.com/song.mp4', type: 'video' };
    await renderMedia({ commentMediaInfo: song, setShowThumbnail: setShowThumbnailMock, showThumbnail: true });
    await deliverStill(song.url, { height: 0, width: 0 });
    const preview = container.querySelector<HTMLAudioElement>('audio[aria-label="Audio preview"]')!;
    expect(preview.controls).toBe(true);
    expect(preview.autoplay || preview.muted).toBe(false);
    expect(container.querySelector('[aria-label="Open video"]')).toBeNull();

    await renderMedia({ commentMediaInfo: song, setShowThumbnail: setShowThumbnailMock, showThumbnail: true, spoiler: true });
    expect(container.querySelector('audio, video, canvas')).toBeNull();
  });

  it('comes back from a hidden cached feed without loading the video again, and resumes where it was', async () => {
    testState.unmuteExpandedVideoSound = true;
    const commentMediaInfo = { type: 'video', url: 'https://cdn.example.com/inline.mp4' };
    const render = async (mode: 'visible' | 'hidden') => {
      await act(async () => {
        root.render(
          <React.Activity mode={mode}>
            <CommentMedia commentMediaInfo={commentMediaInfo} setShowThumbnail={() => {}} showThumbnail={false} disableToggle />
          </React.Activity>,
        );
        await vi.dynamicImportSettled();
      });
    };
    await render('visible');
    const video = container.querySelector('video')!;
    await loadMetadata(video);
    expect(video.muted).toBe(false);
    video.currentTime = 7;
    video.muted = true;
    await render('hidden');
    expect(video.hasAttribute('src')).toBe(false);
    await render('visible');
    expect(container.querySelector('video')).toBeNull();

    vi.mocked(video.play).mockClear();
    await act(async () => container.querySelector<HTMLButtonElement>('button[aria-label="Play video"]')!.click());
    const resumed = container.querySelector('video')!;
    expect(resumed.src).toBe(`${commentMediaInfo.url}#t=7`);
    expect(resumed.muted).toBe(true);
    // Before any metadata: iOS Safari refuses sound once the press is over.
    expect(resumed.play).toHaveBeenCalledOnce();
  });

  it('leaves a picture-in-picture video alone while its feed is hidden and when the feed comes back', async () => {
    const commentMediaInfo = { type: 'video', url: 'https://cdn.example.com/pip.mp4' };
    const render = async (mode: 'visible' | 'hidden') => {
      await act(async () => {
        root.render(
          <React.Activity mode={mode}>
            <CommentMedia commentMediaInfo={commentMediaInfo} setShowThumbnail={() => {}} showThumbnail={false} disableToggle />
          </React.Activity>,
        );
        await vi.dynamicImportSettled();
      });
    };
    await render('visible');
    const video = container.querySelector('video')!;
    await loadMetadata(video);
    let presentationMode = 'picture-in-picture';
    Object.defineProperty(video, 'webkitPresentationMode', { get: () => presentationMode });
    const source = video.src;
    vi.mocked(video.play).mockClear();
    vi.mocked(video.load).mockClear();
    await render('hidden');
    await render('visible');
    expect(container.querySelector('video')).toBe(video);
    expect(video.src).toBe(source);
    expect(video.load).not.toHaveBeenCalled();
    expect(video.play).not.toHaveBeenCalled();

    presentationMode = 'inline';
    await render('hidden');
    expect(video.hasAttribute('src')).toBe(false);
  });

  it('parks the least recently used videos once too many are open', async () => {
    testState.isMobile = true;
    const urls = ['a', 'b', 'c'].map((name) => `https://cdn.example.com/${name}.webm`);
    const render = async (count: number) => {
      await act(async () => {
        root.render(
          urls
            .slice(0, count)
            .map((url) => <CommentMedia key={url} commentMediaInfo={{ type: 'video', url }} setShowThumbnail={() => {}} showThumbnail={false} disableToggle />),
        );
        await vi.dynamicImportSettled();
      });
    };
    await render(2);
    const [first, second] = container.querySelectorAll('video');
    await act(async () => void first.dispatchEvent(new Event('play')));
    await render(3);

    expect(first.isConnected && first.hasAttribute('src')).toBe(true);
    expect(second.isConnected || second.hasAttribute('src')).toBe(false);
    expect(container.querySelectorAll('video')).toHaveLength(2);
    expect(container.querySelectorAll('button[aria-label="Play video"]')).toHaveLength(1);
  });

  it('starts a reopened spoiler even though Strict Mode reconnects its player', async () => {
    const commentMediaInfo = { type: 'video', url: 'https://cdn.example.com/hidden.mp4' };
    const render = async (showThumbnail: boolean) => {
      await act(async () => {
        root.render(
          <React.StrictMode>
            <CommentMedia commentMediaInfo={commentMediaInfo} setShowThumbnail={() => {}} showThumbnail={showThumbnail} spoiler />
          </React.StrictMode>,
        );
        await vi.dynamicImportSettled();
      });
    };
    for (let opens = 0; opens < 2; opens++) {
      vi.mocked(HTMLMediaElement.prototype.play).mockClear();
      await render(false);
      const video = container.querySelector('video')!;
      expect(video.src).toContain(commentMediaInfo.url);
      await loadMetadata(video);
      expect(video.play).toHaveBeenCalled();
      await render(true);
      expect(container.querySelector('video')).toBeNull();
    }
  });

  it('waits behind a supplied MP4 thumbnail and never loads a second player for the audio track', async () => {
    const commentMediaInfo = { type: 'video', url: 'https://cdn.example.com/poster.mp4', thumbnail: 'https://cdn.example.com/art.jpg' };
    const props = { commentMediaInfo, setShowThumbnail: setShowThumbnailMock };
    await renderMedia({ ...props, showThumbnail: true });
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    expect(container.querySelector('img')?.src).toBe(commentMediaInfo.thumbnail);
    expect(container.querySelector('audio, video')).toBeNull();
    await renderMedia({ ...props, showThumbnail: false });
    const player = container.querySelector('video')!;
    await loadMetadata(player, { height: 0, width: 0 });
    expect(container.querySelectorAll('video, audio')).toHaveLength(1);
    expect(container.querySelector('[aria-label="Audio preview"]')).toBe(player);
    expect(player.controls).toBe(true);
    expect(player.autoplay || player.loop).toBe(false);
    expect(player.play).not.toHaveBeenCalled();
  });

  it('keeps floating GIF thumbnails and audio preview players available', async () => {
    await renderMedia({
      commentMediaInfo: { type: 'gif', url: 'https://cdn.example.com/hover.gif' },
      disableToggle: true,
      isFloatingEmbed: true,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });
    expect(testState.gifFrameRequests).toHaveBeenLastCalledWith('https://cdn.example.com/hover.gif');
    expect(container.querySelector('[aria-label="Open GIF"]')).toBeTruthy();

    await renderMedia({
      commentMediaInfo: { type: 'audio', url: 'https://cdn.example.com/audio.mp3' },
      disableToggle: true,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });
    expect(container.querySelector('audio[aria-label="Audio preview"]')).toBeTruthy();
  });

  it('renders fallback embedded webpage links when there is no thumbnail', async () => {
    testState.canEmbed = true;
    testState.getHasThumbnailResult = false;
    testState.isMobile = true;

    await renderMedia({
      commentMediaInfo: {
        type: 'webpage',
        url: 'https://example.com/article',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.textContent).toContain('example.com');

    const fallbackButton = Array.from(container.querySelectorAll('button')).find((node) => node.textContent === 'example.com');
    await act(async () => {
      fallbackButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(setShowThumbnailMock).toHaveBeenCalledWith(false);
  });

  it('renders a youtube thumbnail before the embed is opened', async () => {
    await renderMedia({
      commentMediaInfo: {
        patternThumbnailUrl: 'https://img.youtube.com/vi/abc123/maxresdefault.jpg',
        type: 'iframe',
        url: 'https://www.youtube.com/watch?v=abc123',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.querySelector('img[src="https://img.youtube.com/vi/abc123/maxresdefault.jpg"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="embed"]')).toBeNull();
  });

  it('falls back when youtube serves the missing-thumbnail placeholder as a loaded image', async () => {
    await renderMedia({
      commentMediaInfo: {
        patternThumbnailUrl: 'https://img.youtube.com/vi/missing-max/maxresdefault.jpg',
        type: 'iframe',
        url: 'https://www.youtube.com/watch?v=missing-max',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const image = container.querySelector<HTMLImageElement>('img[src="https://img.youtube.com/vi/missing-max/maxresdefault.jpg"]');
    expect(image).toBeTruthy();
    if (!image) throw new Error('Expected youtube thumbnail image to render');

    Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 120 });
    Object.defineProperty(image, 'naturalHeight', { configurable: true, value: 90 });
    await act(async () => {
      image.dispatchEvent(new Event('load', { bubbles: true }));
    });

    expect(container.querySelector('img[src="https://img.youtube.com/vi/missing-max/sddefault.jpg"]')).toBeTruthy();
  });

  it('renders the expanded embed view with a close button on mobile', async () => {
    testState.isMobile = true;

    await renderMedia({
      commentMediaInfo: {
        patternThumbnailUrl: 'https://cdn.example.com/thumb.jpg',
        type: 'iframe',
        url: 'https://youtu.be/test',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });

    expect(container.querySelector('[data-testid="embed"]')?.textContent).toContain('https://youtu.be/test');

    const closeButton = Array.from(container.querySelectorAll('button')).find((node) => node.textContent === 'close');
    expect(closeButton).toBeTruthy();

    await act(async () => {
      closeButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(setShowThumbnailMock).toHaveBeenCalledWith(true);
  });

  it('renders deleted and spoiler thumbnails instead of the original media', async () => {
    await renderMedia({
      commentMediaInfo: {
        type: 'video',
        url: 'https://cdn.example.com/video.mp4',
      },
      deleted: true,
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    expect(container.querySelector('img[alt="File deleted"]')).toBeTruthy();

    await renderMedia({
      commentMediaInfo: {
        type: 'video',
        url: 'https://cdn.example.com/video.mp4',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
      spoiler: true,
    });

    const spoiler = container.querySelector('img[src="assets/spoiler.png"]');
    expect(spoiler).toBeTruthy();

    await act(async () => {
      spoiler?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(setShowThumbnailMock).toHaveBeenCalledWith(false);
  });

  it('unmutes expanded videos when the preference is enabled', async () => {
    testState.unmuteExpandedVideoSound = true;

    await renderMedia({
      commentMediaInfo: {
        type: 'video',
        url: 'https://cdn.example.com/video.webm',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });

    const video = container.querySelector('video');
    expect(video).toBeTruthy();
    expect(video?.muted).toBe(false);
  });

  it('updates a board spoiler when only its thumbnail prop changes and still reveals the image', async () => {
    const props = {
      commentMediaInfo: { type: 'image', url: 'https://cdn.example.com/hidden.png' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
      spoiler: true,
    };
    await renderMedia({ ...props, spoilerThumbnail: 'assets/spoilers/a.png' });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('assets/spoilers/a.png');
    expect(container.querySelector('img[src="https://cdn.example.com/hidden.png"]')).toBeNull();

    await renderMedia({ ...props, spoilerThumbnail: 'assets/spoilers/v.png' });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('assets/spoilers/v.png');
    await act(async () => {
      container.querySelector('button[aria-label="Open spoiler media"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(container.querySelector('img[src="https://cdn.example.com/hidden.png"]')).toBeTruthy();
    expect(container.querySelector('img[src="assets/spoilers/v.png"]')).toBeNull();
  });

  it('uses the selected board spoiler for non-image media and preserves click-to-reveal', async () => {
    await renderMedia({
      commentMediaInfo: { type: 'video', url: 'https://cdn.example.com/hidden.webm' },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
      spoiler: true,
      spoilerThumbnail: 'assets/spoilers/a.png',
    });
    expect(container.querySelector('img')?.getAttribute('src')).toBe('assets/spoilers/a.png');
    expect(container.querySelector('video')).toBeNull();
    await act(async () => {
      container.querySelector('button[aria-label="Open spoiler media"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(setShowThumbnailMock).toHaveBeenCalledWith(false);
  });

  it('keeps expanded videos muted when the preference is disabled', async () => {
    await renderMedia({
      commentMediaInfo: {
        type: 'video',
        url: 'https://cdn.example.com/video.webm',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });

    const video = container.querySelector('video');
    expect(video).toBeTruthy();
    expect(video?.muted).toBe(true);
  });

  it('renders collapsed SWF media as a compact placeholder and expands through Ruffle', async () => {
    await renderMedia({
      commentMediaInfo: {
        type: 'swf',
        url: 'https://cdn.example.com/movie.swf',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: true,
    });

    const placeholder = Array.from(container.querySelectorAll('button')).find((node) => node.textContent === '[SWF]');
    expect(placeholder).toBeTruthy();
    expect(container.querySelector('object')).toBeNull();
    expect(container.querySelector('embed')).toBeNull();

    await act(async () => {
      placeholder?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(setShowThumbnailMock).toHaveBeenCalledWith(false);

    await renderMedia({
      commentMediaInfo: {
        type: 'swf',
        url: 'https://cdn.example.com/movie.swf',
      },
      setShowThumbnail: setShowThumbnailMock,
      showThumbnail: false,
    });

    await flushRuffleScripts();
    const frame = container.querySelector<HTMLIFrameElement>('iframe[data-testid="ruffle-player"]');
    expect(frame?.getAttribute('sandbox')).toBe('allow-scripts');
    expect(fetch).toHaveBeenCalledWith('https://cdn.example.com/movie.swf', expect.objectContaining({ credentials: 'omit' }));
    expect(container.querySelector('object')).toBeNull();
    expect(container.querySelector('embed')).toBeNull();
  });
});
