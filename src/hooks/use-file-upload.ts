import { SpamBlockerAuthorizationError, SpamBlockerRateLimitError } from '../lib/spam-blocker-errors';
import type { ForgeUploadAuthorizer } from '../lib/forge-upload-authorization';
import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import FileUploader from '../plugins/file-uploader';
import { formatAggregatedError, formatAttemptDiagnostics, formatPreferredModeError, type ProviderAttempt } from '../lib/media-hosting/error-format';
import { getProviderOrder } from '../lib/media-hosting/provider-order';
import { getMediaHostingRuntime } from '../lib/media-hosting/show-upload-controls';
import { MEDIA_HOSTING_PROVIDERS } from '../lib/media-hosting/providers';
import { getFileAttachment, UPLOAD_FILE_ACCEPT } from '../lib/media-hosting/attached-media';
import { isInvalidFileError, orchestrateUpload } from '../lib/media-hosting/upload-orchestrator';
import { stripMediaMetadata } from '../lib/media-metadata/strip-media-metadata';
import { ensureProviderAvailability } from '../lib/media-hosting/provider-availability';
import { selectFilesViaInput } from '../lib/utils/file-picker-utils';
import useMediaHostingStore from '../stores/use-media-hosting-store';
import type { AttachedMedia, ProviderId, UploadAttemptStage, UploadPhase } from '../lib/media-hosting/types';

/** Maps Android plugin stage strings to UploadAttemptStage (avoids unsafe cast). Includes pass-through for valid stages. */
const ANDROID_STAGE_MAP: Record<string, UploadAttemptStage> = {
  input_not_found: 'file_input',
  chooser_not_triggered: 'file_input',
  upload_timed_out: 'timeout',
  blocked_detected: 'blocked',
  provider_error: 'provider_error',
  no_recipe: 'unknown',
  page_loaded: 'page_load',
  blocked: 'blocked',
  file_input: 'file_input',
  submit: 'submit',
  timeout: 'timeout',
  page_load: 'page_load',
  unknown: 'unknown',
};

const FILE_SELECTION_CANCELLED_ERROR = 'File selection cancelled';

/** Derived from the registry so a new provider's Android attempts are never dropped from error aggregation. */
const VALID_PROVIDERS: ReadonlySet<string> = new Set(MEDIA_HOSTING_PROVIDERS.map((provider) => provider.id));

/** Raw attempt shape from Android plugin rejection payload */
interface RawAttempt {
  provider?: unknown;
  success?: unknown;
  error?: unknown;
  stage?: unknown;
  elapsedMs?: unknown;
  matchedSelectors?: unknown;
}

/**
 * Normalizes Android Capacitor rejection payload. The plugin may reject with
 * `{ message, code, data: { attempts: [...] } }` where attempts contain
 * provider, error, stage, elapsedMs, matchedSelectors. We extract and attach
 * attempts to the error so formatAggregatedError can surface them.
 */
function normalizeAndroidRejection(error: unknown): Error & { attempts?: ProviderAttempt[] } {
  const err = error as Error & { data?: { attempts?: unknown[] } };
  const raw = err?.data?.attempts;
  if (!Array.isArray(raw) || raw.length === 0) return err;

  const attempts: ProviderAttempt[] = raw
    .map((a: unknown): ProviderAttempt | null => {
      const item = a as RawAttempt;
      const provider = item?.provider;
      if (typeof provider !== 'string' || !VALID_PROVIDERS.has(provider)) return null;
      const ms = typeof item?.elapsedMs === 'number' ? item.elapsedMs : undefined;
      let sel: string[] | undefined;
      if (Array.isArray(item?.matchedSelectors)) {
        sel = (item.matchedSelectors as unknown[]).filter((s): s is string => typeof s === 'string');
      } else if (typeof item?.matchedSelectors === 'string' && item.matchedSelectors.trim()) {
        sel = item.matchedSelectors
          .split(',')
          .map((s: string) => s.trim())
          .filter(Boolean);
      }
      const attempt: ProviderAttempt = {
        provider: provider as ProviderId,
        success: Boolean(item?.success),
        error: typeof item?.error === 'string' ? item.error : undefined,
        stage: typeof item?.stage === 'string' && item.stage ? (ANDROID_STAGE_MAP[item.stage] ?? 'unknown') : undefined,
        elapsedMs: ms,
        matchedSelectors: sel?.length ? sel : undefined,
      };
      return attempt;
    })
    .filter((a): a is ProviderAttempt => a !== null);

  if (attempts.length > 0) {
    (err as Error & { attempts?: ProviderAttempt[] }).attempts = attempts;
  }
  return err as Error & { attempts?: ProviderAttempt[] };
}

export interface UploadedFileResult {
  url: string;
  fileName: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error('Could not read file'));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const marker = result.indexOf(',');
      resolve(marker >= 0 ? result.slice(marker + 1) : result);
    };
    reader.readAsDataURL(file);
  });
}

/** Groups the order for Android: forge on its own, each run of other providers as one plugin call. */
function splitAndroidProviderOrder(order: ProviderId[]): ProviderId[][] {
  const batches: ProviderId[][] = [];
  for (const provider of order) {
    const lastBatch = batches[batches.length - 1];
    if (provider !== 'forge' && lastBatch && lastBatch[0] !== 'forge') {
      lastBatch.push(provider);
    } else {
      batches.push([provider]);
    }
  }
  return batches;
}

/** The media as a File for a web-layer upload. A picked file streams from Capacitor's local server, not across the bridge as base64. */
async function getAttachedFile(media: AttachedMedia): Promise<File> {
  if (media.kind === 'file') return media.file;
  const response = await fetch(media.webPath);
  if (!response.ok) throw new Error('Picked file is no longer available. Choose it again.');
  const blob = await response.blob();
  return new File([blob], media.name, { type: media.mimeType || blob.type });
}

async function uploadViaAndroidPlugin(media: AttachedMedia, providerOrder: ProviderId[]): Promise<UploadedFileResult> {
  if (media.kind === 'picked') {
    // The plugin strips metadata before upload (android MediaMetadataStripper).
    const pluginResult = await FileUploader.uploadPickedMedia({ id: media.id, providerOrder });
    return { url: pluginResult.url, fileName: pluginResult.fileName || media.name };
  }
  const cleanFile = await stripMediaMetadata(media.file);
  const pluginResult = await FileUploader.uploadGeneratedMedia({
    providerOrder,
    fileName: cleanFile.name,
    mimeType: cleanFile.type || 'application/octet-stream',
    base64: await readFileAsBase64(cleanFile),
  });
  return { url: pluginResult.url, fileName: pluginResult.fileName || media.name };
}

/** The attempts behind a failed upload, or one per provider when the failure did not report any. */
function getFailedAttempts(error: unknown, providers: ProviderId[]): ProviderAttempt[] {
  const { attempts } = normalizeAndroidRejection(error);
  if (attempts?.length) return attempts;
  const message = error instanceof Error ? error.message : String(error);
  return providers.map((provider) => ({ provider, success: false, error: message }));
}

interface UploadedAttachment extends UploadedFileResult {
  awaitingReview: boolean;
}

/**
 * Android uploads to forge from the WebView, which can run its Turnstile check and which forge
 * allows by CORS, and to the other providers through the native plugin, trying them in order.
 * When all fail, their attempts are merged into one error.
 */
async function uploadOnAndroid(
  media: AttachedMedia,
  order: ProviderId[],
  onPhaseChange: (phase: UploadPhase) => void,
  authorizeForgeUpload?: ForgeUploadAuthorizer,
): Promise<UploadedAttachment> {
  const batches = splitAndroidProviderOrder(order);
  const attempts: ProviderAttempt[] = [];
  for (const batch of batches) {
    onPhaseChange('uploading');
    try {
      if (batch[0] === 'forge') {
        const uploaded = await orchestrateUpload(await getAttachedFile(media), batch, onPhaseChange, ...(authorizeForgeUpload ? [authorizeForgeUpload] : []));
        return { url: uploaded.url, fileName: media.name, awaitingReview: uploaded.awaitingReview === true };
      }
      return { ...(await uploadViaAndroidPlugin(media, batch)), awaitingReview: false };
    } catch (error) {
      if (error instanceof SpamBlockerAuthorizationError || isInvalidFileError(error)) throw error;
      // A lone batch keeps its own error, as uploads did before forge joined the Android order.
      if (batches.length === 1) throw error;
      attempts.push(...getFailedAttempts(error, batch));
    }
  }
  throw Object.assign(new Error('All providers failed'), { attempts });
}

// The link each attached file uploaded to. A form keeps its files until all of them upload, so when a later gallery
// file fails, or the post is abandoned partway, posting again reuses the earlier files' links instead of uploading
// them again and leaving the first copies orphaned on the host. Files chosen again are new objects and upload anew.
const uploadedMedia = new WeakMap<AttachedMedia, UploadedFileResult>();

export function useFileUpload() {
  const { t } = useTranslation();
  const uploadMode = useMediaHostingStore((s) => s.uploadMode);
  const preferredProvider = useMediaHostingStore((s) => s.preferredProvider);
  const setShowLinkField = useMediaHostingStore((s) => s.setShowLinkField);
  /** Null while no upload runs. */
  const [uploadPhase, setUploadPhase] = useState<UploadPhase | null>(null);

  const getAvailableProviderOrder = useCallback(async () => {
    const runtime = getMediaHostingRuntime();
    if (uploadMode === 'none') {
      throw new Error('Uploads are turned off in the media hosting settings');
    }
    const supportedOrder = getProviderOrder({ mode: uploadMode, preferredProvider, runtime });
    const availability = await ensureProviderAvailability(runtime);
    const order = getProviderOrder({ mode: uploadMode, preferredProvider, runtime, availability });

    if (order.length === 0) {
      if (supportedOrder.length > 0) {
        const message =
          uploadMode === 'preferred' && availability[preferredProvider] === 'unavailable'
            ? `${preferredProvider} is unavailable from this network`
            : 'No reachable upload providers are available from this network';
        throw new Error(message);
      }
      throw new Error(`${preferredProvider} is not supported on ${runtime}`);
    }

    return { runtime, order };
  }, [uploadMode, preferredProvider]);

  const handleUploadError = useCallback(
    (error: unknown) => {
      if (error instanceof SpamBlockerRateLimitError && error.noticeShown) return;
      const errorMessage = error instanceof Error ? error.message : String(error);

      // A failed upload leaves pasting a link as the only way to attach the file, so reveal the field.
      setShowLinkField(true);
      const err = normalizeAndroidRejection(error) as Error & { attempts?: ProviderAttempt[] };
      if (isInvalidFileError(error)) {
        window.alert(t('upload_failed_corrupt_image'));
      } else if (err.attempts && err.attempts.length > 0) {
        console.warn(`Upload failed: ${formatAttemptDiagnostics(err.attempts)}`);
        window.alert(formatAggregatedError(err.attempts, t));
      } else if (uploadMode === 'preferred') {
        window.alert(formatPreferredModeError(errorMessage, t));
      } else {
        window.alert(`${t('upload_failed')}: ${errorMessage}`);
      }
    },
    [setShowLinkField, t, uploadMode],
  );

  /**
   * Opens the file picker and returns the chosen media without uploading it, none when cancelled. With `multiple`
   * the browser picker takes several files; the Android picker still takes one.
   */
  const chooseFiles = useCallback(
    async (multiple = true): Promise<AttachedMedia[]> => {
      if (uploadMode === 'none') return [];

      const runtime = getMediaHostingRuntime();
      try {
        if (runtime === 'android') {
          // The native picker keeps the file native-side, so videos never cross the bridge as base64.
          const picked = await FileUploader.pickMedia();
          return [{ kind: 'picked', id: picked.id, name: picked.fileName, mimeType: picked.mimeType, webPath: picked.webPath }];
        }
        // Electron keeps the focus fallback; browsers emit `cancel`, and Safari can deliver
        // `change` after the fallback window, which would drop the selection.
        const files = await selectFilesViaInput(UPLOAD_FILE_ACCEPT, { multiple, resolveOnWindowFocus: runtime === 'electron' });
        return files.map(getFileAttachment);
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        if (errorMessage !== FILE_SELECTION_CANCELLED_ERROR) {
          window.alert(`${t('error')}: ${errorMessage}`);
        }
        return [];
      }
    },
    [t, uploadMode],
  );

  /** Opens the file picker and returns the chosen media without uploading it, or null when cancelled. */
  const chooseFile = useCallback(async (): Promise<AttachedMedia | null> => (await chooseFiles(false))[0] ?? null, [chooseFiles]);

  /**
   * Uploads attached media through the enabled providers; alerts and returns null when the upload fails.
   * `onPhaseChange` also hears each phase, for a caller that shows the upload somewhere else.
   */
  const uploadAttachment = useCallback(
    async (media: AttachedMedia, onPhaseChange?: (phase: UploadPhase) => void, authorizeForgeUpload?: ForgeUploadAuthorizer): Promise<UploadedFileResult | null> => {
      const alreadyUploaded = uploadedMedia.get(media);
      if (alreadyUploaded) return alreadyUploaded;
      const setPhase = (phase: UploadPhase) => {
        setUploadPhase(phase);
        onPhaseChange?.(phase);
      };
      try {
        setPhase('uploading');
        const { runtime, order } = await getAvailableProviderOrder();
        let uploaded: UploadedAttachment;

        if (media.kind === 'picked' || runtime === 'android') {
          uploaded = await uploadOnAndroid(media, order, setPhase, authorizeForgeUpload);
        } else {
          const result = await orchestrateUpload(media.file, order, setPhase, ...(authorizeForgeUpload ? [authorizeForgeUpload] : []));
          uploaded = { url: result.url, fileName: media.name, awaitingReview: result.awaitingReview === true };
        }

        if (!uploaded.url) {
          throw new Error('The upload returned no link');
        }
        // The link is used either way: it starts working once the host approves it.
        if (uploaded.awaitingReview) window.alert(t('upload_awaiting_review'));
        const result = { url: uploaded.url, fileName: uploaded.fileName };
        uploadedMedia.set(media, result);
        return result;
      } catch (error) {
        handleUploadError(error);
        return null;
      } finally {
        setUploadPhase(null);
      }
    },
    [getAvailableProviderOrder, handleUploadError, t],
  );

  return {
    isUploading: uploadPhase !== null,
    uploadPhase,
    chooseFile,
    chooseFiles,
    uploadAttachment,
  };
}
