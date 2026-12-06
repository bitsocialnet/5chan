import { Capacitor } from '@capacitor/core';
import { getRuntimeProviders } from './providers';
import type { MediaHostingRuntime, UploadMode } from './types';

export function isElectronRuntime(): boolean {
  return window.electronApi?.isElectron === true || window.isElectron === true;
}

export function getMediaHostingRuntime(): MediaHostingRuntime {
  if (Capacitor.getPlatform() === 'android') return 'android';
  if (isElectronRuntime()) return 'electron';
  return 'web';
}

/** Web runtime = web browser, not Electron */
export function isWebRuntime(): boolean {
  return getMediaHostingRuntime() === 'web';
}

/**
 * Whether to show the upload CTA in post/reply forms: hidden when uploadMode is 'none', or when no
 * provider can upload here (a web page on a hostname Forge Images does not accept, such as a fork's).
 */
export function getShowUploadControls(uploadMode: UploadMode, runtime: MediaHostingRuntime = getMediaHostingRuntime()): boolean {
  return uploadMode !== 'none' && getRuntimeProviders(runtime).length > 0;
}
