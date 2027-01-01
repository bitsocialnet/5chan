import { describe, expect, it } from 'vitest';
import { fixSafariWebmPlayback, isWebmUrl } from '../safari-webm-utils';

const createSafariVideo = () => {
  const video = document.createElement('video');
  const track = { enabled: true };
  let time = 0;
  const state = { seeking: false };
  Object.defineProperties(video, {
    audioTracks: { value: [track] },
    currentTime: {
      get: () => time,
      set: (value: number) => {
        time = value;
      },
    },
    duration: { value: 4 },
    seeking: { get: () => state.seeking },
  });
  return { state, track, video };
};

describe('fixSafariWebmPlayback', () => {
  it('keeps the audio track off only while seeking, since Safari never finishes a Vorbis seek with it on', () => {
    const { state, track, video } = createSafariVideo();
    fixSafariWebmPlayback(video);
    state.seeking = true;
    video.dispatchEvent(new Event('seeking'));
    video.dispatchEvent(new Event('timeupdate'));
    expect(track.enabled).toBe(false);
    state.seeking = false;
    video.dispatchEvent(new Event('timeupdate'));
    expect(track.enabled).toBe(true);
  });

  it('restarts a looping video that Safari left at its end', () => {
    const { video } = createSafariVideo();
    fixSafariWebmPlayback(video);
    video.currentTime = 4;
    video.dispatchEvent(new Event('timeupdate'));
    expect(video.currentTime).toBe(4);
    video.loop = true;
    video.dispatchEvent(new Event('timeupdate'));
    expect(video.currentTime).toBe(0);
  });

  it('leaves browsers without audio tracks alone', () => {
    expect(() => fixSafariWebmPlayback({} as HTMLVideoElement)).not.toThrow();
  });
});

describe('isWebmUrl', () => {
  it('matches WebM files with queries and fragments only', () => {
    expect(['https://a.net/x.webm', 'https://a.net/x.WEBM?y=1', 'https://a.net/x.webm#t=3'].every(isWebmUrl)).toBe(true);
    expect(['https://a.net/x.mp4', 'https://a.net/webm', 'https://a.net/x.webm.mp4'].some(isWebmUrl)).toBe(false);
  });
});
