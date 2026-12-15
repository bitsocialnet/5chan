import { getCommentMedia, type Comment, type CommentMedia } from '@bitsocial/bitsocial-react-hooks';
import { localForageLru } from '../bitsocial-internals/utils';
import { canEmbed, getVimeoVideo, getYouTubeVideoId, youtubeHosts } from './embed-utils';
import { memoize } from './memoize';
import { isPrivateNetworkHostname, parseHttpUrl } from './url-utils';
import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface CommentMediaInfo {
  url: string;
  type: string;
  thumbnail?: string;
  thumbnailWidth?: number;
  thumbnailHeight?: number;
  patternThumbnailUrl?: string;
  linkWidth?: number;
  linkHeight?: number;
  /** The author's description of a gallery file, as in `<img alt>`. */
  alt?: string;
}

type Translate = (key: string) => string;

export const getDisplayMediaInfoType = (type: string, t: Translate) => {
  switch (type) {
    case 'image':
      return t('image');
    case 'gif':
      return t('gif');
    case 'animated gif':
      return t('animated_gif');
    case 'static gif':
      return t('gif');
    case 'iframe':
      return t('iframe');
    case 'video':
      return t('video');
    case 'audio':
      return t('audio');
    case 'swf':
      return 'SWF';
    default:
      return t('webpage');
  }
};

export const getYouTubeEmbedPostMediaFileLink = (commentMediaInfo: CommentMediaInfo | undefined): string | undefined => {
  if (!commentMediaInfo || commentMediaInfo.type !== 'iframe' || !commentMediaInfo.url) {
    return undefined;
  }

  const parsedUrl = parseHttpUrl(commentMediaInfo.url);
  if (!parsedUrl || !getYouTubeVideoId(parsedUrl)) {
    return undefined;
  }

  return commentMediaInfo.patternThumbnailUrl || getPatternThumbnailUrl(parsedUrl);
};

export const getPostMediaTypeLabel = (commentMediaInfo: CommentMediaInfo | undefined, resolvedType: string | undefined, t: Translate): string => {
  if (getYouTubeEmbedPostMediaFileLink(commentMediaInfo)) {
    return t('youtube_video');
  }

  if (!resolvedType) {
    return '';
  }

  return getDisplayMediaInfoType(resolvedType, t);
};

const isYouTubeLikeUrl = (url: URL): boolean => youtubeHosts.has(url.host) || url.host.startsWith('yt.');
const YOUTUBE_THUMBNAIL_FILENAMES = ['maxresdefault.jpg', 'sddefault.jpg', 'mqdefault.jpg', 'hqdefault.jpg'] as const;
const YOUTUBE_MISSING_THUMBNAIL_CONTENT_LENGTH = '1097';
const YOUTUBE_MISSING_THUMBNAIL_HEIGHT = 90;
const YOUTUBE_MISSING_THUMBNAIL_WIDTH = 120;
const YOUTUBE_THUMBNAIL_RESOLUTION_TIMEOUT_MS = 3000;
const youtubeThumbnailResolutionPromises = new Map<string, Promise<string | undefined>>();

const getHeaderValue = (headers: Record<string, string>, headerName: string): string | undefined => {
  const matchingHeader = Object.entries(headers).find(([name]) => name.toLowerCase() === headerName);
  return matchingHeader?.[1];
};

const getYouTubeThumbnailUrlFromVideoId = (videoId: string, filename: (typeof YOUTUBE_THUMBNAIL_FILENAMES)[number]): string => {
  return `https://img.youtube.com/vi/${videoId}/${filename}`;
};

const getYouTubeThumbnailVideoId = (url: URL): string | undefined => {
  const hostname = url.hostname.toLowerCase();
  if (hostname !== 'img.youtube.com' && hostname !== 'i.ytimg.com' && !/^i\d+\.ytimg\.com$/.test(hostname)) {
    return undefined;
  }

  const pathParts = url.pathname.split('/').filter(Boolean);
  if (pathParts.length !== 3 || pathParts[0] !== 'vi') {
    return undefined;
  }

  return pathParts[1];
};

export const getYouTubeThumbnailCandidateUrls = (url: URL): string[] => {
  if (!isYouTubeLikeUrl(url)) {
    return [];
  }

  const videoId = getYouTubeVideoId(url);
  return videoId ? YOUTUBE_THUMBNAIL_FILENAMES.map((filename) => getYouTubeThumbnailUrlFromVideoId(videoId, filename)) : [];
};

export const getYouTubeThumbnailCandidateUrlsFromLink = (link: string): string[] => {
  const parsedUrl = parseHttpUrl(link.trim());
  return parsedUrl ? getYouTubeThumbnailCandidateUrls(parsedUrl) : [];
};

export const getYouTubeThumbnailFallbackUrls = (thumbnailUrl: string | undefined): string[] => {
  if (!thumbnailUrl) {
    return [];
  }

  const parsedUrl = parseHttpUrl(thumbnailUrl);
  const videoId = parsedUrl ? getYouTubeThumbnailVideoId(parsedUrl) : undefined;
  if (!videoId) {
    return [thumbnailUrl];
  }

  const currentFilename = parsedUrl?.pathname.split('/').filter(Boolean)[2];
  const startIndex = YOUTUBE_THUMBNAIL_FILENAMES.findIndex((filename) => filename === currentFilename);
  const filenames = startIndex >= 0 ? YOUTUBE_THUMBNAIL_FILENAMES.slice(startIndex) : YOUTUBE_THUMBNAIL_FILENAMES;

  return filenames.map((filename) => (filename === currentFilename ? thumbnailUrl : getYouTubeThumbnailUrlFromVideoId(videoId, filename)));
};

export const isMissingYouTubeThumbnailImage = (thumbnailUrl: string, width: number, height: number): boolean => {
  const parsedUrl = parseHttpUrl(thumbnailUrl);
  return Boolean(parsedUrl && getYouTubeThumbnailVideoId(parsedUrl) && width === YOUTUBE_MISSING_THUMBNAIL_WIDTH && height === YOUTUBE_MISSING_THUMBNAIL_HEIGHT);
};

export const getYouTubeThumbnailUrl = (url: URL): string | undefined => {
  return getYouTubeThumbnailCandidateUrls(url)[0];
};

export const getYouTubeThumbnailUrlFromLink = (link: string): string | undefined => {
  return getYouTubeThumbnailCandidateUrlsFromLink(link)[0];
};

const isAvailableYouTubeThumbnailUrl = async (thumbnailUrl: string): Promise<boolean> => {
  if (Capacitor.isNativePlatform()) {
    try {
      const response = await CapacitorHttp.request({
        url: thumbnailUrl,
        method: 'HEAD',
        readTimeout: YOUTUBE_THUMBNAIL_RESOLUTION_TIMEOUT_MS,
        connectTimeout: YOUTUBE_THUMBNAIL_RESOLUTION_TIMEOUT_MS,
      });

      return response.status >= 200 && response.status < 300 && getHeaderValue(response.headers, 'content-length') !== YOUTUBE_MISSING_THUMBNAIL_CONTENT_LENGTH;
    } catch {
      return false;
    }
  }

  if (typeof fetch !== 'function') {
    return false;
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), YOUTUBE_THUMBNAIL_RESOLUTION_TIMEOUT_MS);

  try {
    const response = await fetch(thumbnailUrl, {
      method: 'HEAD',
      signal: controller.signal,
    });

    return response.ok && response.headers.get('content-length') !== YOUTUBE_MISSING_THUMBNAIL_CONTENT_LENGTH;
  } catch {
    return false;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

export const getBestAvailableYouTubeThumbnailUrlFromLink = (link: string): Promise<string | undefined> => {
  const candidateUrls = getYouTubeThumbnailCandidateUrlsFromLink(link);
  if (!candidateUrls.length) {
    return Promise.resolve(undefined);
  }

  const cacheKey = candidateUrls.join('\n');
  const cachedPromise = youtubeThumbnailResolutionPromises.get(cacheKey);
  if (cachedPromise) {
    return cachedPromise;
  }

  const resolutionPromise = (async () => {
    for (const candidateUrl of candidateUrls) {
      if (await isAvailableYouTubeThumbnailUrl(candidateUrl)) {
        return candidateUrl;
      }
    }
    return undefined;
  })().then((thumbnailUrl) => {
    if (!thumbnailUrl) {
      youtubeThumbnailResolutionPromises.delete(cacheKey);
    }
    return thumbnailUrl;
  });

  youtubeThumbnailResolutionPromises.set(cacheKey, resolutionPromise);
  return resolutionPromise;
};

export const getHasThumbnail = memoize(
  (commentMediaInfo: CommentMediaInfo | undefined, link: string | undefined): boolean => {
    if (!link || !commentMediaInfo) return false;

    const { type, thumbnail, patternThumbnailUrl } = commentMediaInfo;

    if (type === 'image' || type === 'video' || type === 'audio' || type === 'gif' || type === 'swf') return true;
    if (type === 'webpage' && thumbnail) return true;
    if (type === 'iframe' && (patternThumbnailUrl || thumbnail)) return true;

    return false;
  },
  { max: 1000 },
);

const getPatternThumbnailUrl = (url: URL): string | undefined => {
  const youtubeThumbnailUrl = getYouTubeThumbnailUrl(url);
  if (youtubeThumbnailUrl) return youtubeThumbnailUrl;

  if (url.host.includes('streamable.com')) {
    const videoId = url.pathname.split('/')[1];
    return `https://cdn-cf-east.streamable.com/image/${videoId}.jpg`;
  }
};

// Known media file extensions - only these will be classified as media files
const KNOWN_IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'jpe', 'jfif', 'jif', 'png', 'apng', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'tiff'];
const KNOWN_VIDEO_EXTENSIONS = ['mp4', 'webm', 'mov', 'avi', 'mkv', 'flv', 'wmv', 'm4v'];
const KNOWN_AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'flac', 'aac', 'm4a', 'wma'];
const KNOWN_SWF_EXTENSIONS = ['swf'];
const KNOWN_MEDIA_EXTENSIONS = new Set([...KNOWN_IMAGE_EXTENSIONS, ...KNOWN_VIDEO_EXTENSIONS, ...KNOWN_AUDIO_EXTENSIONS, ...KNOWN_SWF_EXTENSIONS]);
const TWIMG_MEDIA_FORMAT_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif']);

// some sites don't show thumbnails, so the backend-side thumbnail fetching needs to be  disabled, or it might fetch non-thumbnails such as emojis
const THUMBNAIL_BLACKLISTED_DOMAINS = ['twitter.com', 'x.com'];

const isThumbnailDomainBlacklisted = (link: string | undefined): boolean => {
  if (!link) {
    return false;
  }

  try {
    const hostname = new URL(link).hostname.toLowerCase();
    return THUMBNAIL_BLACKLISTED_DOMAINS.some((domain) => hostname === domain || hostname.endsWith(`.${domain}`));
  } catch (error) {
    console.error('Error parsing link while checking thumbnail blacklist:', error);
    return false;
  }
};

const parseAllowedThumbnailFetchUrl = (value: string): URL | undefined => {
  const parsedUrl = parseHttpUrl(value);
  if (!parsedUrl || parsedUrl.protocol !== 'https:' || isPrivateNetworkHostname(parsedUrl.hostname)) {
    return undefined;
  }
  return parsedUrl;
};

const getAllowedThumbnailUrl = (value: string, baseUrl: string): string | undefined => {
  try {
    const parsedUrl = new URL(value, baseUrl);
    return parsedUrl.protocol === 'https:' && !isPrivateNetworkHostname(parsedUrl.hostname) ? parsedUrl.href : undefined;
  } catch {
    return undefined;
  }
};

const getMediaFormat = (url: URL): string => {
  const format = url.searchParams.get('format')?.toLowerCase() ?? '';
  return KNOWN_MEDIA_EXTENSIONS.has(format) ? format : '';
};

const getDirectMediaExtension = (url: URL, format = getMediaFormat(url)): string => {
  if (format) return format;
  const pathParts = url.pathname.toLowerCase().split('.');
  return pathParts.length > 1 ? pathParts[pathParts.length - 1] : '';
};

export const getTwimgMediaFilePublishUrl = (link: string): string | undefined => {
  const url = parseHttpUrl(link.trim());
  if (!url || url.hostname.toLowerCase() !== 'pbs.twimg.com') {
    return undefined;
  }

  const pathParts = url.pathname.split('/').filter(Boolean);
  const [mediaPath, mediaId] = pathParts;
  if (pathParts.length !== 2 || mediaPath !== 'media' || !mediaId || mediaId.includes('.')) {
    return undefined;
  }

  const format = url.searchParams.get('format')?.toLowerCase();
  if (!format || !TWIMG_MEDIA_FORMAT_EXTENSIONS.has(format)) {
    return undefined;
  }

  url.protocol = 'https:';
  return `${url.origin}/media/${mediaId}.${format}`;
};

export const getLinkMediaInfo = memoize(
  (link: string, mediaType?: CommentMedia['mediaType']): CommentMediaInfo | undefined => {
    const url = parseHttpUrl(link);
    if (!url) return;
    let patternThumbnailUrl: string | undefined;
    let type: string = 'webpage';

    if (url.pathname === '/_next/image' && url.search.startsWith('?url=')) {
      return { url: link, type: 'image' };
    }

    // Non-direct imgbb links can return lower res thumbnails on web. On native, the full image can be fetched later.
    if (url.host === 'ibb.co' && !Capacitor.isNativePlatform()) {
      const imageId = url.pathname.split('/')[1];
      return { url: link, type: 'webpage', thumbnail: `https://i.ibb.co/${imageId}/thumbnail.jpg` };
    }

    try {
      // A format query describes the served file (e.g. a .gif served as mp4).
      const format = getMediaFormat(url);
      const extension = getDirectMediaExtension(url, format);
      if (KNOWN_SWF_EXTENSIONS.includes(extension)) {
        type = 'swf';
      } else if (!format && mediaType && (mediaType !== 'webpage' || extension === 'svg')) {
        // Fall back to 5chan's extra extensions for unknown types, but keep SVG as a page.
        type = mediaType;
      } else if (KNOWN_IMAGE_EXTENSIONS.includes(extension)) {
        type = extension === 'gif' ? 'gif' : 'image';
      } else if (KNOWN_VIDEO_EXTENSIONS.includes(extension)) {
        type = 'video';
      } else if (KNOWN_AUDIO_EXTENSIONS.includes(extension)) {
        type = 'audio';
      }

      if (canEmbed(url) || url.host.startsWith('yt.')) {
        type = 'iframe';
        patternThumbnailUrl = getPatternThumbnailUrl(url);
      }
    } catch (e) {
      console.error(e);
    }

    return { url: link, type, patternThumbnailUrl };
  },
  { max: 1000 },
);

const fetchWebpageThumbnail = async (url: string): Promise<string | undefined> => {
  try {
    const parsedUrl = parseAllowedThumbnailFetchUrl(url);
    if (!parsedUrl) return undefined;

    let html: string;
    const MAX_HTML_SIZE = 1024 * 1024;
    const TIMEOUT = 5000;

    if (Capacitor.isNativePlatform()) {
      // in the native app, the Capacitor HTTP plugin is used to fetch the thumbnail
      const response = await CapacitorHttp.get({
        url: parsedUrl.href,
        readTimeout: TIMEOUT,
        connectTimeout: TIMEOUT,
        responseType: 'text',
        disableRedirects: true,
        headers: { Accept: 'text/html', Range: `bytes=0-${MAX_HTML_SIZE - 1}` },
      });
      html = response.data.slice(0, MAX_HTML_SIZE);
    } else {
      // some sites have CORS access, so the thumbnail can be fetched client-side when community thumbnail fetching is disabled
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), TIMEOUT);

      const response = await fetch(parsedUrl.href, {
        signal: controller.signal,
        redirect: 'manual',
        headers: { Accept: 'text/html' },
      });

      clearTimeout(timeoutId);

      if (!response.ok) throw new Error('Network response was not ok');

      const reader = response.body?.getReader();
      if (!reader) return undefined;
      let result = '';
      while (true) {
        const { done, value } = await reader.read();
        if (done || result.length >= MAX_HTML_SIZE) break;
        result += new TextDecoder().decode(value);
      }
      html = result.slice(0, MAX_HTML_SIZE);
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(html, 'text/html');

    // Try to find Open Graph image
    const ogImage = doc.querySelector('meta[property="og:image"]');
    const ogImageContent = ogImage?.getAttribute('content');
    if (ogImageContent) {
      const ogImageUrl = getAllowedThumbnailUrl(ogImageContent, parsedUrl.href);
      if (ogImageUrl) return ogImageUrl;
    }

    // If no Open Graph image, try to find the first image
    const firstImage = doc.querySelector('img');
    const firstImageSrc = firstImage?.getAttribute('src');
    if (firstImageSrc) {
      return getAllowedThumbnailUrl(firstImageSrc, parsedUrl.href);
    }

    return undefined;
  } catch (error) {
    console.error('Error fetching webpage thumbnail:', error);
    return undefined;
  }
};

export const getCommentMediaInfo = (comment?: Comment): CommentMediaInfo | undefined => {
  if (typeof comment?.link !== 'string' || !comment.link) return;
  // The post form accepts browser-style paths such as "my photo.jpg". Canonicalize
  // these before classification so the shared URL and credential checks still apply.
  const { link, linkHtmlTagName } = comment;
  const { mediaType, mediaUrl, thumbnailUrl } = getCommentMedia({
    link: /[ \\]/.test(link) ? parseHttpUrl(link)?.href : link,
    linkHtmlTagName,
    thumbnailUrl: comment.thumbnailUrl,
  });
  const linkInfo = mediaUrl && getLinkMediaInfo(mediaUrl, mediaType);
  if (!linkInfo) return;

  const { linkWidth, linkHeight } = comment;
  if (isThumbnailDomainBlacklisted(linkInfo.url)) {
    return { ...linkInfo, thumbnail: undefined, patternThumbnailUrl: undefined, linkWidth, linkHeight };
  }
  // Communities can supply relative thumbnails. Resolve them before applying
  // the same media validation as absolute URLs, including the SVG exclusion.
  const raw = comment.thumbnailUrl;
  const relative = !thumbnailUrl && typeof raw === 'string' && raw && !/^[a-z][a-z\d+.-]*:|[\s\\]/i.test(raw);
  const thumbnail = relative
    ? getCommentMedia({ thumbnailUrl: getAllowedThumbnailUrl(raw, linkInfo.url) }).thumbnailUrl
    : thumbnailUrl && getAllowedThumbnailUrl(thumbnailUrl, linkInfo.url);
  return { ...linkInfo, thumbnail: thumbnail || linkInfo.thumbnail, linkWidth, linkHeight };
};

const GALLERY_MEDIA_TYPES = new Map([
  ['img', 'image'],
  ['video', 'video'],
  ['audio', 'audio'],
]);
const NO_GALLERY_MEDIA: CommentMediaInfo[] = [];
// The protocol sets no maximum, communities check theirs only on publish and older ones not at all, so a post shows
// at most this many gallery files and one comment can't make every viewer load hundreds of them. Reddit and Instagram
// galleries stop at 20 too.
export const MAX_GALLERY_FILES = 20;

const getGalleryDimension = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined);

const getGalleryMediaInfos = memoize(
  (galleryJson: string): CommentMediaInfo[] => {
    const mediaInfos: CommentMediaInfo[] = [];
    for (const item of JSON.parse(galleryJson) as unknown[]) {
      if (!item || typeof item !== 'object') continue;
      const { alt, height, htmlTagName, url, width } = item as Record<string, unknown>;
      const parsedUrl = typeof url === 'string' ? parseHttpUrl(url) : null;
      const type = typeof htmlTagName === 'string' ? GALLERY_MEDIA_TYPES.get(htmlTagName) : undefined;
      if (!parsedUrl || !type) continue;
      mediaInfos.push({
        url: url as string,
        // A GIF keeps its own type, so it shows a still first frame until opened, like a linked GIF.
        type: type === 'image' && getDirectMediaExtension(parsedUrl) === 'gif' ? 'gif' : type,
        linkWidth: getGalleryDimension(width),
        linkHeight: getGalleryDimension(height),
        ...(typeof alt === 'string' && alt.trim() ? { alt } : {}),
      });
    }
    return mediaInfos.length > 0 ? mediaInfos : NO_GALLERY_MEDIA;
  },
  { max: 1000 },
);

/**
 * The comment.gallery files 5chan shows after the link's file. Each type comes from the item's htmlTagName, never from
 * its URL, so an item can't turn into an embed or a webpage preview. Communities check items on publish, but older ones
 * keep the field unchecked, so an item that isn't an http(s) image, video or audio file is skipped.
 */
export const getCommentGalleryMediaInfos = (gallery: unknown): CommentMediaInfo[] =>
  // Cached by content, not by array: the hooks clone a comment on every update, but its signed gallery never changes,
  // so the same files keep the same media infos and memoized media components skip rerendering.
  Array.isArray(gallery) && gallery.length > 0 ? getGalleryMediaInfos(JSON.stringify(gallery.slice(0, MAX_GALLERY_FILES))) : NO_GALLERY_MEDIA;

/**
 * The file a surface with one thumbnail per post shows (catalog, popular threads, mod queue): the link's when it has a
 * thumbnail, else the first gallery file, so a gallery isn't hidden behind a link to a page without a preview.
 */
export const getCoverMediaInfo = (linkMediaInfo: CommentMediaInfo | undefined, gallery: unknown): CommentMediaInfo | undefined =>
  linkMediaInfo && getHasThumbnail(linkMediaInfo, linkMediaInfo.url) ? linkMediaInfo : (getCommentGalleryMediaInfos(gallery)[0] ?? linkMediaInfo);

export const getCommentCoverMediaInfo = (comment: Comment | undefined): CommentMediaInfo | undefined => getCoverMediaInfo(getCommentMediaInfo(comment), comment?.gallery);

// The side margins of a desktop thumbnail (comment-media's thumbnailBig).
const THUMBNAIL_MARGIN_WIDTH = 40;
// Wide enough for "File:" and a shortened file name on one line, under the small thumbnails of replies too.
const MIN_GALLERY_FILE_LINE_WIDTH = 180;
const SPOILER_THUMBNAIL_WIDTH = 100;

/**
 * How wide the line of a file in a gallery row may grow: its thumbnail and the thumbnail's side margins, as on vichan's
 * multi-file posts, so the line wraps under its own thumbnail. Audio shows a player instead, so it takes no limit.
 */
export const getGalleryFileLineWidth = ({
  height,
  maxThumbnailSize,
  spoiler,
  type,
  width,
}: {
  height: number | undefined;
  maxThumbnailSize: number;
  spoiler: boolean | undefined;
  type: string | undefined;
  width: number | undefined;
}): number | undefined => {
  if (type === 'audio') return undefined;
  const thumbnailWidth = spoiler
    ? SPOILER_THUMBNAIL_WIDTH
    : width && height
      ? Math.round(width * Math.min(1, maxThumbnailSize / Math.max(width, height)))
      : maxThumbnailSize;
  return Math.max(thumbnailWidth + THUMBNAIL_MARGIN_WIDTH, MIN_GALLERY_FILE_LINE_WIDTH);
};

/** How many files a comment shows: its link, plus its gallery files. */
export const getCommentFileCount = (comment: Comment | undefined): number => (comment?.link ? 1 : 0) + getCommentGalleryMediaInfos(comment?.gallery).length;

const EMBED_DIMENSIONS = {
  'youtube.com': '800x450',
  'youtu.be': '800x450',
  'instagram.com': '360x420',
  'reddit.com': '500x520',
  'tiktok.com': '400x780',
  'x.com': '550x580',
  'twitter.com': '550x580',
  'soundcloud.com': '700x166',
  'vimeo.com': '800x450',
} as const;

export const getMediaDimensions = memoize(
  (commentMediaInfo: CommentMediaInfo | undefined): string => {
    if (!commentMediaInfo) return '';

    const { type, url, linkWidth, linkHeight } = commentMediaInfo;

    if (type === 'iframe' && url) {
      const embedUrl = new URL(url);
      if (canEmbed(embedUrl)) {
        const hostname = embedUrl.hostname;
        for (const [site, dimensions] of Object.entries(EMBED_DIMENSIONS)) {
          if (hostname.includes(site)) {
            return dimensions;
          }
        }
      }
    } else if (type === 'audio') {
      return '700x240';
    } else if (type === 'image' || type === 'video' || type === 'gif' || type === 'swf') {
      if (linkWidth && linkHeight) {
        return `${linkWidth}x${linkHeight}`;
      }
    }

    return '';
  },
  { max: 1000 },
);

// Same rounding as 4chan's file rows (extension.js): MB to two decimals, KB to whole numbers, bytes up to 1024.
export const formatFileSize = (bytes: number): string => {
  if (bytes >= 1048576) return `${Math.round((bytes / 1048576) * 100) / 100} MB`;
  if (bytes > 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
};

// 4chan's mobile thumbnail caption, e.g. "42 KB JPG".
export const getMobileFileSizeLabel = (url: string | undefined, fileSize: number | undefined): string | undefined => {
  if (!url || fileSize === undefined) return undefined;
  const parsedUrl = parseHttpUrl(url);
  const extension = parsedUrl ? getDirectMediaExtension(parsedUrl) : '';
  return extension ? `${formatFileSize(fileSize)} ${extension.toUpperCase()}` : undefined;
};

const MEDIA_FILE_SIZE_TIMEOUT_MS = 10_000;
// Which read worked on an origin's first answered probe. HEAD transfers no body, but some hosts answer it
// without CORS headers or a length; a GET then works, and Chrome can answer it from the <img> load's cache.
const mediaFileSizeOriginModes = new Map<string, 'head' | 'cache' | 'blocked'>();
const pendingOriginProbes = new Map<string, Promise<number | null | undefined>>();
// One failed file says little about its origin: a missing file's error response can lack CORS headers.
// An origin is blocked only after this many of its files failed and none answered, as image-digests.ts does.
const FAILED_FILES_BEFORE_BLOCKING_ORIGIN = 3;
const failedOriginFileUrls = new Map<string, Set<string>>();

// The file's size, null when the host answered without one, or undefined for an error response.
const readContentLength = async (url: string, init: RequestInit): Promise<number | null | undefined> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), MEDIA_FILE_SIZE_TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...init, signal: controller.signal });
    if (response.status !== 200) return undefined;
    const contentLength = Number(response.headers.get('content-length'));
    return Number.isSafeInteger(contentLength) && contentLength > 0 ? contentLength : null;
  } finally {
    clearTimeout(timeout);
    // Only the headers are needed, so drop any body.
    controller.abort();
  }
};

// Parallel reads of a new origin can settle it while this read is in flight, so this checks the map as it is
// now. A read that returned a size proves the origin answers, so it also lifts a block another read set.
const recordOriginMode = (origin: string, mode: 'head' | 'cache') => {
  const currentMode = mediaFileSizeOriginModes.get(origin);
  if (!currentMode || currentMode === 'blocked') mediaFileSizeOriginModes.set(origin, mode);
};

const readMediaFileSize = async (url: string, origin: string): Promise<number | null | undefined> => {
  const originMode = mediaFileSizeOriginModes.get(origin);
  if (originMode === 'blocked') return null;
  if (originMode !== 'cache') {
    try {
      const fileSize = await readContentLength(url, { method: 'HEAD', cache: 'no-store' });
      if (typeof fileSize === 'number') {
        if (!originMode) recordOriginMode(origin, 'head');
        return fileSize;
      }
    } catch {}
  }
  try {
    const fileSize = await readContentLength(url, { cache: 'force-cache' });
    // A missing file or a response without a length says nothing about which read works, so the next file probes again.
    if (typeof fileSize === 'number' && !originMode) recordOriginMode(origin, 'cache');
    return fileSize;
  } catch (error) {
    // A failed fetch can't tell a CORS block from a dropped connection, so only an origin that has never answered
    // is blocked, and not after a timeout, which a slow connection or a long request queue can cause.
    const timedOut = error instanceof DOMException && error.name === 'AbortError';
    if (!timedOut && !mediaFileSizeOriginModes.has(origin)) {
      const failedUrls = failedOriginFileUrls.get(origin) ?? new Set<string>();
      failedOriginFileUrls.set(origin, failedUrls.add(url));
      if (failedUrls.size >= FAILED_FILES_BEFORE_BLOCKING_ORIGIN) mediaFileSizeOriginModes.set(origin, 'blocked');
    }
    return mediaFileSizeOriginModes.get(origin) === 'blocked' ? null : undefined;
  }
};

// Posts carry no file size, so read the host's Content-Length, which is CORS-safelisted and readable
// whenever the host sends Access-Control-Allow-Origin. Resolves to null when the host answered without a size
// or blocks reads, and to undefined when the read failed in a way a later read may not.
export const fetchMediaFileSize = async (url: string): Promise<number | null | undefined> => {
  // Keyed by origin: an http:// link on an https page is blocked as mixed content, which says nothing about
  // the same host's https:// files.
  const origin = parseHttpUrl(url)?.origin;
  if (!origin) return null;
  // Until a read settles which read works, an origin's reads run one at a time, so a host without CORS
  // fails a few files instead of every file on the page.
  while (!mediaFileSizeOriginModes.has(origin)) {
    const pendingProbe = pendingOriginProbes.get(origin);
    if (!pendingProbe) {
      const probe = readMediaFileSize(url, origin).finally(() => pendingOriginProbes.delete(origin));
      pendingOriginProbes.set(origin, probe);
      return probe;
    }
    await pendingProbe;
  }
  return readMediaFileSize(url, origin);
};

const thumbnailUrlsDb = localForageLru.createInstance({ name: '5chanThumbnailUrls', size: 500 });

const getCachedThumbnail = async (url: string): Promise<string | null> => {
  return await thumbnailUrlsDb.getItem(url);
};

const setCachedThumbnail = async (url: string, thumbnail: string): Promise<void> => {
  await thumbnailUrlsDb.setItem(url, thumbnail);
};

export const fetchWebpageThumbnailIfNeeded = async (commentMediaInfo: CommentMediaInfo): Promise<CommentMediaInfo> => {
  if (commentMediaInfo.type === 'webpage' && !commentMediaInfo.thumbnail) {
    const cachedThumbnail = await getCachedThumbnail(commentMediaInfo.url);
    const safeCachedThumbnail = cachedThumbnail ? getAllowedThumbnailUrl(cachedThumbnail, commentMediaInfo.url) : undefined;
    if (safeCachedThumbnail) {
      return { ...commentMediaInfo, thumbnail: safeCachedThumbnail };
    }
    const thumbnail = await fetchWebpageThumbnail(commentMediaInfo.url);
    if (thumbnail) {
      await setCachedThumbnail(commentMediaInfo.url, thumbnail);
    }
    return { ...commentMediaInfo, thumbnail };
  }
  return commentMediaInfo;
};

const VIMEO_OEMBED_URL = 'https://vimeo.com/api/oembed.json';
const VIMEO_THUMBNAIL_HOSTNAME = 'i.vimeocdn.com';
// Thumbnails render at most 250px wide; 640 stays sharp on high-density screens.
const VIMEO_THUMBNAIL_WIDTH = '640';
const VIMEO_THUMBNAIL_FILE_WIDTH = 1280;
const VIMEO_OEMBED_TIMEOUT_MS = 5000;
const VIMEO_OEMBED_RETRY_MS = 30_000;
// null marks a video Vimeo answered for without a usable thumbnail, so it is not looked up again this session.
const vimeoThumbnailUrls = new Map<string, string | null>();
const pendingVimeoThumbnailLookups = new Map<string, Promise<string | undefined>>();
const vimeoThumbnailRetryTimes = new Map<string, number>();
const vimeoThumbnailListeners = new Set<() => void>();

const parseVimeoThumbnailUrl = (value: unknown): string | undefined => {
  const parsedUrl = typeof value === 'string' ? parseHttpUrl(value) : undefined;
  return parsedUrl?.protocol === 'https:' && parsedUrl.hostname === VIMEO_THUMBNAIL_HOSTNAME ? parsedUrl.href : undefined;
};

const getVimeoCanonicalUrl = (link: string): string | undefined => {
  const parsedUrl = parseHttpUrl(link.trim());
  const video = parsedUrl ? getVimeoVideo(parsedUrl) : undefined;
  return video ? `https://vimeo.com/${video.id}${video.hash ? `/${video.hash}` : ''}` : undefined;
};

export const isVimeoVideoLink = (link: string): boolean => Boolean(getVimeoCanonicalUrl(link));

// Vimeo thumbnail URLs carry an image ID and hash that can't be derived from the video ID,
// so Vimeo embeds without a community thumbnail look one up through oEmbed.
export const getVimeoThumbnailLookupUrl = (commentMediaInfo: CommentMediaInfo | undefined): string | undefined => {
  if (commentMediaInfo?.type !== 'iframe' || commentMediaInfo.thumbnail || commentMediaInfo.patternThumbnailUrl) {
    return undefined;
  }

  return getVimeoCanonicalUrl(commentMediaInfo.url);
};

// Resolves to the thumbnail, null when Vimeo has none to give, or undefined when the lookup should be retried later.
const fetchVimeoThumbnailUrl = async (vimeoUrl: string): Promise<string | null | undefined> => {
  const cachedThumbnailUrl = parseVimeoThumbnailUrl(await getCachedThumbnail(vimeoUrl).catch(() => null));
  if (cachedThumbnailUrl) {
    return cachedThumbnailUrl;
  }

  const controller = new AbortController();
  const timeoutId = globalThis.setTimeout(() => controller.abort(), VIMEO_OEMBED_TIMEOUT_MS);

  try {
    const searchParams = new URLSearchParams({ url: vimeoUrl, width: VIMEO_THUMBNAIL_WIDTH });
    const response = await fetch(`${VIMEO_OEMBED_URL}?${searchParams.toString()}`, { signal: controller.signal });
    if (!response.ok) {
      // Missing or private videos are final answers; rate limits and server errors are retried.
      return response.status >= 400 && response.status < 500 && response.status !== 429 ? null : undefined;
    }

    const thumbnailUrl = parseVimeoThumbnailUrl((await response.json())?.thumbnail_url);
    if (thumbnailUrl) {
      setCachedThumbnail(vimeoUrl, thumbnailUrl).catch((error) => console.error('Failed to cache Vimeo thumbnail:', error));
    }
    return thumbnailUrl ?? null;
  } catch {
    return undefined;
  } finally {
    globalThis.clearTimeout(timeoutId);
  }
};

const loadVimeoThumbnailUrl = (vimeoUrl: string): Promise<string | undefined> => {
  const resolvedThumbnailUrl = vimeoThumbnailUrls.get(vimeoUrl);
  if (resolvedThumbnailUrl !== undefined) {
    return Promise.resolve(resolvedThumbnailUrl ?? undefined);
  }

  const pendingLookup = pendingVimeoThumbnailLookups.get(vimeoUrl);
  if (pendingLookup) {
    return pendingLookup;
  }

  if (Date.now() < (vimeoThumbnailRetryTimes.get(vimeoUrl) ?? 0)) {
    return Promise.resolve(undefined);
  }

  const lookup = fetchVimeoThumbnailUrl(vimeoUrl).then((thumbnailUrl) => {
    pendingVimeoThumbnailLookups.delete(vimeoUrl);
    if (thumbnailUrl === undefined) {
      // A later subscribe (remount or hover) retries once the backoff passes.
      vimeoThumbnailRetryTimes.set(vimeoUrl, Date.now() + VIMEO_OEMBED_RETRY_MS);
      return undefined;
    }

    vimeoThumbnailRetryTimes.delete(vimeoUrl);
    vimeoThumbnailUrls.set(vimeoUrl, thumbnailUrl);
    vimeoThumbnailListeners.forEach((listener) => listener());
    return thumbnailUrl ?? undefined;
  });
  pendingVimeoThumbnailLookups.set(vimeoUrl, lookup);
  return lookup;
};

export const subscribeVimeoThumbnailUrl = (vimeoUrl: string | undefined, listener: () => void): (() => void) => {
  if (!vimeoUrl) {
    return () => {};
  }

  vimeoThumbnailListeners.add(listener);
  void loadVimeoThumbnailUrl(vimeoUrl);
  return () => {
    vimeoThumbnailListeners.delete(listener);
  };
};

export const getVimeoThumbnailUrlSnapshot = (vimeoUrl: string | undefined): string | undefined => {
  return vimeoUrl ? (vimeoThumbnailUrls.get(vimeoUrl) ?? undefined) : undefined;
};

// Media-only boards need a link with an image extension. Vimeo's CDN serves any `-d_{width}`
// rendition as JPEG when `.jpg` is appended, and 1280 matches YouTube's maxresdefault width.
const getVimeoThumbnailFileUrl = (thumbnailUrl: string): string | undefined => {
  const parsedUrl = parseVimeoThumbnailUrl(thumbnailUrl) ? new URL(thumbnailUrl) : undefined;
  const sizeSuffix = /-d(?:_\d+(?:x\d+)?)?$/;
  if (!parsedUrl || !sizeSuffix.test(parsedUrl.pathname)) {
    return undefined;
  }

  return `${parsedUrl.origin}${parsedUrl.pathname.replace(sizeSuffix, `-d_${VIMEO_THUMBNAIL_FILE_WIDTH}`)}.jpg`;
};

export const getVimeoThumbnailFileUrlFromLink = async (link: string): Promise<string | undefined> => {
  const vimeoUrl = getVimeoCanonicalUrl(link);
  const thumbnailUrl = vimeoUrl ? await loadVimeoThumbnailUrl(vimeoUrl) : undefined;
  return thumbnailUrl ? getVimeoThumbnailFileUrl(thumbnailUrl) : undefined;
};
