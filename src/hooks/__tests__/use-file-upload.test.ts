import * as React from 'react';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Capacitor } from '@capacitor/core';
import FileUploader from '../../plugins/file-uploader';
import { ensureProviderAvailability } from '../../lib/media-hosting/provider-availability';
import { orchestrateUpload } from '../../lib/media-hosting/upload-orchestrator';
import { SpamBlockerAuthorizationError, SpamBlockerRateLimitError } from '../../lib/spam-blocker-errors';
import { useFileUpload } from '../use-file-upload';
import type { AttachedMedia, UploadPhase } from '../../lib/media-hosting/types';

// Enable React's act environment for hook state updates in tests.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as any).act as (callback: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@capacitor/core', () => ({
  Capacitor: { getPlatform: vi.fn(() => 'web') },
}));

vi.mock('../../plugins/file-uploader', () => ({
  default: { pickMedia: vi.fn(), uploadPickedMedia: vi.fn(), uploadGeneratedMedia: vi.fn() },
}));

vi.mock('../../lib/utils/catbox-utils', () => ({
  uploadToCatbox: vi.fn(),
}));

vi.mock('../../lib/media-hosting/upload-orchestrator', async (importOriginal) => ({
  isInvalidFileError: (await importOriginal<typeof import('../../lib/media-hosting/upload-orchestrator')>()).isInvalidFileError,
  orchestrateUpload: vi.fn(),
}));

const androidOrderRef = vi.hoisted(() => ({ value: null as string[] | null }));

const providerAvailabilityRef = vi.hoisted(() => ({
  value: {} as Record<string, 'unknown' | 'checking' | 'available' | 'unavailable'>,
}));
vi.mock('../../lib/media-hosting/provider-availability', () => ({
  ensureProviderAvailability: vi.fn(async () => providerAvailabilityRef.value),
}));

vi.mock('../../lib/media-hosting/provider-order', () => ({
  getProviderOrder: vi.fn((opts: { mode: string; preferredProvider: string; runtime: string; availability?: Record<string, string> }) => {
    const filterAvailable = (providers: string[]) => providers.filter((provider) => opts.availability?.[provider] !== 'unavailable');
    if (opts.mode === 'none') return [];
    if (opts.runtime === 'web') {
      if (opts.mode === 'preferred') return filterAvailable(opts.preferredProvider === 'forge' ? ['forge'] : []);
      return filterAvailable(['forge']);
    }
    if (opts.runtime === 'android') {
      if (androidOrderRef.value) return androidOrderRef.value;
      if (opts.mode === 'preferred') return filterAvailable(['catbox', 'imgur', 'imgbb'].includes(opts.preferredProvider) ? [opts.preferredProvider] : []);
      return filterAvailable(['catbox', 'imgur', 'imgbb']);
    }
    return filterAvailable(opts.mode === 'preferred' ? [opts.preferredProvider] : ['catbox', 'imgur', 'imgbb']);
  }),
}));

const uploadModeRef = vi.hoisted(() => ({ value: 'random' as 'random' | 'preferred' | 'none' }));
const preferredProviderRef = vi.hoisted(() => ({ value: 'catbox' as 'forge' | 'catbox' | 'imgur' | 'imgbb' }));
const setShowLinkFieldMock = vi.hoisted(() => vi.fn());
vi.mock('../../stores/use-media-hosting-store', () => ({
  default: (selector: (s: { uploadMode: string; preferredProvider: string; setShowLinkField: (showLinkField: boolean) => void }) => unknown) =>
    selector({ uploadMode: uploadModeRef.value, preferredProvider: preferredProviderRef.value, setShowLinkField: setShowLinkFieldMock }),
}));

type HookSnapshot = ReturnType<typeof useFileUpload>;

let latestHook: HookSnapshot | null = null;
let root: Root;
let container: HTMLDivElement;

const HookHarness = () => {
  latestHook = useFileUpload();
  return null;
};

const getHook = (): HookSnapshot => {
  if (!latestHook) {
    throw new Error('Hook is not mounted');
  }
  return latestHook;
};

const mountHook = () => {
  act(() => {
    root.render(createElement(HookHarness));
  });
  return getHook;
};

const selectFileFromHiddenInput = async (file: File | null) => {
  const picker = document.querySelector('input[type="file"]') as HTMLInputElement | null;
  expect(picker).not.toBeNull();
  Object.defineProperty(picker as HTMLInputElement, 'files', {
    configurable: true,
    value: file ? [file] : [],
  });

  await act(async () => {
    picker?.dispatchEvent(new Event(file ? 'change' : 'cancel'));
  });
};

const chooseViaInput = async (hook: () => HookSnapshot, file: File | null) => {
  let choosePromise: Promise<AttachedMedia | null> | undefined;
  await act(async () => {
    choosePromise = hook().chooseFile();
  });
  await selectFileFromHiddenInput(file);
  let chosen: AttachedMedia | null = null;
  await act(async () => {
    chosen = (await choosePromise) ?? null;
  });
  return chosen as AttachedMedia | null;
};

const upload = async (hook: () => HookSnapshot, media: AttachedMedia) => {
  let result: Awaited<ReturnType<HookSnapshot['uploadAttachment']>> = null;
  await act(async () => {
    result = await hook().uploadAttachment(media);
  });
  return result as Awaited<ReturnType<HookSnapshot['uploadAttachment']>>;
};

const fileMedia = (file: File): AttachedMedia => ({ kind: 'file', file, name: file.name, mimeType: file.type });
// A new object each time: the hook reuses the link of a file object it already uploaded.
const getPickedMedia = (): AttachedMedia => ({
  kind: 'picked',
  id: 'picked-1',
  name: 'android.jpg',
  mimeType: 'image/jpeg',
  webPath: 'https://localhost/_capacitor_content_/media/picked-1',
});

describe('useFileUpload', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    uploadModeRef.value = 'random';
    preferredProviderRef.value = 'catbox';
    providerAvailabilityRef.value = {};
    androidOrderRef.value = null;
    latestHook = null;
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);

    vi.mocked(Capacitor.getPlatform).mockReturnValue('web');
    window.electronApi = undefined;
    window.isElectron = false;
    vi.spyOn(window, 'alert').mockImplementation(() => undefined);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.restoreAllMocks();
  });

  describe('chooseFile', () => {
    it('only picks a file on web: nothing is probed or uploaded until submit', async () => {
      const hook = mountHook();
      const selectedFile = new File(['abc'], 'web.png', { type: 'image/png' });

      let choosePromise: Promise<AttachedMedia | null> | undefined;
      await act(async () => {
        choosePromise = hook().chooseFile();
      });
      const accept = (document.querySelector('input[type="file"]') as HTMLInputElement | null)?.accept.split(',');
      expect(accept).toEqual(expect.arrayContaining(['image/jpeg', 'image/png', 'image/gif', 'image/webp', '.swf']));
      await selectFileFromHiddenInput(selectedFile);
      let chosen: AttachedMedia | null = null;
      await act(async () => {
        chosen = (await choosePromise) ?? null;
      });

      expect(chosen).toEqual({ kind: 'file', file: selectedFile, name: 'web.png', mimeType: 'image/png' });
      expect(ensureProviderAvailability).not.toHaveBeenCalled();
      expect(orchestrateUpload).not.toHaveBeenCalled();
      expect(hook().isUploading).toBe(false);
    });

    it('lets the browser picker take several files when asked to, and one otherwise', async () => {
      const hook = mountHook();
      const files = [new File(['a'], 'a.png', { type: 'image/png' }), new File(['b'], 'b.webm', { type: 'video/webm' })];

      let choosePromise: Promise<AttachedMedia[]> | undefined;
      await act(async () => {
        choosePromise = hook().chooseFiles();
      });
      const picker = document.querySelector('input[type="file"]') as HTMLInputElement;
      expect(picker.multiple).toBe(true);
      Object.defineProperty(picker, 'files', { configurable: true, value: files });
      await act(async () => {
        picker.dispatchEvent(new Event('change'));
      });
      let chosen: AttachedMedia[] = [];
      await act(async () => {
        chosen = (await choosePromise) ?? [];
      });
      expect(chosen.map(({ name }) => name)).toEqual(['a.png', 'b.webm']);

      await act(async () => {
        void hook().chooseFile();
      });
      expect((document.querySelector('input[type="file"]') as HTMLInputElement).multiple).toBe(false);
      await selectFileFromHiddenInput(null);
    });

    it('picks through the Electron picker without uploading', async () => {
      window.electronApi = { isElectron: true } as any;
      const hook = mountHook();
      const selectedFile = new File(['abc'], 'electron.png', { type: 'image/png' });

      expect(await chooseViaInput(hook, selectedFile)).toEqual(fileMedia(selectedFile));
      expect(orchestrateUpload).not.toHaveBeenCalled();
    });

    it('picks natively on Android and keeps the file native-side', async () => {
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.pickMedia).mockResolvedValue({
        id: 'picked-1',
        fileName: 'android.jpg',
        mimeType: 'image/jpeg',
        webPath: 'https://localhost/_capacitor_content_/media/picked-1',
      });
      const hook = mountHook();

      let chosen: AttachedMedia | null = null;
      await act(async () => {
        chosen = await hook().chooseFile();
      });

      expect(chosen).toEqual(getPickedMedia());
      expect(FileUploader.uploadPickedMedia).not.toHaveBeenCalled();
      expect(ensureProviderAvailability).not.toHaveBeenCalled();
    });

    it('returns null without alerting when the picker is cancelled', async () => {
      const hook = mountHook();
      expect(await chooseViaInput(hook, null)).toBeNull();

      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.pickMedia).mockRejectedValue(new Error('File selection cancelled'));
      let chosen: AttachedMedia | null = getPickedMedia();
      await act(async () => {
        chosen = await hook().chooseFile();
      });

      expect(chosen).toBeNull();
      expect(window.alert).not.toHaveBeenCalled();
      expect(setShowLinkFieldMock).not.toHaveBeenCalled();
    });

    it('alerts a picker failure without treating it as a failed upload', async () => {
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.pickMedia).mockRejectedValue(new Error('No URI received'));
      const hook = mountHook();

      await act(async () => {
        await hook().chooseFile();
      });

      expect(window.alert).toHaveBeenCalledWith('error: No URI received');
      expect(setShowLinkFieldMock).not.toHaveBeenCalled();
    });

    it('does not open a picker when uploads are turned off', async () => {
      uploadModeRef.value = 'none';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const hook = mountHook();

      await act(async () => {
        expect(await hook().chooseFile()).toBeNull();
      });

      expect(FileUploader.pickMedia).not.toHaveBeenCalled();
      expect(document.querySelector('input[type="file"]')).toBeNull();
    });
  });

  describe('uploadAttachment', () => {
    it('uploads a web file to forge under the default settings', async () => {
      vi.mocked(orchestrateUpload).mockResolvedValue({ url: 'https://forgeimg.net/abc/web.png' });
      const file = new File(['abc'], 'web.png', { type: 'image/png' });
      const hook = mountHook();

      expect(await upload(hook, fileMedia(file))).toEqual({ url: 'https://forgeimg.net/abc/web.png', fileName: 'web.png' });
      expect(orchestrateUpload).toHaveBeenCalledWith(file, ['forge'], expect.any(Function));
      expect(window.alert).not.toHaveBeenCalled();
      expect(hook().isUploading).toBe(false);
    });

    it('alerts a corrupted image with its own message, not provider guidance, in preferred mode too', async () => {
      uploadModeRef.value = 'preferred';
      preferredProviderRef.value = 'forge';
      vi.mocked(orchestrateUpload).mockRejectedValue(Object.assign(new Error('This image seems to be corrupted or incomplete.'), { stage: 'invalid_file' }));
      const hook = mountHook();

      expect(await upload(hook, fileMedia(new File(['x'], 'x.png', { type: 'image/png' })))).toBeNull();
      expect(window.alert).toHaveBeenCalledWith('upload_failed_corrupt_image');
      expect(window.alert).toHaveBeenCalledTimes(1);
    });

    it('reuses the link of a file it already uploaded, so a retry after a later file fails uploads only that file', async () => {
      const first = fileMedia(new File(['a'], 'first.png', { type: 'image/png' }));
      const second = fileMedia(new File(['b'], 'second.png', { type: 'image/png' }));
      vi.mocked(orchestrateUpload)
        .mockResolvedValueOnce({ url: 'https://forgeimg.net/a/first.png' })
        .mockRejectedValueOnce(new Error('rate limited'))
        .mockResolvedValueOnce({ url: 'https://forgeimg.net/b/second.png' });
      const hook = mountHook();

      expect(await upload(hook, first)).toEqual({ url: 'https://forgeimg.net/a/first.png', fileName: 'first.png' });
      expect(await upload(hook, second)).toBeNull();

      expect(await upload(hook, first)).toEqual({ url: 'https://forgeimg.net/a/first.png', fileName: 'first.png' });
      expect(await upload(hook, second)).toEqual({ url: 'https://forgeimg.net/b/second.png', fileName: 'second.png' });
      expect(vi.mocked(orchestrateUpload).mock.calls.map(([file]) => (file as File).name)).toEqual(['first.png', 'second.png', 'second.png']);
    });

    it('returns the link and tells the uploader when the host holds the file for review', async () => {
      vi.mocked(orchestrateUpload).mockResolvedValue({ url: 'https://forgeimg.net/abc/game.swf', awaitingReview: true });
      const file = new File(['FWS'], 'game.swf', { type: 'application/x-shockwave-flash' });
      const hook = mountHook();

      expect(await upload(hook, fileMedia(file))).toEqual({ url: 'https://forgeimg.net/abc/game.swf', fileName: 'game.swf' });
      expect(window.alert).toHaveBeenCalledWith('upload_awaiting_review');
    });

    it('reports the upload phase while the upload runs', async () => {
      let resolveUpload: (value: { url: string }) => void = () => undefined;
      let reportPhase: ((phase: UploadPhase) => void) | undefined;
      vi.mocked(orchestrateUpload).mockImplementationOnce(
        (_file, _order, onPhaseChange) =>
          new Promise((resolve) => {
            resolveUpload = resolve;
            reportPhase = onPhaseChange;
          }),
      );
      const hook = mountHook();

      let uploadPromise: Promise<unknown> | undefined;
      await act(async () => {
        uploadPromise = hook().uploadAttachment(fileMedia(new File(['abc'], 'slow.png', { type: 'image/png' })));
      });
      expect(hook()).toMatchObject({ isUploading: true, uploadPhase: 'uploading' });

      await act(async () => {
        reportPhase?.('checking');
      });
      expect(hook()).toMatchObject({ isUploading: true, uploadPhase: 'checking' });

      await act(async () => {
        resolveUpload({ url: 'https://forgeimg.net/abc/slow.png' });
        await uploadPromise;
      });
      expect(hook()).toMatchObject({ isUploading: false, uploadPhase: null });
    });

    it('uploads an Electron file through the orchestrator', async () => {
      uploadModeRef.value = 'preferred';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
      window.electronApi = { isElectron: true } as any;
      vi.mocked(orchestrateUpload).mockResolvedValue({ url: 'https://files.catbox.moe/electron.png' });
      const file = new File(['abc'], 'electron.png', { type: 'image/png' });
      const hook = mountHook();

      expect(await upload(hook, fileMedia(file))).toEqual({ url: 'https://files.catbox.moe/electron.png', fileName: 'electron.png' });
      expect(orchestrateUpload).toHaveBeenCalledWith(file, ['catbox'], expect.any(Function));
    });

    it('treats runtime as Electron when window.isElectron is true even if electronApi is unavailable', async () => {
      uploadModeRef.value = 'preferred';
      window.isElectron = true;
      vi.mocked(orchestrateUpload).mockResolvedValue({ url: 'https://files.catbox.moe/electron-fallback.png' });
      const file = new File(['abc'], 'electron-fallback.png', { type: 'image/png' });
      const hook = mountHook();

      await upload(hook, fileMedia(file));

      expect(orchestrateUpload).toHaveBeenCalledWith(file, ['catbox'], expect.any(Function));
      expect(window.alert).not.toHaveBeenCalled();
    });

    it('uploads a natively picked Android file by its id', async () => {
      uploadModeRef.value = 'preferred';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.uploadPickedMedia).mockResolvedValue({ url: 'https://files.catbox.moe/android.jpg', fileName: 'android.jpg', provider: 'catbox' });
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toEqual({ url: 'https://files.catbox.moe/android.jpg', fileName: 'android.jpg' });
      expect(FileUploader.uploadPickedMedia).toHaveBeenCalledWith({ id: 'picked-1', providerOrder: ['catbox'] });
      expect(FileUploader.uploadGeneratedMedia).not.toHaveBeenCalled();
    });

    it('passes the whole random provider order to Android', async () => {
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.uploadPickedMedia).mockResolvedValue({ url: 'https://files.catbox.moe/random.jpg', fileName: 'random.jpg', provider: 'catbox' });
      const hook = mountHook();

      await upload(hook, getPickedMedia());

      const call = vi.mocked(FileUploader.uploadPickedMedia).mock.calls[0][0];
      expect([...call.providerOrder].sort()).toEqual(['catbox', 'imgbb', 'imgur']);
    });

    it.each([
      ['imgbb', 'https://i.ibb.co/example/android.png'],
      ['imgur', 'https://i.imgur.com/example.png'],
    ] as const)('uploads to only %s on Android when it is the preferred provider', async (provider, url) => {
      uploadModeRef.value = 'preferred';
      preferredProviderRef.value = provider;
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.uploadPickedMedia).mockResolvedValue({ url, fileName: 'android.png', provider });
      const hook = mountHook();

      expect((await upload(hook, getPickedMedia()))?.url).toBe(url);
      expect(FileUploader.uploadPickedMedia).toHaveBeenCalledWith({ id: 'picked-1', providerOrder: [provider] });
    });

    it.each(['connection_blocked', 'tor_blocked', 'invalid_upload_authorization', 'upload_authorization_unavailable', 'rate limit'])(
      'does not fall back to the Android plugin after %s',
      async (reason) => {
        androidOrderRef.value = ['forge', 'catbox'];
        vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
        const error = reason === 'rate limit' ? new SpamBlockerRateLimitError(reason, Math.floor(Date.now() / 1000) + 60) : new SpamBlockerAuthorizationError(reason);
        if (error instanceof SpamBlockerRateLimitError) error.noticeShown = true;
        vi.mocked(orchestrateUpload).mockRejectedValue(error);
        const hook = mountHook();
        expect(await upload(hook, fileMedia(new File(['x'], 'x.png', { type: 'image/png' })))).toBeNull();
        expect(FileUploader.uploadPickedMedia).not.toHaveBeenCalled();
        expect(FileUploader.uploadGeneratedMedia).not.toHaveBeenCalled();
        if (reason === 'rate limit') expect(window.alert).not.toHaveBeenCalled();
        else expect(window.alert).toHaveBeenCalledWith(`upload_failed: ${reason}`);
      },
    );

    it('alerts a corrupted image with its own message and does not try the Android plugin', async () => {
      androidOrderRef.value = ['forge', 'catbox'];
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(orchestrateUpload).mockRejectedValue(Object.assign(new Error('This image seems to be corrupted or incomplete.'), { stage: 'invalid_file' }));
      const hook = mountHook();

      expect(await upload(hook, fileMedia(new File(['x'], 'x.png', { type: 'image/png' })))).toBeNull();
      expect(FileUploader.uploadPickedMedia).not.toHaveBeenCalled();
      expect(FileUploader.uploadGeneratedMedia).not.toHaveBeenCalled();
      expect(window.alert).toHaveBeenCalledWith('upload_failed_corrupt_image');
      expect(setShowLinkFieldMock).toHaveBeenCalledWith(true);
    });

    it('uploads a generated Android file through the base64 path', async () => {
      uploadModeRef.value = 'preferred';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.uploadGeneratedMedia).mockResolvedValue({
        url: 'https://files.catbox.moe/android-tegaki.png',
        fileName: 'tegaki.png',
        provider: 'catbox',
      });
      const file = new File(['abc'], 'tegaki.png', { type: 'image/png' });
      const hook = mountHook();

      expect(await upload(hook, fileMedia(file))).toEqual({ url: 'https://files.catbox.moe/android-tegaki.png', fileName: 'tegaki.png' });
      expect(FileUploader.uploadGeneratedMedia).toHaveBeenCalledWith({
        providerOrder: ['catbox'],
        fileName: 'tegaki.png',
        mimeType: 'image/png',
        base64: 'YWJj',
      });
    });

    it('alerts a preferred-mode failure with guidance and reveals the link field', async () => {
      uploadModeRef.value = 'preferred';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(FileUploader.uploadPickedMedia).mockRejectedValue(new Error('boom'));
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toBeNull();
      expect(window.alert).toHaveBeenCalledWith('upload_failed: boom. upload_failed_preferred_guidance');
      expect(setShowLinkFieldMock).toHaveBeenCalledWith(true);
      expect(hook().isUploading).toBe(false);
    });

    it('surfaces Android rejection attempts in the alert', async () => {
      uploadModeRef.value = 'preferred';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const rejection = new Error('All providers failed: catbox: timeout') as Error & { data?: { attempts?: unknown[] } };
      rejection.data = { attempts: [{ provider: 'catbox', error: 'timeout', stage: 'timeout', elapsedMs: 5000 }] };
      vi.mocked(FileUploader.uploadPickedMedia).mockRejectedValue(rejection);
      const hook = mountHook();

      await upload(hook, getPickedMedia());

      expect(window.alert).toHaveBeenCalledWith('upload_failed. Catbox: timeout');
    });

    it('lists every failed Android provider, with its stage in the console', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const rejection = new Error('All providers failed') as Error & { data: { attempts: unknown[] } };
      rejection.data = {
        attempts: [
          { provider: 'catbox', error: 'timeout' },
          { provider: 'imgbb', error: 'rate limit' },
          { provider: 'imgur', success: false, error: 'Provider error: CREATE_ALBUM_FAIL', stage: 'provider_error', elapsedMs: 2200, matchedSelectors: '#file-input' },
          { provider: 'not-a-provider', error: 'ignored' },
        ],
      };
      vi.mocked(FileUploader.uploadPickedMedia).mockRejectedValue(rejection);
      const hook = mountHook();

      await upload(hook, getPickedMedia());

      expect(window.alert).toHaveBeenCalledWith(
        'upload_failed. upload_failed_all_providers:\n- Catbox: timeout\n- ImgBB: rate limit\n- Imgur: Provider error: CREATE_ALBUM_FAIL',
      );
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('imgur: Provider error: CREATE_ALBUM_FAIL, stage=provider_error, 2200ms, tried=[#file-input]'));
      warn.mockRestore();
      expect(setShowLinkFieldMock).toHaveBeenCalledWith(true);
    });

    it('uploads a picked Android file to forge from the WebView', async () => {
      androidOrderRef.value = ['forge', 'catbox'];
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: async () => new Blob(['jpg'], { type: 'image/jpeg' }) } as Response);
      vi.mocked(orchestrateUpload).mockResolvedValue({ url: 'https://forgeimg.net/abc.jpg' });
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toEqual({ url: 'https://forgeimg.net/abc.jpg', fileName: 'android.jpg' });
      expect(fetchMock).toHaveBeenCalledWith('https://localhost/_capacitor_content_/media/picked-1');
      const [file, order] = vi.mocked(orchestrateUpload).mock.calls[0];
      expect(order).toEqual(['forge']);
      expect(file).toBeInstanceOf(File);
      expect([file.name, file.type, file.size]).toEqual(['android.jpg', 'image/jpeg', 3]);
      expect(FileUploader.uploadPickedMedia).not.toHaveBeenCalled();
    });

    it('uploads a generated Android file to forge without the plugin and reports a held file', async () => {
      androidOrderRef.value = ['forge'];
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.mocked(orchestrateUpload).mockResolvedValue({ url: 'https://forgeimg.net/abc.png', awaitingReview: true });
      const file = new File(['abc'], 'tegaki.png', { type: 'image/png' });
      const hook = mountHook();

      expect(await upload(hook, fileMedia(file))).toEqual({ url: 'https://forgeimg.net/abc.png', fileName: 'tegaki.png' });
      expect(orchestrateUpload).toHaveBeenCalledWith(file, ['forge'], expect.any(Function));
      expect(window.alert).toHaveBeenCalledWith('upload_awaiting_review');
      expect(FileUploader.uploadGeneratedMedia).not.toHaveBeenCalled();
    });

    it('hands the providers around forge to the plugin in order, one call per run', async () => {
      androidOrderRef.value = ['catbox', 'forge', 'imgbb', 'imgur'];
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, blob: async () => new Blob(['jpg']) } as Response);
      const catboxRejection = new Error('All providers failed') as Error & { data: { attempts: unknown[] } };
      catboxRejection.data = { attempts: [{ provider: 'catbox', error: 'timeout' }] };
      vi.mocked(FileUploader.uploadPickedMedia)
        .mockRejectedValueOnce(catboxRejection)
        .mockResolvedValueOnce({ url: 'https://i.ibb.co/example/android.jpg', fileName: 'android.jpg', provider: 'imgbb' });
      vi.mocked(orchestrateUpload).mockRejectedValue(
        Object.assign(new Error('All providers failed'), { attempts: [{ provider: 'forge', success: false, error: 'down' }] }),
      );
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toEqual({ url: 'https://i.ibb.co/example/android.jpg', fileName: 'android.jpg' });
      expect(vi.mocked(FileUploader.uploadPickedMedia).mock.calls.map(([options]) => options.providerOrder)).toEqual([['catbox'], ['imgbb', 'imgur']]);
      expect(window.alert).not.toHaveBeenCalled();
    });

    it('merges forge and plugin attempts when every Android provider fails', async () => {
      androidOrderRef.value = ['forge', 'catbox'];
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      vi.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: false } as Response);
      const rejection = new Error('All providers failed') as Error & { data: { attempts: unknown[] } };
      rejection.data = { attempts: [{ provider: 'catbox', error: 'timeout', stage: 'timeout' }] };
      vi.mocked(FileUploader.uploadPickedMedia).mockRejectedValue(rejection);
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toBeNull();
      expect(orchestrateUpload).not.toHaveBeenCalled();
      expect(window.alert).toHaveBeenCalledWith(
        'upload_failed. upload_failed_all_providers:\n- Forge Images: Picked file is no longer available. Choose it again.\n- Catbox: timeout',
      );
    });

    it('keeps Android attempts for every registry provider in aggregated errors', async () => {
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const rejection = new Error('All providers failed') as Error & { data: { attempts: unknown[] } };
      rejection.data = { attempts: [{ provider: 'forge', error: 'blocked', stage: 'blocked' }] };
      vi.mocked(FileUploader.uploadPickedMedia).mockRejectedValue(rejection);
      const hook = mountHook();

      await upload(hook, getPickedMedia());

      expect(window.alert).toHaveBeenCalledWith('upload_failed. Forge Images: blocked');
    });

    it('shows the generic no-providers error on web when forge is unreachable', async () => {
      providerAvailabilityRef.value = { forge: 'unavailable' };
      const hook = mountHook();

      expect(await upload(hook, fileMedia(new File(['abc'], 'web.png', { type: 'image/png' })))).toBeNull();
      expect(window.alert).toHaveBeenCalledWith('upload_failed: No reachable upload providers are available from this network');
      expect(setShowLinkFieldMock).toHaveBeenCalledWith(true);
      expect(orchestrateUpload).not.toHaveBeenCalled();
    });

    it('shows the unsupported-provider error when the preferred provider is not available on web', async () => {
      uploadModeRef.value = 'preferred';
      preferredProviderRef.value = 'imgur';
      const hook = mountHook();

      await upload(hook, fileMedia(new File(['abc'], 'web.png', { type: 'image/png' })));

      expect(window.alert).toHaveBeenCalledWith('upload_failed: imgur is not supported on web. upload_failed_preferred_guidance');
      expect(orchestrateUpload).not.toHaveBeenCalled();
    });

    it.each([
      ['preferred', 'imgur', { imgur: 'unavailable' }, 'upload_failed: imgur is unavailable from this network. upload_failed_preferred_guidance'],
      ['preferred', 'imgbb', { imgbb: 'unavailable' }, 'upload_failed: imgbb is unavailable from this network. upload_failed_preferred_guidance'],
      [
        'random',
        'catbox',
        { catbox: 'unavailable', imgur: 'unavailable', imgbb: 'unavailable' },
        'upload_failed: No reachable upload providers are available from this network',
      ],
    ] as const)('does not call the Android plugin in %s mode when %s is unreachable', async (mode, provider, availability, message) => {
      uploadModeRef.value = mode;
      preferredProviderRef.value = provider;
      providerAvailabilityRef.value = { ...availability };
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toBeNull();
      expect(FileUploader.uploadPickedMedia).not.toHaveBeenCalled();
      expect(window.alert).toHaveBeenCalledWith(message);
    });

    it('fails an attachment left over after uploads were turned off', async () => {
      uploadModeRef.value = 'none';
      vi.mocked(Capacitor.getPlatform).mockReturnValue('android');
      const hook = mountHook();

      expect(await upload(hook, getPickedMedia())).toBeNull();
      expect(FileUploader.uploadPickedMedia).not.toHaveBeenCalled();
      expect(window.alert).toHaveBeenCalledWith('upload_failed: Uploads are turned off in the media hosting settings');
    });

    it('random mode: all Electron providers failing shows the aggregated alert', async () => {
      vi.mocked(Capacitor.getPlatform).mockReturnValue('ios');
      window.electronApi = { isElectron: true } as any;
      const err = new Error('All providers failed') as Error & { attempts: { provider: string; error: string }[] };
      err.attempts = [
        { provider: 'catbox', error: 'timeout' },
        { provider: 'imgur', error: 'rate limit' },
        { provider: 'imgbb', error: 'blocked' },
      ];
      vi.mocked(orchestrateUpload).mockRejectedValue(err);
      const hook = mountHook();

      expect(await upload(hook, fileMedia(new File(['x'], 'fail.png', { type: 'image/png' })))).toBeNull();
      expect(window.alert).toHaveBeenCalledWith('upload_failed. upload_failed_all_providers:\n- Catbox: timeout\n- Imgur: rate limit\n- ImgBB: blocked');
      expect(hook().isUploading).toBe(false);
    });
  });
});
