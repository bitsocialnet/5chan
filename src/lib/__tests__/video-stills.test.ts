import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let videos: HTMLVideoElement[] = [];
let requestVideoStill: (typeof import('../video-stills'))['requestVideoStill'];

const finish = (video: HTMLVideoElement, size = { height: 1280, width: 720 }) => {
  Object.defineProperties(video, { readyState: { value: 2 }, videoHeight: { value: size.height }, videoWidth: { value: size.width } });
  video.dispatchEvent(new Event('loadedmetadata'));
  video.dispatchEvent(new Event('loadeddata'));
};

describe('requestVideoStill', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    vi.resetModules();
    ({ requestVideoStill } = await import('../video-stills'));
    videos = [];
    const createElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string) => {
      const element = createElement(tag);
      if (element instanceof HTMLVideoElement) videos.push(element);
      return element;
    });
    vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: vi.fn() } as never);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('loads two videos at a time, releases each, and never loads a cached one again', () => {
    const stills = ['a', 'b', 'c'].map((name) => {
      const callback = vi.fn();
      requestVideoStill(`https://cdn.example.com/${name}.webm`, callback);
      return callback;
    });
    expect(videos).toHaveLength(2);
    finish(videos[0]);
    expect(stills[0]).toHaveBeenCalledWith(expect.objectContaining({ frame: expect.any(HTMLCanvasElement), height: 1280, width: 720 }));
    expect(videos[0].hasAttribute('src')).toBe(false);
    expect(videos).toHaveLength(3);

    const again = vi.fn();
    requestVideoStill('https://cdn.example.com/a.webm', again);
    expect(again).toHaveBeenCalledOnce();
    expect(videos).toHaveLength(3);
  });

  it('shares one load between callers and stops it only after the last one cancels', () => {
    const url = 'https://cdn.example.com/shared.mp4';
    const cancelFirst = requestVideoStill(url, vi.fn());
    const cancelSecond = requestVideoStill(url, vi.fn());
    expect(videos).toHaveLength(1);
    cancelFirst();
    expect(videos[0].hasAttribute('src')).toBe(true);
    cancelSecond();
    expect(videos[0].hasAttribute('src')).toBe(false);
  });

  it('gives the slots of slow hosts and of queued thumbnails scrolled away to the next request', () => {
    const dead = vi.fn();
    requestVideoStill('https://dead.example.com/1.mp4', dead);
    requestVideoStill('https://dead.example.com/2.mp4', dead);
    const cancelQueued = requestVideoStill('https://cdn.example.com/skipped.mp4', vi.fn());
    requestVideoStill('https://cdn.example.com/next.mp4', vi.fn());
    cancelQueued();
    vi.advanceTimersByTime(15_000);
    // A callback without a still means a broken file, which the catalog shows as deleted.
    expect(dead).not.toHaveBeenCalled();
    expect(videos).toHaveLength(3);
    expect(videos[2].src).toContain('next.mp4');
  });

  it('copies the frame only when the browser reports one, since copying at any other time can block iOS Safari', () => {
    let reportFrame = () => {};
    const prototype = HTMLVideoElement.prototype as Partial<HTMLVideoElement>;
    prototype.requestVideoFrameCallback = (callback) => {
      reportFrame = () => callback(0, {} as VideoFrameCallbackMetadata);
      return 1;
    };
    prototype.cancelVideoFrameCallback = () => {};
    try {
      const callback = vi.fn();
      requestVideoStill('https://cdn.example.com/a.mp4', callback);
      finish(videos[0]);
      expect(callback).not.toHaveBeenCalled();
      reportFrame();
      expect(callback).toHaveBeenCalledWith(expect.objectContaining({ frame: expect.any(HTMLCanvasElement) }));

      const unreported = vi.fn();
      requestVideoStill('https://cdn.example.com/b.mp4', unreported);
      finish(videos[1]);
      vi.advanceTimersByTime(1_000);
      expect(unreported).toHaveBeenCalledWith(expect.objectContaining({ frame: expect.any(HTMLCanvasElement) }));
    } finally {
      delete prototype.requestVideoFrameCallback;
      delete prototype.cancelVideoFrameCallback;
    }
  });

  it('reports the size without a frame when the browser will not decode before playback', () => {
    const callback = vi.fn();
    requestVideoStill('https://cdn.example.com/low-power.mp4', callback);
    Object.defineProperties(videos[0], { videoHeight: { value: 480 }, videoWidth: { value: 640 } });
    videos[0].dispatchEvent(new Event('loadedmetadata'));
    vi.advanceTimersByTime(4_000);
    expect(callback).toHaveBeenCalledWith({ frame: undefined, height: 480, width: 640 });
  });
});
