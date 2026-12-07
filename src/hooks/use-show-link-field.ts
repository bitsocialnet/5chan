import useMediaHostingStore from '../stores/use-media-hosting-store';
import { hasUsableUploadProvider } from '../lib/media-hosting/provider-order';
import { getMediaHostingRuntime } from '../lib/media-hosting/show-upload-controls';
import { useProviderAvailability } from './use-provider-availability';

/**
 * Whether a post or reply form shows its "Link To File" field. The setting hides it only while an
 * upload provider can take the file: with none enabled, or all known to be unreachable, pasting a
 * link is the only way left to attach media.
 */
export function useShowLinkField({ requireMediaLink }: { requireMediaLink: boolean }): boolean {
  const showLinkField = useMediaHostingStore((state) => state.showLinkField);
  const uploadMode = useMediaHostingStore((state) => state.uploadMode);
  const preferredProvider = useMediaHostingStore((state) => state.preferredProvider);
  // Reuses probes already run by the settings or an upload attempt instead of probing on every form open.
  const availability = useProviderAvailability();
  return (
    showLinkField ||
    // A board that accepts any link needs the field for links an upload cannot replace.
    !requireMediaLink ||
    !hasUsableUploadProvider({ mode: uploadMode, preferredProvider, runtime: getMediaHostingRuntime(), availability })
  );
}
