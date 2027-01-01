import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { dropLiveVideo, holdLiveVideo, isVideoDetachedFromPage } from '../../lib/live-videos';
import { setMediaSuspendHandler } from '../../lib/utils/media-playback-utils';
import { mp4PreviewSrc } from '../../lib/utils/mp4';
import { fixSafariWebmPlayback, isWebmUrl } from '../../lib/utils/safari-webm-utils';
import { captureVideoFrame, onNextVideoFrame, releaseVideo } from '../../lib/utils/video-frame-utils';
import { getCachedVideoStill } from '../../lib/video-stills';
import useExpandedMediaStore from '../../stores/use-expanded-media-store';
import useIsMobile from '../../hooks/use-is-mobile';
import styles from './comment-media.module.css';
import videoStyles from './video-player.module.css';

// Only one video plays at a time (observeExclusiveVideoPlayback); the rest are paused ones that resume instantly.
const MAX_LIVE_VIDEOS_MOBILE = 2;
const MAX_LIVE_VIDEOS_DESKTOP = 4;
const PARKED_FRAME_MAX_SIDE = 720;
const PARKED_FRAME_REFRESH_MS = 2_000;

interface VideoSize {
  height: number;
  width: number;
}

interface ParkedState extends Partial<VideoSize> {
  frame?: HTMLCanvasElement;
  muted: boolean;
  time: number;
}

// An image with the video's own dimensions gets the video's layout from the same CSS, with no bitmap behind it.
const getSizeImage = ({ height, width }: VideoSize) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`)}`;

interface LiveVideoProps {
  audio: boolean;
  onMetadata: (size: VideoSize) => void;
  onPark: (parked: ParkedState) => void;
  resumeFrom?: ParkedState;
  size?: VideoSize;
  url: string;
}

const LiveVideo = ({ audio, onMetadata, onPark, resumeFrom, size, url }: LiveVideoProps) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const unmute = useExpandedMediaStore((s) => s.unmuteExpandedVideoSound);
  const videoRef = useRef<HTMLVideoElement>(null);
  const limit = isMobile ? MAX_LIVE_VIDEOS_MOBILE : MAX_LIVE_VIDEOS_DESKTOP;
  const handlePark = useEffectEvent(onPark);
  const hold = useEffectEvent((video: HTMLVideoElement, park: () => void) => holdLiveVideo(video, park, limit));
  const isKnownVideo = useEffectEvent(() => !!resumeFrom || !!size);
  const getSource = useEffectEvent(() => {
    if (resumeFrom) return `${url.split('#')[0]}#t=${resumeFrom.time}`;
    // A WebM starts without a seek, which Safari can fail to finish.
    return isWebmUrl(url) ? url : mp4PreviewSrc(url);
  });

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let isParked = false;
    let frame: HTMLCanvasElement | undefined;
    let frameTimer: ReturnType<typeof setTimeout> | undefined;
    let cancelFrame: (() => void) | undefined;
    // Parking happens mid-scroll, when copying a frame could block the page, so a recent one is kept ready.
    const keepNextFrame = () => {
      cancelFrame = onNextVideoFrame(video, () => {
        frame = captureVideoFrame(video, PARKED_FRAME_MAX_SIDE, frame);
        frameTimer = setTimeout(keepNextFrame, PARKED_FRAME_REFRESH_MS);
      });
    };
    const stopKeepingFrames = () => {
      clearTimeout(frameTimer);
      cancelFrame?.();
    };
    const release = () => {
      stopKeepingFrames();
      dropLiveVideo(video);
      releaseVideo(video);
    };
    const park = () => {
      if (isParked || isVideoDetachedFromPage(video)) return;
      isParked = true;
      handlePark({
        frame: cancelFrame ? frame : captureVideoFrame(video, PARKED_FRAME_MAX_SIDE),
        height: video.videoHeight || undefined,
        muted: video.muted,
        time: video.currentTime,
        width: video.videoWidth || undefined,
      });
      release();
    };
    const markInUse = () => hold(video, park);

    if (isWebmUrl(url)) fixSafariWebmPlayback(video);
    const clearSuspendHandler = setMediaSuspendHandler(video, park);
    video.addEventListener('play', markInUse);
    markInUse();
    keepNextFrame();
    // A video that kept playing in picture-in-picture while its feed was hidden still has its source.
    if (!video.hasAttribute('src')) {
      video.src = getSource();
      // iOS Safari only starts a video with sound while it handles the press that opened it, not once metadata is in.
      if (isKnownVideo()) void video.play().catch(() => {});
    }

    return () => {
      video.removeEventListener('play', markInUse);
      clearSuspendHandler();
      // Still in use outside the page. It stays counted, so opening more videos can park it later.
      if (isVideoDetachedFromPage(video)) {
        stopKeepingFrames();
        return;
      }
      // A cached feed disconnects effects while hidden and comes back with the frame it left. Strict Mode
      // also reconnects them, before anything has loaded, and must start the same player again.
      if (video.readyState > HTMLMediaElement.HAVE_NOTHING) park();
      release();
    };
  }, [url]);

  return (
    <video
      ref={videoRef}
      aria-label={audio ? 'Audio preview' : t('video')}
      controls
      width={audio ? 300 : undefined}
      height={audio ? 54 : undefined}
      loop={!audio}
      muted={resumeFrom?.muted ?? !(audio || unmute)}
      playsInline
      poster={!audio && size ? getSizeImage(size) : undefined}
      preload='auto'
      onLoadedMetadata={({ currentTarget }) => {
        const { videoHeight, videoWidth } = currentTarget;
        onMetadata({ height: videoHeight, width: videoWidth });
        // A file with no video track waits for the reader instead of starting muted.
        if (videoWidth && videoHeight && currentTarget.paused) void currentTarget.play().catch(() => {});
      }}
    />
  );
};

interface ExpandedVideoProps {
  audio: boolean;
  onMetadata: (size: VideoSize) => void;
  size?: VideoSize;
  url: string;
}

/**
 * An opened video. Once it leaves the screen, or too many are open, it gives up its player and keeps
 * its last frame in place, so the post doesn't move; pressing it resumes from the same moment.
 */
const ExpandedVideo = ({ audio, onMetadata, size, url }: ExpandedVideoProps) => {
  const [parked, setParked] = useState<ParkedState>();
  const [isLive, setIsLive] = useState(true);
  const still = getCachedVideoStill(url);
  const knownSize = [parked, size, still].find((source): source is VideoSize => !!source?.width && !!source.height);

  if (isLive || !parked) {
    return (
      <LiveVideo
        audio={audio}
        onMetadata={onMetadata}
        onPark={(state) => {
          setParked({ ...state, frame: state.frame ?? parked?.frame ?? still?.frame });
          setIsLive(false);
        }}
        resumeFrom={parked}
        size={knownSize}
        url={url}
      />
    );
  }

  return (
    <button type='button' className={`${styles.mediaToggleButton} ${videoStyles.parkedVideo}`} aria-label='Play video' onClick={() => setIsLive(true)}>
      <img src={getSizeImage(knownSize ?? { height: audio ? 54 : 150, width: 300 })} alt='' />
      <span
        className={videoStyles.parkedFrame}
        ref={(element) => {
          if (parked.frame) element?.replaceChildren(parked.frame);
        }}
      />
      <span className={videoStyles.parkedPlay} aria-hidden='true' />
    </button>
  );
};

export default ExpandedVideo;
