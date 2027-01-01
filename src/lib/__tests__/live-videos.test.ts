import { expect, it, vi } from 'vitest';
import { dropLiveVideo, holdLiveVideo } from '../live-videos';

it('parks the least recently used video past the limit, but never one in fullscreen or picture-in-picture', () => {
  const [floating, paused, latest] = ['floating', 'paused', 'latest'].map(() => ({ park: vi.fn(), video: document.createElement('video') }));
  // Safari's own name for both states; iPhones do not set document.fullscreenElement for a video.
  Object.assign(floating.video, { webkitPresentationMode: 'picture-in-picture' });

  for (const { park, video } of [floating, paused, latest]) holdLiveVideo(video, park, 2);

  expect(floating.park).not.toHaveBeenCalled();
  expect(paused.park).toHaveBeenCalledOnce();
  expect(latest.park).not.toHaveBeenCalled();
  for (const { video } of [floating, latest]) dropLiveVideo(video);
});
