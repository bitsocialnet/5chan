import { mp4PreviewSrc } from './utils/mp4';
import { setAudioTracksEnabled } from './utils/safari-webm-utils';
import { captureVideoFrame, onNextVideoFrame, releaseVideo } from './utils/video-frame-utils';

export interface VideoStill {
  /** Missing when the browser reports the video's size but will not decode a frame before playback. */
  frame?: HTMLCanvasElement;
  /** Both are 0 for a file with no video track. */
  height: number;
  width: number;
}

type StillCallback = (still: VideoStill | undefined) => void;

interface StillJob {
  callbacks: Set<StillCallback>;
  stop?: () => void;
  url: string;
}

// Each load holds a decoder and a connection that an opened video needs too.
const MAX_CONCURRENT_LOADS = 2;
const MAX_CACHED_STILLS = 60;
const LOAD_TIMEOUT_MS = 15_000;
const FRAME_TIMEOUT_MS = 4_000;
// After a frame has loaded, how long the browser gets to report it before it is copied anyway.
const FRAME_REPORT_TIMEOUT_MS = 1_000;

const stills = new Map<string, VideoStill>();
const jobs = new Map<string, StillJob>();
const queue: StillJob[] = [];
let activeLoads = 0;

// Phones show thumbnails at 125-150px, desktops at up to 250px.
const getMaxSide = () => (window.innerWidth < 640 ? 150 : 250) * Math.min(window.devicePixelRatio || 1, 2);

const cacheStill = (url: string, still: VideoStill) => {
  stills.delete(url);
  stills.set(url, still);
  if (stills.size > MAX_CACHED_STILLS) stills.delete(stills.keys().next().value!);
};

const startNextLoads = () => {
  while (activeLoads < MAX_CONCURRENT_LOADS && queue.length > 0) startLoad(queue.shift()!);
};

const startLoad = (job: StillJob) => {
  activeLoads += 1;
  const video = document.createElement('video');
  let timeout: ReturnType<typeof setTimeout>;
  let cancelFrame: (() => void) | undefined;

  const stop = () => {
    clearTimeout(timeout);
    cancelFrame?.();
    video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
    releaseVideo(video);
    jobs.delete(job.url);
    activeLoads -= 1;
  };
  const settle = (still?: VideoStill) => {
    stop();
    if (still) cacheStill(job.url, still);
    for (const callback of job.callbacks) callback(still);
    startNextLoads();
  };
  const settleWithFrame = () => settle({ frame: captureVideoFrame(video, getMaxSide()), height: video.videoHeight, width: video.videoWidth });

  job.stop = stop;
  // Slow is not broken: the thumbnail stays empty and asks again when it next comes near the screen.
  timeout = setTimeout(() => {
    stop();
    startNextLoads();
  }, LOAD_TIMEOUT_MS);
  video.onloadedmetadata = () => {
    if (!video.videoWidth || !video.videoHeight) {
      settle({ height: 0, width: 0 });
      return;
    }
    // Safari never finishes the seek to the start time of a WebM with Vorbis sound while its audio is on.
    setAudioTracksEnabled(video, false);
    clearTimeout(timeout);
    timeout = setTimeout(settleWithFrame, FRAME_TIMEOUT_MS);
  };
  // The URL's start time seeks once metadata is in, so the first loaded frame can be the wrong one.
  const isOnFrame = () => !video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA;
  const waitForFrame = () => {
    cancelFrame = onNextVideoFrame(video, () => (isOnFrame() ? settleWithFrame() : waitForFrame()));
  };
  video.onloadeddata = video.onseeked = () => {
    if (!isOnFrame()) return;
    if (!cancelFrame) {
      settleWithFrame();
      return;
    }
    clearTimeout(timeout);
    timeout = setTimeout(settleWithFrame, FRAME_REPORT_TIMEOUT_MS);
  };
  video.onerror = () => settle();
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  waitForFrame();
  video.src = mp4PreviewSrc(job.url);
};

export const getCachedVideoStill = (url: string): VideoStill | undefined => stills.get(url);

/** Loads a video only long enough to copy its first frame. Returns a cancel function. */
export const requestVideoStill = (url: string, callback: StillCallback): (() => void) => {
  const cached = stills.get(url);
  if (cached) {
    cacheStill(url, cached);
    callback(cached);
    return () => {};
  }

  let job = jobs.get(url);
  if (!job) {
    job = { callbacks: new Set(), url };
    jobs.set(url, job);
    queue.push(job);
  }
  const requestedJob = job;
  requestedJob.callbacks.add(callback);
  startNextLoads();

  return () => {
    requestedJob.callbacks.delete(callback);
    if (requestedJob.callbacks.size > 0 || jobs.get(url) !== requestedJob) return;
    if (requestedJob.stop) {
      requestedJob.stop();
      startNextLoads();
    } else {
      queue.splice(queue.indexOf(requestedJob), 1);
      jobs.delete(url);
    }
  };
};
