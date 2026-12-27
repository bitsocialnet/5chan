import { SpamBlockerAuthorizationError } from '../spam-blocker-errors';
import type { ForgeUploadAuthorizer } from '../forge-upload-authorization';
import { FORGE_IMAGES_API_ORIGIN, FORGE_IMAGES_MEDIA_ORIGIN, FORGE_IMAGES_TURNSTILE_SITEKEY } from '../forge-images-config';
import type { UploadAttemptStage, UploadedMedia } from '../media-hosting/types';
import { getTurnstileToken } from './turnstile-utils';
import { postFormData } from './upload-request-utils';

/** Covers a 50 MiB video (the largest anonymous cap) on a slow uplink; a hung request still fails. */
const FORGE_UPLOAD_TIMEOUT_MS = 300_000;
/** Longest wait for a pending (in moderation) image to start serving before the upload is reported as not ready. */
const PENDING_SERVE_WAIT_MS = 60_000;
/** Videos are moderated frame by frame, which is slower; past this wait the link returns flagged as awaiting review. */
const PENDING_VIDEO_SERVE_WAIT_MS = 120_000;
/**
 * Forge scans a new SWF by rendering its frames offline and checking them, which takes about
 * 15-35 s; past this wait the link returns flagged as awaiting review (a human review, or a slow scan).
 */
const PENDING_SWF_SERVE_WAIT_MS = 120_000;
const PENDING_POLL_MAX_INTERVAL_MS = 8_000;
const SERVE_PROBE_TIMEOUT_MS = 10_000;
const SWF_MIME_TYPE = 'application/x-shockwave-flash';

/** Upload failure carrying the attempt stage (and, when known, a plain-words reason) that the upload orchestrator records. */
export class ForgeUploadError extends Error {
  readonly stage: UploadAttemptStage;
  /** Translation key explaining the failure to the user; the message stays as the technical detail. */
  readonly reasonKey?: string;

  constructor(message: string, stage: UploadAttemptStage, reasonKey?: string) {
    super(message);
    this.name = 'ForgeUploadError';
    this.stage = stage;
    if (reasonKey) this.reasonKey = reasonKey;
  }
}

/**
 * Explains a Turnstile failure from the web widget (turnstile-utils.ts) or the Electron one
 * (electron/forge-turnstile.js), which word their errors alike. Codes per Cloudflare's
 * client-side error list: 110200 is a hostname not on the widget's list, and 200500 a
 * challenge frame that could not load; anything else (timeouts, a wrong device clock,
 * 300xxx/600xxx challenge failures) is a check this browser did not pass.
 */
export function getTurnstileFailureReasonKey(message: string): string {
  const code = /Turnstile error (\d+)/.exec(message)?.[1];
  if (code === '110200') return 'forge_check_site_not_allowed';
  if (code === '200500' || /script (failed to load|load timed out|loaded without its API)/.test(message)) return 'forge_check_blocked';
  return 'forge_check_failed';
}

interface ForgeUploadOptions {
  signal?: AbortSignal;
  authorizeUpload?: ForgeUploadAuthorizer;
  /** Returns a fresh single-use Turnstile token. Defaults to the Turnstile widget for this runtime. */
  getToken?: () => Promise<string>;
  timeoutMs?: number;
  pendingServeWaitMs?: number;
  pendingVideoServeWaitMs?: number;
  pendingSwfServeWaitMs?: number;
  /**
   * Called once the file has been sent. From then on the wait is Forge's automated
   * checks (metadata strip, blocklist, moderation), not the transfer.
   */
  onChecking?: () => void;
}

interface ForgeUploadResponse {
  url?: unknown;
  status?: unknown;
  mime?: unknown;
}

const getErrorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Reads `error.message` from the API's `{ error: { code, message } }` body. */
function getApiErrorMessage(body: unknown): string | undefined {
  const error = (body as { error?: { message?: unknown } } | null)?.error;
  return typeof error?.message === 'string' && error.message.trim() ? error.message.trim() : undefined;
}

/** The URL is written into a permanent public post, so it must point at the Forge media origin. */
function getUploadedUrl(body: ForgeUploadResponse | null): string {
  const url = body?.url;
  if (typeof url === 'string' && url.startsWith(`${FORGE_IMAGES_MEDIA_ORIGIN}/`)) return url;
  throw new ForgeUploadError('Upload failed: the response did not include a valid URL', 'provider_error');
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Loads the URL the way the post form's media check does (an <img>), so no CORS is involved. */
function canLoadImage(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const image = new Image();
    let settled = false;
    const settle = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      image.onload = null;
      image.onerror = null;
      resolve(loaded);
    };
    const timeoutId = setTimeout(() => {
      settle(false);
      // Stop the abandoned download so slow polls of a large GIF do not overlap.
      image.src = '';
    }, timeoutMs);
    image.onload = () => settle(true);
    image.onerror = () => settle(false);
    image.referrerPolicy = 'no-referrer';
    image.src = url;
  });
}

/** Loads only the video's metadata, as a post's <video> embed would start to, so no CORS is involved. */
function canLoadVideo(url: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    let settled = false;
    const settle = (loaded: boolean) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeoutId);
      video.onloadedmetadata = null;
      video.onerror = null;
      // Drop the source so the abandoned element stops downloading and releases its decoder.
      video.removeAttribute('src');
      video.load();
      resolve(loaded);
    };
    const timeoutId = setTimeout(() => settle(false), timeoutMs);
    video.onloadedmetadata = () => settle(true);
    video.onerror = () => settle(false);
    video.preload = 'metadata';
    video.muted = true;
    video.src = url;
  });
}

/**
 * Asks the media origin whether the file serves, with a HEAD request that needs CORS
 * on the media origin. A timed-out request resolves false; one that fails outright
 * (network or CORS error) rejects.
 */
async function isServingByHead(url: string, timeoutMs: number): Promise<boolean> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { method: 'HEAD', cache: 'no-store', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', signal: controller.signal });
    return response.ok;
  } catch (error) {
    // A timed-out request used this attempt's budget; the next attempt retries.
    if (controller.signal.aborted) return false;
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Checks the video with a HEAD request instead of decoding it, so a codec this
 * browser cannot play (HEVC in Firefox) still counts as served once it is live.
 * When the request fails outright, this attempt falls back to a metadata load.
 */
async function isVideoServing(url: string, timeoutMs: number): Promise<boolean> {
  const startedAt = Date.now();
  try {
    return await isServingByHead(url, timeoutMs);
  } catch {
    return canLoadVideo(url, timeoutMs - (Date.now() - startedAt));
  }
}

/** Nothing loads an SWF without CORS, so a HEAD request that fails outright counts as not served yet. */
const isSwfServing = (url: string, timeoutMs: number) => isServingByHead(url, timeoutMs).catch(() => false);

/**
 * A new upload 404s until its moderation verdict lands (seconds for images,
 * longer for videos and SWFs; forge-images ARCHITECTURE.md §2), so poll with backoff,
 * bounded, until the media serves.
 */
async function waitUntilServes(url: string, maxWaitMs: number, canLoad: (url: string, timeoutMs: number) => Promise<boolean>): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  let delay = 1_000;
  while (Date.now() < deadline) {
    await sleep(Math.min(delay, deadline - Date.now()));
    // Keep the last probe from running far past the deadline.
    if (await canLoad(url, Math.min(SERVE_PROBE_TIMEOUT_MS, Math.max(deadline - Date.now(), 1_000)))) return true;
    delay = Math.min(delay * 2, PENDING_POLL_MAX_INTERVAL_MS);
  }
  return false;
}

/**
 * Electron's packaged renderer loads from file://, which has no hostname Turnstile
 * accepts, so the main process runs the widget in its own window there.
 */
function getForgeTurnstileToken(signal?: AbortSignal): Promise<string> {
  const getElectronToken = window.electronApi?.getForgeTurnstileToken;
  if (!getElectronToken) return getTurnstileToken(FORGE_IMAGES_TURNSTILE_SITEKEY, signal);
  if (!signal) return getElectronToken(FORGE_IMAGES_TURNSTILE_SITEKEY);
  const id = crypto.randomUUID();
  const cancel = () => window.electronApi?.cancelForgeTurnstileToken?.(id);
  signal.addEventListener('abort', cancel, { once: true });
  return getElectronToken(FORGE_IMAGES_TURNSTILE_SITEKEY, id).finally(() => signal.removeEventListener('abort', cancel));
}

/**
 * Upload a file to Forge Images (API contract: forge-images docs/ARCHITECTURE.md §4).
 * Returns the media URL for `live` uploads, and for `pending` images once they
 * pass moderation and start serving (up to a minute). An image still in review
 * after that fails instead: the post form loads image links once when inserted,
 * so its URL would stay marked broken even after it goes live, while a later
 * retry dedups to `live` at once. A pending video gets up to two minutes to
 * start serving; the post form does not load-check video links, so one still in
 * review returns flagged `awaitingReview` rather than failing. A pending SWF
 * (Forge's offline scan, or human review where Forge still holds every new SWF)
 * gets the same two minutes and the same flag. Any other pending file returns at
 * once flagged `awaitingReview`; its link serves once approved.
 * @throws ForgeUploadError with stage 'blocked' (Turnstile failed, or 403),
 * 'invalid_file' (422 corrupt_media), 'provider_error' (other API errors), 'timeout', or 'unknown' (network failure)
 */
export async function uploadToForge(file: File, options: ForgeUploadOptions = {}): Promise<UploadedMedia> {
  const {
    getToken = () => getForgeTurnstileToken(options.signal),
    timeoutMs = FORGE_UPLOAD_TIMEOUT_MS,
    pendingServeWaitMs = PENDING_SERVE_WAIT_MS,
    pendingVideoServeWaitMs = PENDING_VIDEO_SERVE_WAIT_MS,
    pendingSwfServeWaitMs = PENDING_SWF_SERVE_WAIT_MS,
    onChecking,
    authorizeUpload,
  } = options;

  options.signal?.throwIfAborted();
  let token: string;
  try {
    token = await getToken();
  } catch (error) {
    options.signal?.throwIfAborted();
    const detail = getErrorMessage(error);
    throw new ForgeUploadError(`Turnstile check failed: ${detail}`, 'blocked', getTurnstileFailureReasonKey(detail));
  }

  options.signal?.throwIfAborted();
  let authorization: string | undefined;
  try {
    authorization = await authorizeUpload?.(file);
  } catch (error) {
    if (error instanceof SpamBlockerAuthorizationError) throw error;
    throw new SpamBlockerAuthorizationError(getErrorMessage(error));
  }

  options.signal?.throwIfAborted();
  const formData = new FormData();
  // Text fields go before the file part so the API can reject a bad token
  // without reading the whole body. The authorization header is verified before parsing multipart.
  formData.append('turnstile', token);
  formData.append('file', file);

  const controller = new AbortController();
  const abort = () => controller.abort();
  options.signal?.addEventListener('abort', abort, { once: true });
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const timeoutError = () => new ForgeUploadError(`Upload timed out after ${Math.round(timeoutMs / 1000)}s`, 'timeout');

  let body: ForgeUploadResponse | null;
  try {
    const response = await postFormData(`${FORGE_IMAGES_API_ORIGIN}/api/upload`, formData, {
      signal: controller.signal,
      onBodySent: onChecking,
      ...(authorization ? { headers: { 'X-Bitsocial-Upload-Authorization': authorization } } : {}),
    });
    if (!response.ok) {
      const errorBody: unknown = await response.json().catch(() => null);
      const detail = getApiErrorMessage(errorBody) ?? `Upload failed: ${response.status} ${response.statusText}`.trim();
      const code = (errorBody as { error?: { code?: unknown } } | null)?.error?.code;
      if (typeof code === 'string' && ['tor_blocked', 'connection_blocked', 'invalid_upload_authorization', 'upload_authorization_unavailable'].includes(code)) {
        throw new SpamBlockerAuthorizationError(detail);
      }
      // The image cannot be decoded (truncated or damaged): any other host would get the same broken bytes.
      if (code === 'corrupt_media') throw new ForgeUploadError(detail, 'invalid_file');
      // 403 is turnstile_failed or banned: an abuse-control block, not a bad file. Only a token
      // Forge refused gets the bot-check explanation; a ban keeps its own message.
      throw new ForgeUploadError(detail, response.status === 403 ? 'blocked' : 'provider_error', code === 'turnstile_failed' ? 'forge_check_failed' : undefined);
    }
    body = (await response.json().catch(() => null)) as ForgeUploadResponse | null;
    if (controller.signal.aborted) throw timeoutError();
  } catch (error) {
    options.signal?.throwIfAborted();
    if (error instanceof ForgeUploadError || error instanceof SpamBlockerAuthorizationError) throw error;
    if (controller.signal.aborted) throw timeoutError();
    throw new ForgeUploadError(`Network error: ${getErrorMessage(error)}`, 'unknown');
  } finally {
    options.signal?.removeEventListener('abort', abort);
    clearTimeout(timeoutId);
  }

  const url = getUploadedUrl(body);
  if (body?.status !== 'pending') return { url };
  const mime = typeof body.mime === 'string' ? body.mime : '';
  if (mime.startsWith('image/') && pendingServeWaitMs > 0) {
    if (!(await waitUntilServes(url, pendingServeWaitMs, canLoadImage))) {
      throw new ForgeUploadError('The image was uploaded but is still being reviewed. Try again in a minute.', 'provider_error');
    }
    return { url };
  }
  if (mime.startsWith('video/') && pendingVideoServeWaitMs > 0 && (await waitUntilServes(url, pendingVideoServeWaitMs, isVideoServing))) {
    return { url };
  }
  if (mime === SWF_MIME_TYPE && pendingSwfServeWaitMs > 0 && (await waitUntilServes(url, pendingSwfServeWaitMs, isSwfServing))) {
    return { url };
  }
  return { url, awaitingReview: true };
}
