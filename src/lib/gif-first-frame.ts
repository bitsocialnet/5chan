import { localForageLru } from './bitsocial-internals/utils';

const gifFrameDb = localForageLru.createInstance({ name: '5chanGifFrames', size: 500 });
export type GifSource = string | File;
const failedUrls = new Set<GifSource>();
const pendingFrames = new Map<GifSource, Promise<Blob>>();

const fetchImage = (url: string): Promise<ArrayBuffer> => {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('GET', url, true);
    request.responseType = 'arraybuffer';
    request.onloadend = () => {
      if (request.response !== undefined && (request.status === 200 || request.status === 304)) {
        resolve(request.response);
      } else {
        reject(new Error(`XMLHttpRequest, ${request.statusText}`));
      }
    };
    request.send();
  });
};

const readImage = (file: File): Promise<ArrayBuffer> => {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(reader.result as ArrayBuffer);
    };
    reader.readAsArrayBuffer(file);
  });
};

const parseGif = async (buf: ArrayBuffer): Promise<Blob> => {
  const image = new Image();
  const sourceUrl = URL.createObjectURL(new Blob([buf]));

  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Failed to parse GIF'));
      image.src = sourceUrl;
    });
  } finally {
    URL.revokeObjectURL(sourceUrl);
  }

  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d');
  if (ctx === null) throw new Error('Canvas Context null');
  ctx.drawImage(image, 0, 0, image.width, image.height);
  return await new Promise((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (blob === null) {
        reject('Canvas Blob null');
      } else {
        resolve(blob);
      }
    }),
  );
};

export const getGifFrame = (url: GifSource): Promise<Blob> | undefined => {
  if (failedUrls.has(url)) return;
  const pendingFrame = pendingFrames.get(url);
  if (pendingFrame) return pendingFrame;

  let cacheWrite: Promise<unknown> | undefined;
  const frame = (async () => {
    let cachedFrame: Blob | string | null = null;
    // localforage coerces File keys to the same string; File previews use identity only.
    if (typeof url === 'string') {
      try {
        cachedFrame = await gifFrameDb.getItem(url);
      } catch {}
    }
    if (cachedFrame instanceof Blob) return cachedFrame;

    let blob: Blob | undefined;
    // Older entries held object URLs, which only remain valid in their original document.
    if (typeof cachedFrame === 'string') {
      try {
        const response = await fetch(cachedFrame);
        if (response.ok) blob = await response.blob();
      } catch {}
    }
    blob ??= await parseGif(typeof url === 'string' ? await fetchImage(url) : await readImage(url));

    if (typeof url === 'string') {
      cacheWrite = Promise.resolve()
        .then(() => gifFrameDb.setItem(url, blob))
        .catch((error) => {
          // Storage failures must not turn a successfully decoded thumbnail into an animated fallback.
          console.error('Failed to cache GIF frame:', error);
        });
    }
    return blob;
  })()
    .catch((error) => {
      failedUrls.add(url);
      console.error('Failed to load GIF frame:', error);
      throw error;
    })
    .finally(() => {
      // Deliver the frame immediately, sharing its resolved promise until persistence finishes.
      if (cacheWrite) void cacheWrite.then(() => pendingFrames.delete(url));
      else pendingFrames.delete(url);
    });

  pendingFrames.set(url, frame);
  return frame;
};
