// Only Safari exposes audio tracks by default, and TypeScript doesn't know them.
type VideoWithAudioTracks = HTMLVideoElement & { audioTracks?: Iterable<{ enabled: boolean }> };

export const isWebmUrl = (url: string): boolean => /\.webm(?:$|[?#])/i.test(url);

export const setAudioTracksEnabled = (video: HTMLVideoElement, enabled: boolean) => {
  for (const track of (video as VideoWithAudioTracks).audioTracks ?? []) track.enabled = enabled;
};

const handleSeeking = ({ currentTarget }: Event) => setAudioTracksEnabled(currentTarget as HTMLVideoElement, false);

// Safari can skip "seeked" when a video loops, so "timeupdate" counts too.
const handleProgress = ({ currentTarget }: Event) => {
  const video = currentTarget as HTMLVideoElement;
  if (video.seeking) return;
  setAudioTracksEnabled(video, true);
  if (video.loop && video.currentTime >= video.duration) video.currentTime = 0;
};

/**
 * Works around two Safari bugs with WebM files, both reproduced on iOS 27.0 and 27.2. Safe to call again.
 * - With Vorbis sound, no seek ever finishes, so seeking, looping and resuming freeze the video. Seeks
 *   do finish while the audio track is off.
 * - Safari reports the end of a file only once, so a looping video stops for good at its second end.
 */
export const fixSafariWebmPlayback = (video: HTMLVideoElement) => {
  if (!('audioTracks' in video)) return;
  video.addEventListener('seeking', handleSeeking);
  video.addEventListener('seeked', handleProgress);
  video.addEventListener('timeupdate', handleProgress);
};
