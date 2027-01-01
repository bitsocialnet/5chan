// The standard call is navigator.install() (desktop Chrome and Edge 158+). Other Chromium browsers,
// Android included, hand the page a beforeinstallprompt event instead. Safari and Firefox have neither.
// TypeScript's DOM types include none of them.
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<unknown>;
}

let installPrompt: BeforeInstallPromptEvent | null = null;

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  installPrompt = event as BeforeInstallPromptEvent;
});

/**
 * Opens the browser's install dialog. Call it directly from a click handler, which browsers require.
 * Resolves to false when this browser cannot open one, so the visitor has to use its menu.
 */
export async function installWebApp(): Promise<boolean> {
  const { install } = navigator as Navigator & { install?: () => Promise<unknown> };
  try {
    if (install) {
      await install.call(navigator);
      return true;
    }
    if (!installPrompt) return false;
    const offer = installPrompt;
    // Each event opens one dialog; the browser sends another if the app can still be installed.
    installPrompt = null;
    await offer.prompt();
    return true;
  } catch (error) {
    // The visitor closed the dialog.
    return error instanceof DOMException && error.name === 'AbortError';
  }
}
