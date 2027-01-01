interface LiveVideo {
  park: () => void;
  video: HTMLVideoElement;
}

// Least recently played first.
let liveVideos: LiveVideo[] = [];

/** Fullscreen and picture-in-picture players are in use even when the page under them has moved on. */
export const isVideoDetachedFromPage = (video: HTMLVideoElement): boolean => {
  const presentationMode = (video as HTMLVideoElement & { webkitPresentationMode?: string }).webkitPresentationMode;
  return document.pictureInPictureElement === video || document.fullscreenElement === video || (!!presentationMode && presentationMode !== 'inline');
};

/** Marks a video as the latest in use and parks the least recently used ones past the limit. */
export const holdLiveVideo = (video: HTMLVideoElement, park: () => void, limit: number) => {
  liveVideos = [...liveVideos.filter((live) => live.video !== video), { park, video }];
  const evictable = liveVideos.slice(0, -1).filter((live) => !isVideoDetachedFromPage(live.video));
  for (const live of evictable.slice(0, Math.max(0, liveVideos.length - limit))) {
    dropLiveVideo(live.video);
    live.park();
  }
};

export const dropLiveVideo = (video: HTMLVideoElement) => {
  liveVideos = liveVideos.filter((live) => live.video !== video);
};
