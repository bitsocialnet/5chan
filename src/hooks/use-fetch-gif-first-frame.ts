import { useLayoutEffect, useRef, useState } from 'react';
import type { GifSource } from '../lib/gif-first-frame';
import { createTrackedImport } from '../lib/tracked-import';

// Share the first import across GIFs that enter the viewport together.
const loadGifFrames = createTrackedImport(() => import('../lib/gif-first-frame'));

type GifFirstFrameStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface GifFirstFrameState {
  frameUrl: string | null;
  status: GifFirstFrameStatus;
}

const IDLE_STATE: GifFirstFrameState = { frameUrl: null, status: 'idle' };
const LOADING_STATE: GifFirstFrameState = { frameUrl: null, status: 'loading' };
const FAILED_STATE: GifFirstFrameState = { frameUrl: null, status: 'failed' };

const useFetchGifFirstFrame = (url: GifSource | undefined) => {
  const retainedFrame = useRef<{ source: GifSource; blob: Blob } | undefined>(undefined);
  const [result, setResult] = useState<{ source: GifSource | undefined; state: GifFirstFrameState }>(() => ({
    source: url,
    state: url ? LOADING_STATE : IDLE_STATE,
  }));

  // Activity preserves refs while disconnecting effects. Recreate the URL from
  // retained bytes before a revealed feed paints, without repeating async loading.
  // The resets below run with the object URL lifecycle: the previous cleanup revoked
  // that URL, so a ready state for an earlier source must not survive to the next paint.
  useLayoutEffect(() => {
    if (!url) {
      retainedFrame.current = undefined;
      // oxlint-disable-next-line react/set-state-in-effect -- drops a ready state whose object URL was just revoked
      setResult((prev) => (prev.source === undefined ? prev : { source: undefined, state: IDLE_STATE }));
      return;
    }

    let isActive = true;
    let objectUrl: string | undefined;
    const retainedBlob = retainedFrame.current?.source === url ? retainedFrame.current.blob : undefined;
    if (!retainedBlob) {
      retainedFrame.current = undefined;
      setResult((prev) => (prev.source === url && prev.state.status === 'loading' ? prev : { source: url, state: LOADING_STATE }));
    }

    const fetchFrame = async () => {
      try {
        let blob = retainedBlob;
        if (!blob) {
          // A hidden or unmounted consumer must not start a fetch when the chunk arrives.
          const loading = loadGifFrames();
          const gifFrames = loading.status === 'fulfilled' ? loading.value : await loading;
          if (!isActive) return;
          const frame = gifFrames.getGifFrame(url);
          if (!frame) {
            setResult({ source: url, state: FAILED_STATE });
            return;
          }
          blob = await frame;
          if (!isActive) return;
        }
        retainedFrame.current = { source: url, blob };
        objectUrl = URL.createObjectURL(blob);
        setResult({ source: url, state: { frameUrl: objectUrl, status: 'ready' } });
      } catch {
        if (isActive) setResult({ source: url, state: FAILED_STATE });
      }
    };

    fetchFrame();

    return () => {
      isActive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);

  return !url ? IDLE_STATE : result.source === url ? result.state : LOADING_STATE;
};

export default useFetchGifFirstFrame;
