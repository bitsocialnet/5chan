import type { CommentMediaInfo } from './media-utils';

export const isMp4Media = (media?: CommentMediaInfo): media is CommentMediaInfo & { type: 'video' | 'audio' } => {
  if (media?.type !== 'audio' && media?.type !== 'video') return false;
  try {
    return decodeURIComponent(new URL(media.url).pathname).toLowerCase().endsWith('.mp4');
  } catch {
    return false;
  }
};

// Preserve explicit media fragments, otherwise show the first frame on Safari.
export const mp4PreviewSrc = (url: string) => (url.includes('#') ? url : `${url}#t=0.001`);
