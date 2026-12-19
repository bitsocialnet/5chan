import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import { resolve } from 'path';
import { readdirSync, readFileSync } from 'fs';
import { createHash } from 'crypto';
import { execFileSync } from 'child_process';
import { VitePWA } from 'vite-plugin-pwa';
import { APP_PRELOAD_ATTRIBUTE, dynamicEntryPreloadPlugin } from './scripts/vite-app-preload.mjs';
import { staticShellPlugin } from './scripts/vite-static-shell.mjs';
import { DIRECTORY_DATA_CHUNK_NAME, DIRECTORY_DATA_MODULE_PATTERN } from './scripts/load-perf/directory-data.mjs';
import { statsProviderPrefetchPlugin } from './scripts/vite-stats-provider-prefetch.mjs';
import { translationPrefetchPlugin } from './scripts/vite-translation-prefetch.mjs';
import { checkBanners } from './scripts/banners.mjs';
import { getStatsProviderUrl, PURE_P2P_STATS_STORAGE_KEY, STATS_PROVIDER_DOWNLOAD_TIMEOUT_MS, STATS_PROVIDERS } from './src/lib/stats-providers.ts';
import {
  DEFAULT_INTERFACE_LANGUAGE,
  INTERFACE_LANGUAGE_STORAGE_KEY,
  INTERFACE_TRANSLATIONS_LOAD_PATH,
  INTERFACE_TRANSLATIONS_NAMESPACE,
  SUPPORTED_INTERFACE_LANGUAGES,
} from './src/lib/constants.ts';

const { version: packageVersion } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const appVersion = `${process.env.VITE_APP_VERSION || packageVersion}`.trim() || packageVersion;
process.env.VITE_APP_VERSION = appVersion;
const releaseTag = `v${appVersion.replace(/^v/i, '').split('-')[0]}`;
const publicBase = process.env.PUBLIC_URL || '/';
const isProfilingBuild = process.env.REACT_PERF_PROFILE === '1';
const buildOutDir = isProfilingBuild ? 'build-profile' : 'build';
const basePathPrefix = (() => {
  const pathname = new URL(publicBase, 'https://example.invalid/').pathname;
  return pathname === '/' ? '' : pathname.replace(/^\/+|\/+$/g, '');
})();
const devServerHmr = (() => {
  if (!process.env.PORTLESS_URL) {
    return { overlay: false };
  }

  try {
    const url = new URL(process.env.PORTLESS_URL);
    const isHttps = url.protocol === 'https:';

    return {
      overlay: false,
      protocol: isHttps ? 'wss' : 'ws',
      host: url.hostname,
      clientPort: Number(url.port || (isHttps ? 443 : 80)),
    };
  } catch {
    return { overlay: false };
  }
})();
const neverPrecacheUrls = new Set(['index.html', 'version.json']);
const vitePwaManagedAssetUrls = new Set([
  'manifest.webmanifest',
  'favicon.ico',
  'favicon-404.ico',
  'favicon2.ico',
  'robots.txt',
  'apple-touch-icon.png',
  'manifest-icon-192x192.png',
  'manifest-icon-512x512.png',
]);
const baselineAppShellUrls = new Set([
  'registerSW.js',
  'manifest.json',
  'manifest.webmanifest',
  'favicon.ico',
  'favicon-404.ico',
  'favicon2.ico',
  'robots.txt',
  'apple-touch-icon.png',
  'manifest-icon-192x192.png',
  'manifest-icon-512x512.png',
]);
const ruffleRuntimeDirectory = new URL('./node_modules/@ruffle-rs/ruffle/', import.meta.url);
const ruffleRuntimeFilePattern = /^(?:ruffle\.js|core\.ruffle\.[\da-f]+\.js|[\da-f]+\.wasm)$/;
const mathjaxFontDirectory = new URL('./node_modules/mathjax-full/es5/output/chtml/fonts/woff-v2/', import.meta.url);
const mathjaxFontFilePattern = /^MathJax_[\w-]+\.woff$/;

function readGitRef(args) {
  try {
    return execFileSync('git', args, {
      cwd: new URL('.', import.meta.url),
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
  } catch {
    return '';
  }
}

function firstNonEmpty(...values) {
  return values.map((value) => `${value || ''}`.trim()).find(Boolean) || '';
}

function normalizeCommitRef(ref) {
  return `${ref || ''}`.trim().toLowerCase();
}

function isSameCommitRef(left, right) {
  const normalizedLeft = normalizeCommitRef(left);
  const normalizedRight = normalizeCommitRef(right);

  if (!normalizedLeft || !normalizedRight) {
    return false;
  }

  return normalizedLeft === normalizedRight || normalizedLeft.startsWith(normalizedRight) || normalizedRight.startsWith(normalizedLeft);
}

function readRemoteTagCommitRef(tagName) {
  const tagRef = `refs/tags/${tagName}`;
  const output = readGitRef(['ls-remote', '--tags', 'origin', tagRef, `${tagRef}^{}`]);
  const lines = output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const releaseLine = lines.find((line) => line.endsWith(`${tagRef}^{}`)) || lines.find((line) => line.endsWith(tagRef)) || '';

  return releaseLine.split(/\s+/)[0] || '';
}

function resolveBuildCommitRef() {
  return firstNonEmpty(process.env.VITE_COMMIT_REF, process.env.VERCEL_GIT_COMMIT_SHA, process.env.GITHUB_SHA, process.env.COMMIT_REF, readGitRef(['rev-parse', 'HEAD']));
}

function resolveReleaseCommitRef() {
  const configuredReleaseCommitRef = firstNonEmpty(process.env.VITE_LATEST_RELEASE_COMMIT_REF, process.env.LATEST_RELEASE_COMMIT_REF);

  if (configuredReleaseCommitRef) {
    return configuredReleaseCommitRef;
  }

  if (process.env.GITHUB_REF_NAME === releaseTag) {
    return resolveBuildCommitRef();
  }

  const localReleaseCommitRef = readGitRef(['rev-list', '-n', '1', releaseTag]);

  return localReleaseCommitRef || readRemoteTagCommitRef(releaseTag);
}

const buildCommitRef = resolveBuildCommitRef();
const releaseCommitRef = resolveReleaseCommitRef();
const displayCommitRef = buildCommitRef && !isSameCommitRef(buildCommitRef, releaseCommitRef) ? buildCommitRef : '';

function normalizePrecacheUrl(url) {
  const normalizedUrl = url.split('?')[0].replace(/^[./]+/, '');

  if (basePathPrefix && normalizedUrl.startsWith(`${basePathPrefix}/`)) {
    return normalizedUrl.slice(basePathPrefix.length + 1);
  }

  return normalizedUrl;
}

function collectIndexAssetUrls() {
  // The app graph preload tags are fetched by the page itself; keep the precache scoped to the entry shell.
  const indexHtml = readFileSync(new URL(`./${buildOutDir}/index.html`, import.meta.url), 'utf8').replace(
    new RegExp(`<link\\b[^>]*\\s${APP_PRELOAD_ATTRIBUTE}\\b[^>]*>`, 'g'),
    '',
  );
  const urls = new Set(baselineAppShellUrls);
  const assetAttributePattern = /\b(?:href|src)=["'](?:\.\/|\/)?([^"']+\.(?:css|ico|js|json|png|webmanifest))(?:\?[^"']*)?["']/g;

  for (const match of indexHtml.matchAll(assetAttributePattern)) {
    urls.add(normalizePrecacheUrl(match[1]));
  }

  return urls;
}

function keepAppShellPrecacheOnly(manifestEntries) {
  const appShellUrls = collectIndexAssetUrls();
  const manifest = manifestEntries.filter((entry) => {
    const normalizedUrl = normalizePrecacheUrl(entry.url);

    if (neverPrecacheUrls.has(normalizedUrl)) {
      return false;
    }

    if (vitePwaManagedAssetUrls.has(normalizedUrl)) {
      return false;
    }

    return appShellUrls.has(normalizedUrl);
  });

  return { manifest };
}

function appVersionMetadataPlugin() {
  const payload = `${JSON.stringify({
    version: appVersion,
    commitRef: buildCommitRef || undefined,
    releaseCommitRef: releaseCommitRef || undefined,
  })}\n`;

  return {
    name: 'fivechan-version-metadata',
    configureServer(server) {
      server.middlewares.use('/version.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        res.end(payload);
      });
    },
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'version.json',
        source: payload,
      });
    },
  };
}

function getRuffleRuntimeFileNames() {
  return readdirSync(ruffleRuntimeDirectory).filter((fileName) => ruffleRuntimeFilePattern.test(fileName));
}

function getRuffleRuntimeContentType(fileName) {
  return fileName.endsWith('.wasm') ? 'application/wasm' : 'application/javascript; charset=utf-8';
}

function ruffleRuntimeAssetsPlugin() {
  return {
    name: 'fivechan-ruffle-runtime-assets',
    configureServer(server) {
      server.middlewares.use('/ruffle/', (req, res, next) => {
        const fileName = new URL(req.url || '', 'https://example.invalid/').pathname.split('/').pop() || '';

        if (!ruffleRuntimeFilePattern.test(fileName)) {
          next();
          return;
        }

        try {
          const source = readFileSync(new URL(fileName, ruffleRuntimeDirectory));
          res.setHeader('Content-Type', getRuffleRuntimeContentType(fileName));
          res.setHeader('Cache-Control', 'no-cache');
          res.end(source);
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      for (const fileName of getRuffleRuntimeFileNames()) {
        this.emitFile({
          type: 'asset',
          fileName: `ruffle/${fileName}`,
          source: readFileSync(new URL(fileName, ruffleRuntimeDirectory)),
        });
      }
    },
  };
}

// MathJax's CHTML output loads its TeX web fonts from <base>/mathjax/woff-v2/ (see
// src/lib/mathjax/mathjax-config.ts). Like the Ruffle runtime, the fonts are served straight
// from node_modules in dev and emitted into the build output, so nothing is committed to git.
function getMathjaxFontFileNames() {
  return readdirSync(mathjaxFontDirectory).filter((fileName) => mathjaxFontFilePattern.test(fileName));
}

function mathjaxFontAssetsPlugin() {
  return {
    name: 'fivechan-mathjax-font-assets',
    configureServer(server) {
      server.middlewares.use('/mathjax/woff-v2/', (req, res, next) => {
        const fileName = new URL(req.url || '', 'https://example.invalid/').pathname.split('/').pop() || '';

        if (!mathjaxFontFilePattern.test(fileName)) {
          next();
          return;
        }

        try {
          const source = readFileSync(new URL(fileName, mathjaxFontDirectory));
          res.setHeader('Content-Type', 'font/woff');
          res.setHeader('Cache-Control', 'no-cache');
          res.end(source);
        } catch {
          next();
        }
      });
    },
    generateBundle() {
      for (const fileName of getMathjaxFontFileNames()) {
        this.emitFile({
          type: 'asset',
          fileName: `mathjax/woff-v2/${fileName}`,
          source: readFileSync(new URL(fileName, mathjaxFontDirectory)),
        });
      }
    },
  };
}

function getVercelContentSecurityPolicy() {
  const vercelConfig = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'));
  const cspHeader = vercelConfig.headers
    ?.flatMap((entry) => entry.headers || [])
    .find((header) => typeof header.key === 'string' && header.key.toLowerCase() === 'content-security-policy');

  if (typeof cspHeader?.value !== 'string') {
    throw new Error('vercel.json is missing a Content-Security-Policy header.');
  }

  return cspHeader.value;
}

function getInlineScriptHashes(indexHtml) {
  const scriptPattern = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  const hashes = [];

  for (const [, attributes, source] of indexHtml.matchAll(scriptPattern)) {
    // JSON data blocks are never executed, so CSP does not apply to them.
    const type = attributes.match(/(?:^|\s)type\s*=\s*["']?([^"'\s>]+)/i)?.[1];
    if (/\bsrc\s*=/i.test(attributes) || source.trim().length === 0 || /^application\/(?:ld\+)?json$/i.test(type ?? '')) {
      continue;
    }

    hashes.push(`sha256-${createHash('sha256').update(source).digest('base64')}`);
  }

  return [...new Set(hashes)];
}

// The sandboxed SWF frame (src/components/comment-media/ruffle-player-frame.ts) runs these inline,
// and as a srcdoc document it inherits the page's CSP.
function getRuffleFrameScriptHashes() {
  const ruffleDirectory = new URL(`./${buildOutDir}/ruffle/`, import.meta.url);

  return readdirSync(ruffleDirectory)
    .filter((fileName) => /^(?:sandbox-frame|ruffle|core\.ruffle\.[\da-f]+)\.js$/.test(fileName))
    .map(
      (fileName) =>
        `sha256-${createHash('sha256')
          .update(readFileSync(new URL(fileName, ruffleDirectory)))
          .digest('base64')}`,
    );
}

function verifyVercelCspHashesPlugin() {
  return {
    name: 'fivechan-verify-vercel-csp-hashes',
    apply: 'build',
    enforce: 'post',
    closeBundle() {
      const indexHtml = readFileSync(new URL(`./${buildOutDir}/index.html`, import.meta.url), 'utf8');
      const contentSecurityPolicy = getVercelContentSecurityPolicy();
      const missingHashes = [...getInlineScriptHashes(indexHtml), ...getRuffleFrameScriptHashes()].filter(
        (hash) => !contentSecurityPolicy.includes(`'${hash}'`) && !contentSecurityPolicy.includes(hash),
      );

      if (missingHashes.length > 0) {
        const plural = missingHashes.length === 1 ? '' : 'es';

        throw new Error(`vercel.json Content-Security-Policy is missing inline script hash${plural}: ${missingHashes.join(', ')}`);
      }
    },
  };
}

export default defineConfig({
  plugins: [
    { name: 'check-banners', apply: 'build', buildStart: checkBanners },
    appVersionMetadataPlugin(),
    ruffleRuntimeAssetsPlugin(),
    mathjaxFontAssetsPlugin(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    dynamicEntryPreloadPlugin(),
    statsProviderPrefetchPlugin({
      // The Stats box's small document first, so it is not queued behind the threads.
      urls: [getStatsProviderUrl(STATS_PROVIDERS[0], 'stats'), getStatsProviderUrl(STATS_PROVIDERS[0], 'boards')],
      timeoutMs: STATS_PROVIDER_DOWNLOAD_TIMEOUT_MS,
      pureP2PStorageKey: PURE_P2P_STATS_STORAGE_KEY,
    }),
    translationPrefetchPlugin({
      storageKey: INTERFACE_LANGUAGE_STORAGE_KEY,
      defaultLanguage: DEFAULT_INTERFACE_LANGUAGE,
      languages: SUPPORTED_INTERFACE_LANGUAGES,
      loadPath: INTERFACE_TRANSLATIONS_LOAD_PATH,
      namespace: INTERFACE_TRANSLATIONS_NAMESPACE,
    }),
    staticShellPlugin({ preloadAttribute: APP_PRELOAD_ATTRIBUTE }),
    VitePWA({
      disable: isProfilingBuild,
      registerType: 'autoUpdate',
      // registerSW.js only registers on window load; a parser-blocking tag would hold the static
      // first frame in <body> behind every startup download.
      injectRegister: 'script-defer',
      strategies: 'injectManifest',
      injectManifest: {
        maximumFileSizeToCacheInBytes: 20000000,
        globPatterns: ['**/*.{css,html,ico,js,json,png,webmanifest}'],
        manifestTransforms: [keepAppShellPrecacheOnly],
      },
      srcDir: 'src',
      filename: 'sw.ts',
      includeAssets: ['favicon.ico', 'favicon-404.ico', 'favicon2.ico', 'robots.txt', 'apple-touch-icon.png'],
      manifest: {
        name: '5chan',
        short_name: '5chan',
        description: 'A decentralized imageboard with no global admins',
        theme_color: '#ffffff',
        background_color: '#ffffee',
        display: 'standalone',
        icons: [
          {
            src: 'manifest-icon-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'manifest-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
          },
          {
            src: 'manifest-icon-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        clientsClaim: true,
        skipWaiting: true,
        cleanupOutdatedCaches: true,
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api/, /^\/_\(.*\)/],
        maximumFileSizeToCacheInBytes: 6000000,
        runtimeCaching: [
          // PNG caching
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.png'),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'images',
              expiration: {
                maxEntries: 50,
              },
            },
          },
          // Add additional asset caching
          {
            urlPattern: /\.(?:js|css|woff2?|svg|gif|jpg|jpeg)$/,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'assets-cache',
              expiration: {
                maxEntries: 100,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
            },
          },
          // Google Fonts caching
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 365 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'google-fonts-webfonts',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 365 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
    }),
    verifyVercelCspHashesPlugin(),
  ],
  resolve: {
    alias: {
      ...(isProfilingBuild ? { 'react-dom/client': 'react-dom/profiling' } : {}),
      '@': resolve(__dirname, 'src'),
      // bitsocial-react-hooks imports zustand/shallow's deprecated default export and
      // passes it as a store equality fn, so its console.warn fires on every comparator
      // call (~1000/s while feeds stream). Redirect to an unwrapped re-export.
      'zustand/shallow': resolve(__dirname, 'src/lib/zustand-shallow-shim.ts'),
      'node-fetch': 'isomorphic-fetch',
      assert: 'assert',
      stream: 'stream-browserify',
      crypto: 'crypto-browserify',
      buffer: 'buffer',
      events: 'events',
      process: 'process',
      'node:buffer': 'buffer',
      'node:crypto': 'crypto-browserify',
      'node:events': 'events',
      'node:process': 'process',
      'node:stream': 'stream-browserify',
      'node:util': 'util/',
      'util/': 'util/',
      util: 'util/',
    },
  },
  server: {
    port: 3000,
    open: process.env.REACT_PERF_RUN === '1' || process.env.PORTLESS_URL ? false : true,
    watch: {
      usePolling: true,
    },
    hmr: devServerHmr,
  },
  build: {
    // Use 'build' to match what electron/main.js expects (../build/index.html)
    outDir: buildOutDir,
    emptyOutDir: true,
    sourcemap: isProfilingBuild || process.env.GENERATE_SOURCEMAP === 'true',
    ...(isProfilingBuild ? { minify: false } : {}),
    target: process.env.ELECTRON ? 'electron-renderer' : 'esnext',
    rollupOptions: {
      output: {
        codeSplitting: {
          // A group also takes the dependencies of the modules it matches, so React would land in
          // whichever library group reached it first (floating-ui, which every route then had to
          // load at startup). The vendor group goes first and keeps React for itself.
          groups: [
            {
              name: 'vendor',
              test: /[\\/]node_modules[\\/](react|react-dom|react-router-dom|react-i18next|i18next|i18next-browser-languagedetector|i18next-http-backend)[\\/]/,
              priority: 1,
            },
            { name: 'spring-gesture', test: /[\\/]node_modules[\\/](@react-spring|@use-gesture)[\\/]/ },
            { name: 'markdown', test: /[\\/]node_modules[\\/](react-markdown|remark-|rehype-|unified|micromark|mdast|hast|unist)[\\/]/ },
            { name: 'virtuoso', test: /[\\/]node_modules[\\/](react-virtuoso)[\\/]/ },
            { name: 'mathjax', test: /[\\/]node_modules[\\/](mathjax-full|mj-context-menu)[\\/]/ },
            { name: 'floating-ui', test: /[\\/]node_modules[\\/](@floating-ui)[\\/]/ },
            // The directory data synced from bitsocialnet/lists, so perf:startup-bytes measures it apart from the code.
            { name: DIRECTORY_DATA_CHUNK_NAME, test: DIRECTORY_DATA_MODULE_PATTERN },
            // Popular Threads shares the hooks and catalog media with board routes. Keep those startup
            // imports together even when the hooks package changes its signer modules.
            { name: 'popular-threads', test: /[\\/]src[\\/]views[\\/]home[\\/]popular-threads-box[\\/]popular-threads-box\.tsx$/ },
          ],
        },
      },
    },
  },
  base: publicBase,
  optimizeDeps: {
    // Scan only the app entry; the default **/*.html glob also crawls ignored Electron packages in out/
    // and Android fixtures, and one unresolved import there disables pre-bundling for the whole session.
    entries: ['index.html'],
    include: [
      'ethers',
      'assert',
      'buffer',
      'process',
      'util',
      'stream-browserify',
      'isomorphic-fetch',
      'workbox-core',
      'workbox-precaching',
      // The lazy MathJax chunk (src/lib/mathjax/mathjax-setup.ts): pre-bundle so the first
      // equation does not trigger a mid-session "optimized dependencies changed" full reload.
      'mathjax-full/components/src/startup/lib/startup.js',
      'mathjax-full/components/src/core/core.js',
      'mathjax-full/components/src/input/tex-base/tex-base.js',
      'mathjax-full/components/src/input/tex/extensions/ams/ams.js',
      'mathjax-full/components/src/input/tex/extensions/configmacros/configmacros.js',
      'mathjax-full/components/src/input/tex/extensions/noerrors/noerrors.js',
      'mathjax-full/components/src/input/tex/extensions/noundefined/noundefined.js',
      'mathjax-full/components/src/output/chtml/chtml.js',
      'mathjax-full/components/src/output/chtml/fonts/tex/tex.js',
      'mathjax-full/components/src/ui/safe/safe.js',
      'mathjax-full/components/src/ui/menu/menu.js',
      'mathjax-full/components/src/a11y/assistive-mml/assistive-mml.js',
      'mathjax-full/components/src/startup/startup.js',
    ],
  },
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
    'import.meta.env.VITE_COMMIT_REF': JSON.stringify(displayCommitRef),
    'process.version': JSON.stringify(''),
    global: 'globalThis',
    __dirname: '""',
  },
});
