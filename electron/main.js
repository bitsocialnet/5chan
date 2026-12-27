import './log.js';
import { app, BrowserWindow, Menu, MenuItem, Tray, shell, dialog, nativeTheme, nativeImage, ipcMain, clipboard } from 'electron';
import { automateUploadMedia } from './media-upload-automation.js';
import { cancelForgeTurnstileToken, getForgeTurnstileToken } from './forge-turnstile.js';
import { prepareStrippedUploadFile } from './strip-media-metadata.js';
import { downloadAndInstallUpdate } from './app-updater.js';
import { getNodeReachability } from './node-reachability.js';
import isDev from 'electron-is-dev';
import fs from 'fs';
import path from 'path';
import startIpfs, { startIpfsAutoRestart } from './start-ipfs.js';
import { startPkcRpcAutoRestart } from './start-pkc-rpc.js';
import { needsBoardBackup } from './board-upgrade.js';
import { createFakeUserAgent } from './user-agent.js';
import { URL, fileURLToPath } from 'node:url';
import contextMenu from 'electron-context-menu';
import { getPkcDataPath } from './pkc-paths.js';

// Determine __filename and dirname for ESM
const __filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(__filename);

// Load package.json dynamically
const packageJson = JSON.parse(fs.readFileSync(path.join(dirname, '../package.json'), 'utf-8'));

// Enforce GTK 3 on Linux to avoid mixing GTK 4 and GTK 3 in the same process
// which can happen on some distros/desktops and crashes AppImage with:
// "GTK 2/3 symbols detected. Using GTK 2/3 and GTK 4 in the same process is not supported"
if (process.platform === 'linux') {
  try {
    app.commandLine.appendSwitch('gtk-version', '3');
  } catch {
    // ignore – if unsupported, Electron will simply ignore this switch
  }
}

let startIpfsError;
let startIpfsErrorShown = false;
// Before the app is ready the dialog is not a GUI box on Linux (it goes to stderr), so an early error
// waits for the window's ready-to-show.
const showStartIpfsError = () => {
  // only show error once or it spams the user
  if (startIpfsErrorShown || !startIpfsError?.message || !app.isReady()) {
    return;
  }
  startIpfsErrorShown = true;
  dialog.showErrorBox('IPFS warning', startIpfsError.message);
};
startIpfs.onError = (error) => {
  startIpfsError = error;
  showStartIpfsError();
};

// Send the local PKC RPC auth key to the isolated renderer bridge.
const pkcDataPath = getPkcDataPath({ isDev, projectRoot: path.join(dirname, '..') });
const pkcRpcAuthKey = fs.readFileSync(path.join(pkcDataPath, 'auth-key'), 'utf8');
ipcMain.on('get-pkc-rpc-auth-key', (event) => event.reply('pkc-rpc-auth-key', pkcRpcAuthKey));

// use common user agent instead of electron so img, video, audio, iframe elements don't get blocked
// https://www.whatismybrowser.com/guides/the-latest-version/chrome
// https://www.whatismybrowser.com/guides/the-latest-user-agent/chrome
// NOTE: eventually should probably fake sec-ch-ua header as well
const fakeUserAgent = createFakeUserAgent();
const realUserAgent = `5chan/${packageJson.version}`;
const MAX_GENERATED_UPLOAD_BYTES = 20 * 1024 * 1024;
const SAFE_GENERATED_UPLOAD_NAME_RE = /[^a-zA-Z0-9._-]/g;

const sanitizeGeneratedUploadFileName = (fileName) => {
  const basename = path.basename(typeof fileName === 'string' && fileName ? fileName : 'tegaki.png').replace(/\.\./g, '');
  const sanitized = basename.replace(SAFE_GENERATED_UPLOAD_NAME_RE, '_').trim();
  return sanitized && sanitized.length <= 255 ? sanitized : 'tegaki.png';
};

const writeGeneratedUploadFile = async ({ fileName, bytes }) => {
  if (!Array.isArray(bytes) || bytes.length === 0) {
    throw new Error('Generated upload bytes are required');
  }
  if (bytes.length > MAX_GENERATED_UPLOAD_BYTES) {
    throw new Error('Generated upload is too large');
  }
  if (!bytes.every((byte) => Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
    throw new Error('Generated upload bytes are invalid');
  }
  const buffer = Buffer.from(bytes);
  const safeFileName = sanitizeGeneratedUploadFileName(fileName);
  const tempDir = await fs.promises.mkdtemp(path.join(app.getPath('temp'), '5chan-upload-'));
  const filePath = path.join(tempDir, safeFileName);
  await fs.promises.writeFile(filePath, buffer);
  return { tempDir, filePath };
};

// add right click menu
contextMenu({
  // prepend custom buttons to top
  prepend: (defaultActions, parameters, browserWindow) => [
    {
      label: 'Back',
      visible: parameters.mediaType === 'none',
      enabled: browserWindow?.webContents?.canGoBack(),
      click: () => browserWindow?.webContents?.goBack(),
    },
    {
      label: 'Forward',
      visible: parameters.mediaType === 'none',
      enabled: browserWindow?.webContents?.canGoForward(),
      click: () => browserWindow?.webContents?.goForward(),
    },
    {
      label: 'Reload',
      visible: parameters.mediaType === 'none',
      click: () => browserWindow?.webContents?.reload(),
    },
  ],
  showLookUpSelection: false,
  showCopyImage: true,
  showCopyImageAddress: true,
  showSaveImageAs: true,
  showSaveLinkAs: true,
  showInspectElement: true,
  showServices: false,
  showSearchWithGoogle: false,
});

// Module-level so the application menu, set up once, acts on the window that is open now.
// On macOS the window can be closed and re-created from the dock while the app keeps running.
let mainWindow = null;

const createMainWindow = () => {
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 600,
    show: false,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#000000' : '#ffffff',
    webPreferences: {
      webSecurity: true, // must be true or iframe embeds like youtube can do remote code execution
      nodeIntegration: false,
      contextIsolation: true,
      devTools: true, // TODO: change to isDev when no bugs left
      preload: path.join(dirname, '../build/electron/preload.cjs'),
    },
  });

  // set fake user agent
  mainWindow.webContents.userAgent = fakeUserAgent;

  // set custom user agent and other headers for window.fetch requests to prevent origin errors
  mainWindow.webContents.session.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
    const isIframe = !!details.frame?.parent;
    // if not a fetch request (or fetch request is from within iframe), do nothing, filtering webRequest by types doesn't seem to work
    if (details.resourceType !== 'xhr' || isIframe) {
      return callback({ requestHeaders: details.requestHeaders });
    }
    // add privacy
    details.requestHeaders['User-Agent'] = realUserAgent;
    details.requestHeaders['sec-ch-ua'] = undefined;
    details.requestHeaders['sec-ch-ua-platform'] = undefined;
    details.requestHeaders['sec-ch-ua-mobile'] = undefined;
    details.requestHeaders['Sec-Fetch-Dest'] = undefined;
    details.requestHeaders['Sec-Fetch-Mode'] = undefined;
    details.requestHeaders['Sec-Fetch-Site'] = undefined;
    // prevent origin errors
    details.requestHeaders['Origin'] = undefined;
    callback({ requestHeaders: details.requestHeaders });
  });

  // fix cors errors for window.fetch. must not be enabled for iframe or can cause remote code execution
  mainWindow.webContents.session.webRequest.onHeadersReceived({ urls: ['*://*/*'] }, (details, callback) => {
    const isIframe = !!details.frame?.parent;
    // if not a fetch request (or fetch request is from within iframe), do nothing, filtering webRequest by types doesn't seem to work
    if (details.resourceType !== 'xhr' || isIframe) {
      return callback({ responseHeaders: details.responseHeaders });
    }
    // must delete lower case headers or both '*, *' could get added
    delete details.responseHeaders['access-control-allow-origin'];
    delete details.responseHeaders['access-control-allow-headers'];
    delete details.responseHeaders['access-control-allow-methods'];
    delete details.responseHeaders['access-control-expose-headers'];
    details.responseHeaders['Access-Control-Allow-Origin'] = '*';
    details.responseHeaders['Access-Control-Allow-Headers'] = '*';
    details.responseHeaders['Access-Control-Allow-Methods'] = '*';
    details.responseHeaders['Access-Control-Expose-Headers'] = '*';
    callback({ responseHeaders: details.responseHeaders });
  });

  const startURL = isDev ? 'http://localhost:3000' : `file://${path.join(dirname, '../build/index.html')}`;

  mainWindow.loadURL(startURL);

  mainWindow.once('ready-to-show', async () => {
    // make sure back button is disabled on launch
    mainWindow.webContents.clearHistory();

    mainWindow.show();

    if (isDev) {
      mainWindow.openDevTools();
    }

    showStartIpfsError();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // don't open new windows
  mainWindow.webContents.on('new-window', (event, url) => {
    event.preventDefault();
    mainWindow.loadURL(url);
  });

  // open links in external browser
  // do not open links in 5chan or will lead to remote execution
  mainWindow.webContents.on('will-navigate', (e, originalUrl) => {
    if (originalUrl != mainWindow.webContents.getURL()) {
      e.preventDefault();
      try {
        // do not let the user open any url with shell.openExternal
        // or it will lead to remote execution https://benjamin-altpeter.de/shell-openexternal-dangers/

        // only open valid https urls to prevent remote execution
        // will throw if url isn't valid
        const validatedUrl = new URL(originalUrl);
        let serializedUrl = '';

        // make an exception for ipfs stats
        if (validatedUrl.toString() === 'http://localhost:50019/webui/') {
          serializedUrl = validatedUrl.toString();
        } else if (validatedUrl.protocol === 'https:') {
          // open serialized url to prevent remote execution
          serializedUrl = validatedUrl.toString();
        } else {
          throw Error(`can't open url '${originalUrl}', it's not https and not the allowed http exception`);
        }

        shell.openExternal(serializedUrl);
      } catch (e) {
        console.warn(e);
      }
    }
  });

  // open links (with target="_blank") in external browser
  // do not open links in 5chan or will lead to remote execution
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    const originalUrl = url;
    try {
      // do not let the user open any url with shell.openExternal
      // or it will lead to remote execution https://benjamin-altpeter.de/shell-openexternal-dangers/

      // only open valid https urls to prevent remote execution
      // will throw if url isn't valid
      const validatedUrl = new URL(originalUrl);
      let serializedUrl = '';

      // make an exception for ipfs stats
      if (validatedUrl.toString() === 'http://localhost:50019/webui/') {
        serializedUrl = validatedUrl.toString();
      } else if (validatedUrl.protocol === 'https:') {
        // open serialized url to prevent remote execution
        serializedUrl = validatedUrl.toString();
      } else {
        throw Error(`can't open url '${originalUrl}', it's not https and not the allowed http exception`);
      }

      shell.openExternal(serializedUrl);
    } catch (e) {
      console.warn(e);
    }
    return { action: 'deny' };
  });

  // deny permissions like location, notifications, etc https://www.electronjs.org/docs/latest/tutorial/security#5-handle-session-permission-requests-from-remote-content
  mainWindow.webContents.session.setPermissionRequestHandler((webContents, permission, callback) => {
    // deny all permissions
    return callback(false);
  });

  // deny attaching webview https://www.electronjs.org/docs/latest/tutorial/security#12-verify-webview-options-before-creation
  mainWindow.webContents.on('will-attach-webview', (e) => {
    // deny all
    e.preventDefault();
  });

  if (process.platform !== 'darwin') {
    // tray
    const trayIconPath = path.join(dirname, '..', isDev ? 'public' : 'build', 'electron-tray-icon.png');
    const tray = new Tray(trayIconPath);
    tray.setToolTip('5chan');
    const trayMenu = Menu.buildFromTemplate([
      {
        label: 'Open 5chan',
        click: () => {
          mainWindow.show();
        },
      },
      {
        label: 'Quit 5chan',
        click: () => {
          mainWindow.destroy();
          app.quit();
        },
      },
    ]);
    tray.setContextMenu(trayMenu);

    // show/hide on tray right click
    tray.on('right-click', () => {
      if (mainWindow.isVisible()) mainWindow.hide();
      else mainWindow.show();
    });

    // close to tray
    if (!isDev) {
      let isQuiting = false;
      app.on('before-quit', () => {
        isQuiting = true;
      });
      mainWindow.on('close', (event) => {
        if (!isQuiting) {
          event.preventDefault();
          mainWindow.hide();
          event.returnValue = false;
        }
      });
    }
  }
};

// Runs once per app launch: on macOS every window re-creation would otherwise insert another set of items.
const setupApplicationMenu = () => {
  const appMenuBack = new MenuItem({
    label: '←',
    enabled: mainWindow?.webContents?.canGoBack(),
    click: () => mainWindow?.webContents?.goBack(),
  });
  const appMenuForward = new MenuItem({
    label: '→',
    enabled: mainWindow?.webContents?.canGoForward(),
    click: () => mainWindow?.webContents?.goForward(),
  });
  const appMenuReload = new MenuItem({
    label: '⟳',
    role: 'reload',
    click: () => mainWindow?.webContents?.reload(),
  });

  // application menu
  // hide useless electron help menu
  if (process.platform === 'darwin') {
    const appMenu = Menu.getApplicationMenu();
    appMenu.insert(1, appMenuBack);
    appMenu.insert(2, appMenuForward);
    appMenu.insert(3, appMenuReload);
    Menu.setApplicationMenu(appMenu);
  } else {
    // Other platforms
    const originalAppMenuWithoutHelp = Menu.getApplicationMenu()?.items.filter((item) => item.role !== 'help');
    const appMenu = [appMenuBack, appMenuForward, appMenuReload, ...originalAppMenuWithoutHelp];
    Menu.setApplicationMenu(Menu.buildFromTemplate(appMenu));
  }
};

const setDevDockIcon = () => {
  if (process.platform !== 'darwin' || !isDev || !app.dock) {
    return;
  }

  const iconCandidates = [path.join(dirname, '..', 'public', 'icon.icns'), path.join(dirname, '..', 'public', 'icon.png')];
  for (const iconPath of iconCandidates) {
    try {
      const icon = nativeImage.createFromPath(iconPath);
      if (icon.isEmpty()) {
        continue;
      }
      app.dock.setIcon(icon);
      return;
    } catch (error) {
      console.warn(`[Electron Main] Failed to set dock icon from ${iconPath}`, error);
    }
  }

  console.warn(`[Electron Main] Could not load any dock icon (${iconCandidates.join(', ')})`);
};

app.whenReady().then(() => {
  if (needsBoardBackup(pkcDataPath)) {
    const choice = dialog.showMessageBoxSync({
      type: 'warning',
      message: 'Back up your local boards before upgrading',
      detail: `The database upgrade can permanently delete posts, their replies, edits and moderation records. Quit all apps sharing this node and copy the entire folder below to a safe location. Account exports do not include board data.\n\n${pkcDataPath}`,
      buttons: ['Quit to back up', 'I have a backup, continue'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (choice !== 1) return app.quit();
  }
  startIpfsAutoRestart();
  startPkcRpcAutoRestart();

  // Set app name and dock icon for development mode on macOS
  if (process.platform === 'darwin' && isDev) {
    app.setName('5chan');
    setDevDockIcon();
  }

  createMainWindow();
  setupApplicationMenu();

  app.on('activate', () => {
    if (!BrowserWindow.getAllWindows().length) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Handle request to copy text to clipboard
ipcMain.handle('copy-to-clipboard', async (event, text) => {
  try {
    await clipboard.writeText(text);
    return { success: true };
  } catch (error) {
    console.error('[Electron Main] Error copying to clipboard:', error);
    return { success: false, error: error.message };
  }
});

// Whether peers on the internet can dial this app's node, so the UI can warn that browsers cannot load boards it hosts
ipcMain.handle('get-node-reachability', () => getNodeReachability());

// Handle request for platform info
ipcMain.handle('get-platform', async () => {
  return {
    platform: process.platform,
    arch: process.arch,
    version: process.version,
  };
});

// Handle automated media upload (hidden BrowserWindow + CDP). Strict cleanup enforced in automation module.
ipcMain.handle('automate-upload-media', async (event, options) => {
  const { provider, filePath } = options || {};
  if (!provider || typeof filePath !== 'string') {
    throw new Error('automate-upload-media requires { provider, filePath }');
  }

  // Automate against a metadata-stripped temp copy when the file is a
  // strippable image; the user's original file on disk is never modified.
  const prepared = await prepareStrippedUploadFile(filePath);
  try {
    return await automateUploadMedia({ provider, filePath: prepared.filePath });
  } finally {
    if (prepared.tempDir) {
      // Best-effort cleanup: a failed rm must not reject a successful upload.
      await fs.promises.rm(prepared.tempDir, { force: true, recursive: true }).catch(() => {});
    }
  }
});

ipcMain.handle('automate-upload-generated-media', async (event, options) => {
  const { provider, fileName, bytes } = options || {};
  if (!provider) {
    throw new Error('automate-upload-generated-media requires a provider');
  }

  const { tempDir, filePath } = await writeGeneratedUploadFile({ fileName, bytes });
  try {
    return await automateUploadMedia({ provider, filePath });
  } finally {
    // Best-effort cleanup: a failed rm must not reject a successful upload.
    await fs.promises.rm(tempDir, { force: true, recursive: true }).catch(() => {});
  }
});

// Forge Images uploads need a Turnstile token, which Cloudflare will not issue to the file:// renderer.
// Failures resolve as { error }: a rejection reaches the renderer wrapped in Electron's IPC prefix.
ipcMain.on('cancel-forge-turnstile-token', (event, requestId) => {
  cancelForgeTurnstileToken(BrowserWindow.fromWebContents(event.sender), requestId);
});
ipcMain.handle('get-forge-turnstile-token', async (event, sitekey, requestId) => {
  try {
    return { token: await getForgeTurnstileToken({ sitekey, requestId, parent: BrowserWindow.fromWebContents(event.sender) }) };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
});

ipcMain.handle('download-and-install-update', async (event, options) => {
  const { url, fileName } = options || {};
  return downloadAndInstallUpdate({ url, fileName });
});
