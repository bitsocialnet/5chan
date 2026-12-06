import { SpamBlockerAuthorizationError } from '../spam-blocker-errors';
import type { ForgeUploadAuthorizer } from '../forge-upload-authorization';
import type { ProviderAttempt, ProviderId, UploadAttemptStage, UploadedMedia, UploadPhase } from './types';
import { stripMediaMetadata } from '../media-metadata/strip-media-metadata';
import { uploadToCatbox } from '../utils/catbox-utils';

/** Attempt metadata inferred or parsed from plugin rejection. Used when plugins throw plain errors. */
function parseAttemptMetadata(errorMessage: string): {
  stage: UploadAttemptStage;
  matchedSelectors?: string[];
} {
  const msg = errorMessage.toLowerCase();
  if (msg.includes('blocked') || msg.includes('captcha') || msg.includes('challenge')) {
    return { stage: 'blocked' };
  }
  if (msg.includes('no file input') || msg.includes('file input')) {
    const tried = errorMessage.match(/Tried:\s*(.+)$/)?.[1];
    const selectors = tried
      ? tried
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    return { stage: 'file_input', matchedSelectors: selectors };
  }
  if (msg.includes('no submit') || msg.includes('submit button')) {
    const tried = errorMessage.match(/Tried:\s*(.+)$/)?.[1];
    const selectors = tried
      ? tried
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : undefined;
    return { stage: 'submit', matchedSelectors: selectors };
  }
  if (msg.includes('timeout') || msg.includes('upload timeout')) {
    return { stage: 'timeout' };
  }
  if (msg.includes('page load failed')) {
    return { stage: 'page_load' };
  }
  return { stage: 'unknown' };
}

function resolveElectronFilePath(file: File): string | null {
  const fileWithPath = file as File & { path?: string };
  if (typeof fileWithPath.path === 'string' && fileWithPath.path.length > 0) {
    return fileWithPath.path;
  }

  const getPathForFile = window.electronApi?.getPathForFile;
  if (typeof getPathForFile === 'function') {
    const resolvedPath = getPathForFile(file);
    if (typeof resolvedPath === 'string' && resolvedPath.length > 0) {
      return resolvedPath;
    }
  }

  return null;
}

async function fileToByteArray(file: File): Promise<number[]> {
  return Array.from(new Uint8Array(await file.arrayBuffer()));
}

/**
 * Uploads a file via a single provider. Forge and catbox use their web APIs;
 * imgur/imgbb use Electron automation when available.
 */
async function uploadViaProvider(
  provider: ProviderId,
  file: File,
  onPhaseChange?: (phase: UploadPhase) => void,
  authorizeForgeUpload?: ForgeUploadAuthorizer,
): Promise<UploadedMedia> {
  if (provider === 'forge') {
    const { uploadToForge } = await import('../utils/forge-utils').catch((error: unknown) => {
      if (authorizeForgeUpload) throw new SpamBlockerAuthorizationError('Could not load upload checks. Try again.');
      throw error;
    });
    return uploadToForge(await stripMediaMetadata(file), {
      onChecking: () => onPhaseChange?.('checking'),
      ...(authorizeForgeUpload ? { authorizeUpload: authorizeForgeUpload } : {}),
    });
  }
  if (provider === 'catbox') return { url: await uploadToCatbox(await stripMediaMetadata(file)) };
  if (provider === 'imgur' || provider === 'imgbb') {
    const fn = typeof window !== 'undefined' && window.electronApi?.automateUploadMedia;
    if (fn) {
      const filePath = resolveElectronFilePath(file);
      if (filePath) {
        // Bytes for this route never transit JS; the Electron main process
        // strips metadata before automation (electron/strip-media-metadata.js).
        const { url } = await fn({ provider, filePath });
        return { url };
      }

      const generatedFn = window.electronApi?.automateUploadGeneratedMedia;
      if (!generatedFn) {
        throw new Error('File path unavailable and automateUploadGeneratedMedia is not available');
      }
      const cleanFile = await stripMediaMetadata(file);
      const { url } = await generatedFn({
        provider,
        fileName: cleanFile.name,
        mimeType: cleanFile.type || 'application/octet-stream',
        bytes: await fileToByteArray(cleanFile),
      });
      return { url };
    }
    throw new Error(`Provider ${provider} requires Electron (automateUploadMedia not available)`);
  }
  throw new Error(`Unsupported provider: ${provider}`);
}

/** Rejection shape for errors that include structured metadata (forge adapter, future Electron/Android plugins) */
interface PluginRejectionMeta {
  stage?: UploadAttemptStage;
  matchedSelectors?: string[];
  reasonKey?: string;
}

/** A provider said the file itself is broken: every other host would get the same bytes, so the upload stops there. */
export function isInvalidFileError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { stage?: unknown }).stage === 'invalid_file';
}

/**
 * Orchestrates a web or Electron upload, or an Android forge attempt: tries each provider in order, returns the first success.
 * Collects attempt errors with deterministic metadata (provider, stage, elapsedMs, matchedSelectors).
 * Throws with attempts if all fail. `onPhaseChange` hears 'uploading' as each provider
 * starts and 'checking' once a provider that reports it has received the file.
 */
export async function orchestrateUpload(
  file: File,
  providerOrder: ProviderId[],
  onPhaseChange?: (phase: UploadPhase) => void,
  authorizeForgeUpload?: ForgeUploadAuthorizer,
): Promise<UploadedMedia> {
  const attempts: ProviderAttempt[] = [];

  for (const provider of providerOrder) {
    const start = Date.now();
    onPhaseChange?.('uploading');
    try {
      return await uploadViaProvider(provider, file, onPhaseChange, authorizeForgeUpload);
    } catch (err) {
      if (err instanceof SpamBlockerAuthorizationError || isInvalidFileError(err)) throw err;
      const msg = err instanceof Error ? err.message : String(err);
      const elapsedMs = Date.now() - start;
      const meta = err && typeof err === 'object' && 'stage' in err ? (err as PluginRejectionMeta) : null;
      const parsed = parseAttemptMetadata(msg);
      attempts.push({
        provider,
        success: false,
        error: msg,
        stage: meta?.stage ?? parsed.stage,
        elapsedMs,
        matchedSelectors: meta?.matchedSelectors ?? parsed.matchedSelectors,
        ...(meta?.reasonKey ? { reasonKey: meta.reasonKey } : {}),
      });
    }
  }

  const err = new Error('All providers failed') as Error & { attempts: ProviderAttempt[] };
  err.attempts = attempts;
  throw err;
}
