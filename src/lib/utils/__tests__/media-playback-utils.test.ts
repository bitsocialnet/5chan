import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  observeExclusiveVideoPlayback,
  observeOffscreenMediaPlayback,
  restoreSuspendedMediaPlayback,
  setMediaSuspendHandler,
  SKIP_MEDIA_SUSPENSION_ATTRIBUTE,
  suspendMediaPlayback,
} from '../media-playback-utils';

class MockIntersectionObserver {
  static instances: MockIntersectionObserver[] = [];

  callback: IntersectionObserverCallback;
  observedElements = new Set<Element>();

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    MockIntersectionObserver.instances.push(this);
  }

  disconnect() {
    this.observedElements.clear();
  }

  observe(element: Element) {
    this.observedElements.add(element);
  }

  takeRecords() {
    return [];
  }

  unobserve(element: Element) {
    this.observedElements.delete(element);
  }

  trigger(target: Element, isIntersecting: boolean, intersectionRatio = isIntersecting ? 1 : 0) {
    this.callback(
      [
        {
          intersectionRatio,
          isIntersecting,
          target,
        } as IntersectionObserverEntry,
      ],
      this as unknown as IntersectionObserver,
    );
  }
}

const nextMicrotask = () => Promise.resolve();

const mockVideoPlayback = (video: HTMLVideoElement, playing = false) => {
  let paused = !playing;
  Object.defineProperty(video, 'paused', {
    configurable: true,
    get: () => paused,
  });

  const pauseMock = vi.spyOn(video, 'pause').mockImplementation(() => {
    paused = true;
  });

  return {
    pauseMock,
    dispatchEnded: () => {
      paused = true;
      video.dispatchEvent(new Event('ended'));
    },
    dispatchPause: () => {
      paused = true;
      video.dispatchEvent(new Event('pause'));
    },
    dispatchPlay: () => {
      paused = false;
      video.dispatchEvent(new Event('play'));
    },
  };
};

const createExpandedMedia = () => {
  const container = document.createElement('span');
  container.dataset.expandedMedia = 'true';

  const video = document.createElement('video');
  video.src = 'https://cdn.example.com/video.webm';
  const iframe = document.createElement('iframe');
  iframe.src = 'https://player.example.com/embed';
  const srcdocIframe = document.createElement('iframe');
  srcdocIframe.srcdoc = '<p>embedded player</p>';

  container.append(video, iframe, srcdocIframe);

  return { container, iframe, srcdocIframe, video };
};

const createClientRect = ({ bottom, height, left, right, top, width }: Pick<DOMRect, 'bottom' | 'height' | 'left' | 'right' | 'top' | 'width'>) =>
  ({
    bottom,
    height,
    left,
    right,
    top,
    width,
    x: left,
    y: top,
    toJSON: () => '',
  }) as DOMRect;

const VISIBLE_RECT = createClientRect({
  bottom: 300,
  height: 300,
  left: 0,
  right: 400,
  top: 0,
  width: 400,
});

const PARTIALLY_VISIBLE_TOP_RECT = createClientRect({
  bottom: 1,
  height: 300,
  left: 0,
  right: 400,
  top: -299,
  width: 400,
});

describe('media-playback-utils', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
    MockIntersectionObserver.instances = [];
    vi.stubGlobal('innerHeight', 600);
    vi.stubGlobal('innerWidth', 800);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('suspends expanded media after it stays offscreen for the delay and restores iframe embeds when it returns', async () => {
    const root = document.createElement('div');
    const { container, iframe, srcdocIframe, video } = createExpandedMedia();
    const pauseMock = vi.spyOn(video, 'pause').mockImplementation(() => {});
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];

    expect(observer.observedElements.has(container)).toBe(true);

    observer.trigger(container, false);
    await vi.advanceTimersByTimeAsync(999);

    expect(pauseMock).not.toHaveBeenCalled();
    expect(iframe.getAttribute('src')).toBe('https://player.example.com/embed');
    expect(srcdocIframe.getAttribute('srcdoc')).toBe('<p>embedded player</p>');

    await vi.advanceTimersByTimeAsync(1);

    expect(pauseMock).toHaveBeenCalledTimes(1);
    expect(iframe.getAttribute('src')).toBe('about:blank');
    expect(srcdocIframe.getAttribute('srcdoc')).toBeNull();

    vi.spyOn(video, 'getBoundingClientRect').mockReturnValue(VISIBLE_RECT);
    observer.trigger(container, true);

    expect(iframe.getAttribute('src')).toBe('https://player.example.com/embed');
    expect(srcdocIframe.getAttribute('srcdoc')).toBe('<p>embedded player</p>');

    cleanup();
    root.remove();
  });

  it('lets a player unload itself when it is suspended', () => {
    const { container, video } = createExpandedMedia();
    const order: string[] = [];
    vi.spyOn(video, 'pause').mockImplementation(() => void order.push('pause'));
    const clear = setMediaSuspendHandler(video, () => order.push('unload'));
    suspendMediaPlayback(container);
    clear();
    suspendMediaPlayback(container);
    expect(order).toEqual(['pause', 'unload', 'pause']);
  });

  it('leaves frames marked to skip suspension alone, and does not observe a container with only such a frame', () => {
    const root = document.createElement('div');
    const container = document.createElement('div');
    container.setAttribute('data-expanded-media', 'true');
    const frame = document.createElement('iframe');
    frame.setAttribute(SKIP_MEDIA_SUSPENSION_ATTRIBUTE, '');
    frame.setAttribute('srcdoc', '<p>swf</p>');
    container.append(frame);
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);

    expect(MockIntersectionObserver.instances[0].observedElements.has(container)).toBe(false);
    expect(suspendMediaPlayback(root)).toMatchObject({ iframeCount: 0, iframeSrcdocClearedCount: 0 });
    expect(frame.getAttribute('srcdoc')).toBe('<p>swf</p>');

    cleanup();
    root.remove();
  });

  it('pauses the previous video when a different video starts playing', () => {
    const root = document.createElement('div');
    const firstVideo = document.createElement('video');
    const secondVideo = document.createElement('video');
    const firstPlayback = mockVideoPlayback(firstVideo);
    const secondPlayback = mockVideoPlayback(secondVideo);
    root.append(firstVideo, secondVideo);

    const cleanup = observeExclusiveVideoPlayback(root);

    firstPlayback.dispatchPlay();
    secondPlayback.dispatchPlay();

    expect(firstPlayback.pauseMock).toHaveBeenCalledTimes(1);
    expect(secondPlayback.pauseMock).not.toHaveBeenCalled();

    cleanup();
  });

  it('does not pause the previous video after it becomes inactive', () => {
    const root = document.createElement('div');
    const firstVideo = document.createElement('video');
    const secondVideo = document.createElement('video');
    const firstPlayback = mockVideoPlayback(firstVideo);
    const secondPlayback = mockVideoPlayback(secondVideo);
    root.append(firstVideo, secondVideo);

    const cleanup = observeExclusiveVideoPlayback(root);

    firstPlayback.dispatchPlay();
    firstPlayback.dispatchPause();
    secondPlayback.dispatchPlay();

    expect(firstPlayback.pauseMock).not.toHaveBeenCalled();

    secondPlayback.dispatchEnded();
    firstPlayback.dispatchPlay();

    expect(secondPlayback.pauseMock).not.toHaveBeenCalled();

    cleanup();
  });

  it('stops enforcing exclusive video playback after cleanup', () => {
    const root = document.createElement('div');
    const firstVideo = document.createElement('video');
    const secondVideo = document.createElement('video');
    const firstPlayback = mockVideoPlayback(firstVideo);
    const secondPlayback = mockVideoPlayback(secondVideo);
    root.append(firstVideo, secondVideo);

    const cleanup = observeExclusiveVideoPlayback(root);

    firstPlayback.dispatchPlay();
    cleanup();
    secondPlayback.dispatchPlay();

    expect(firstPlayback.pauseMock).not.toHaveBeenCalled();
  });

  it('leaves offscreen iframe embeds suspended during visible-only restore until they intersect', async () => {
    const root = document.createElement('div');
    const { container, iframe, srcdocIframe, video } = createExpandedMedia();
    vi.spyOn(video, 'pause').mockImplementation(() => {});
    vi.spyOn(iframe, 'getBoundingClientRect').mockReturnValue({
      bottom: 900,
      height: 300,
      left: 0,
      right: 400,
      top: 600,
      width: 400,
      x: 0,
      y: 600,
      toJSON: () => '',
    });
    vi.spyOn(srcdocIframe, 'getBoundingClientRect').mockReturnValue({
      bottom: 900,
      height: 300,
      left: 0,
      right: 400,
      top: 600,
      width: 400,
      x: 0,
      y: 600,
      toJSON: () => '',
    });
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];

    observer.trigger(container, false);
    await vi.advanceTimersByTimeAsync(1000);

    restoreSuspendedMediaPlayback(container, { visibleOnly: true });

    expect(iframe.getAttribute('src')).toBe('about:blank');
    expect(srcdocIframe.getAttribute('srcdoc')).toBeNull();

    vi.spyOn(video, 'getBoundingClientRect').mockReturnValue(VISIBLE_RECT);
    observer.trigger(container, true);

    expect(iframe.getAttribute('src')).toBe('https://player.example.com/embed');
    expect(srcdocIframe.getAttribute('srcdoc')).toBe('<p>embedded player</p>');

    cleanup();
    root.remove();
  });

  it('restores a suspended embed when its container returns before the embed itself scrolls into view', async () => {
    const root = document.createElement('div');
    const { container, iframe, srcdocIframe, video } = createExpandedMedia();
    vi.spyOn(video, 'pause').mockImplementation(() => {});
    const abovePlayerRect = createClientRect({ bottom: -20, height: 300, left: 0, right: 400, top: -320, width: 400 });
    let mediaRect = abovePlayerRect;
    for (const media of [video, iframe, srcdocIframe]) {
      vi.spyOn(media, 'getBoundingClientRect').mockImplementation(() => mediaRect);
    }
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];

    observer.trigger(container, false);
    await vi.advanceTimersByTimeAsync(1000);
    expect(iframe.getAttribute('src')).toBe('about:blank');

    // Scrolling back up, the rows under the player (file info, Close) enter the viewport first, and
    // the observer reports no further change once the player follows them in.
    observer.trigger(container, true);
    mediaRect = VISIBLE_RECT;
    await vi.advanceTimersByTimeAsync(1000);

    expect(iframe.getAttribute('src')).toBe('https://player.example.com/embed');
    expect(srcdocIframe.getAttribute('srcdoc')).toBe('<p>embedded player</p>');

    cleanup();
    root.remove();
  });

  it('cancels the offscreen suspend when expanded media returns before the delay passes', async () => {
    const root = document.createElement('div');
    const { container, iframe, video } = createExpandedMedia();
    const pauseMock = vi.spyOn(video, 'pause').mockImplementation(() => {});
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];

    observer.trigger(container, false);
    await vi.advanceTimersByTimeAsync(999);
    vi.spyOn(video, 'getBoundingClientRect').mockReturnValue(VISIBLE_RECT);
    observer.trigger(container, true);
    await vi.advanceTimersByTimeAsync(1);

    expect(pauseMock).not.toHaveBeenCalled();
    expect(iframe.getAttribute('src')).toBe('https://player.example.com/embed');

    cleanup();
    root.remove();
  });

  it('keeps expanded media active while the playable element is partially visible', async () => {
    const root = document.createElement('div');
    const { container, iframe, video } = createExpandedMedia();
    const pauseMock = vi.spyOn(video, 'pause').mockImplementation(() => {});
    vi.spyOn(video, 'getBoundingClientRect').mockReturnValue(PARTIALLY_VISIBLE_TOP_RECT);
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];

    observer.trigger(container, false);
    await vi.advanceTimersByTimeAsync(1000);

    expect(pauseMock).not.toHaveBeenCalled();
    expect(iframe.getAttribute('src')).toBe('https://player.example.com/embed');

    cleanup();
    root.remove();
  });

  it('observes expanded media added after the offscreen observer starts', async () => {
    const root = document.createElement('div');
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];
    const { container } = createExpandedMedia();

    root.append(container);
    await nextMicrotask();

    expect(observer.observedElements.has(container)).toBe(true);

    cleanup();
    root.remove();
  });

  it('observes playable media inserted into an expanded container after startup', async () => {
    const root = document.createElement('div');
    const container = document.createElement('span');
    container.dataset.expandedMedia = 'true';
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];
    const video = document.createElement('video');

    expect(observer.observedElements.has(container)).toBe(false);

    container.append(video);
    await nextMicrotask();

    expect(observer.observedElements.has(container)).toBe(true);

    cleanup();
    root.remove();
  });

  it('observes media when an existing playable container becomes expanded', async () => {
    const root = document.createElement('div');
    const { container } = createExpandedMedia();
    container.removeAttribute('data-expanded-media');
    root.append(container);
    document.body.append(root);

    const cleanup = observeOffscreenMediaPlayback(root);
    const observer = MockIntersectionObserver.instances[0];

    expect(observer.observedElements.has(container)).toBe(false);

    container.dataset.expandedMedia = 'true';
    await nextMicrotask();

    expect(observer.observedElements.has(container)).toBe(true);

    cleanup();
    root.remove();
  });
});
