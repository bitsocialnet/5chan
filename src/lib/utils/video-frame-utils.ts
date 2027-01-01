/**
 * Stops the download and frees the decoder. Removing a <video> from the page does neither until the
 * browser collects it, and iOS Safari stops playing every video once too many are still held.
 */
export const releaseVideo = (video: HTMLVideoElement) => {
  video.pause();
  video.removeAttribute('src');
  video.load();
};

/**
 * Runs the callback while the browser is handing the page a new frame. iOS Safari only copies a frame
 * without blocking the page at that moment: at any other time it waits for the process that decodes video,
 * which on a busy phone can take seconds. Paused videos get no frames. Returns undefined when unsupported.
 */
export const onNextVideoFrame = (video: HTMLVideoElement, callback: () => void): (() => void) | undefined => {
  if (!('requestVideoFrameCallback' in video)) return;
  const id = video.requestVideoFrameCallback(callback);
  return () => video.cancelVideoFrameCallback(id);
};

/** Draws the current frame, scaled down because Safari caps total canvas memory. Cross-origin frames still display. */
export const captureVideoFrame = (video: HTMLVideoElement, maxSide: number, canvas = document.createElement('canvas')): HTMLCanvasElement | undefined => {
  const { videoHeight, videoWidth } = video;
  if (!videoWidth || !videoHeight || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  const context = canvas.getContext('2d');
  if (!context) return;
  const scale = Math.min(1, maxSide / Math.max(videoWidth, videoHeight));
  canvas.width = Math.max(1, Math.round(videoWidth * scale));
  canvas.height = Math.max(1, Math.round(videoHeight * scale));
  context.imageSmoothingQuality = 'high';
  context.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
};
