import { useEffect, useEffectEvent, useRef } from 'react';
import { requestVideoStill, type VideoStill as Still } from '../../lib/video-stills';

// Far enough ahead that stills are usually drawn before they scroll into view.
const NEAR_VIEWPORT_MARGIN = '800px 0px';

interface VideoStillProps {
  onError?: () => void;
  onStill?: (still: Still) => void;
  url: string;
}

/** A video's first frame, drawn without keeping a player. Only thumbnails near the viewport load and hold a bitmap. */
const VideoStill = ({ onError, onStill, url }: VideoStillProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const handleError = useEffectEvent(() => onError?.());
  const handleStill = useEffectEvent((still: Still) => onStill?.(still));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancel: (() => void) | undefined;

    const show = () => {
      cancel ??= requestVideoStill(url, (still) => {
        if (!still) {
          handleError();
          return;
        }
        if (still.frame) {
          canvas.width = still.frame.width;
          canvas.height = still.frame.height;
          canvas.getContext('2d')?.drawImage(still.frame, 0, 0);
        }
        handleStill(still);
      });
    };
    const hide = () => {
      cancel?.();
      cancel = undefined;
      canvas.width = canvas.height = 0;
    };

    if (typeof IntersectionObserver === 'undefined') {
      show();
      return hide;
    }
    const observer = new IntersectionObserver((entries) => (entries.at(-1)?.isIntersecting ? show() : hide()), { rootMargin: NEAR_VIEWPORT_MARGIN });
    observer.observe(canvas);
    return () => {
      observer.disconnect();
      hide();
    };
  }, [url]);

  // Zero size until drawn, instead of the default 300x150 canvas box.
  return <canvas ref={canvasRef} width={0} height={0} role='img' aria-label='Video thumbnail' />;
};

export default VideoStill;
