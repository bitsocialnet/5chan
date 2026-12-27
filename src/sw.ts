/// <reference lib="webworker" />
/* eslint-disable no-restricted-globals */

import { clientsClaim } from 'workbox-core';
import { ExpirationPlugin } from 'workbox-expiration';
import { precacheAndRoute, cleanupOutdatedCaches } from 'workbox-precaching';
import { registerRoute } from 'workbox-routing';
import { CacheFirst, NetworkFirst, StaleWhileRevalidate } from 'workbox-strategies';

declare const self: ServiceWorkerGlobalScope;

const precacheEntries = self.__WB_MANIFEST.filter((entry) => (typeof entry === 'string' ? entry !== 'index.html' : entry.url !== 'index.html'));
const runtimeAssetDestinations = new Set<RequestDestination>(['font', 'image', 'manifest', 'script', 'style']);
const scopeRoot = self.registration.scope.endsWith('/') ? self.registration.scope : `${self.registration.scope}/`;
const scopePath = (path: string) => new URL(path, scopeRoot).pathname;
const apiPath = scopePath('api');
const apiPathPrefix = scopePath('api/');
const internalPathPrefix = scopePath('_(');
// The opt-in reporter is distributed separately under stable filenames.
// Always fetch the current destination, privacy notice and publisher together.
const reportAssets = new Set(['bug-report.js', 'bug-report.css', 'bug-network.js'].map(scopePath));
const runtimeAssetPathPrefixes = ['assets/', 'translations/'].map(scopePath);
const isApiPath = (pathname: string) => pathname === apiPath || pathname.startsWith(apiPathPrefix);

// Precache revisioned assets, but let navigations fetch fresh HTML first.
cleanupOutdatedCaches();
precacheAndRoute(precacheEntries);

registerRoute(
  ({ request, url }) => request.mode === 'navigate' && !isApiPath(url.pathname) && !url.pathname.startsWith(internalPathPrefix),
  new NetworkFirst({
    cacheName: 'html-cache',
    networkTimeoutSeconds: 3,
  }),
);

// Runtime-cache hashed build assets, but only in production. In dev the service worker
// would otherwise serve stale first-party `/src` modules through stale-while-revalidate:
// dev modules have no content hash, so the cached copy keeps being served after edits and
// code changes silently appear not to take effect. Production assets are content-hashed,
// so caching them stays safe.
if (import.meta.env.PROD) {
  // Content hashes make visited banners immutable. Keep their cache separate and
  // bounded so browsing boards neither revalidates images nor displaces app code.
  registerRoute(
    ({ url }) => url.origin === self.location.origin && url.pathname.startsWith(scopePath('assets/banners/')) && /\.[a-f0-9]{12}\.(jpg|png|gif)$/.test(url.pathname),
    new CacheFirst({
      cacheName: 'banners-v1',
      plugins: [new ExpirationPlugin({ maxEntries: 40, maxAgeSeconds: 60 * 60 * 24 * 30, purgeOnQuotaError: true })],
    }),
  );

  registerRoute(
    ({ request, url }) =>
      url.origin === self.location.origin &&
      !reportAssets.has(url.pathname) &&
      (runtimeAssetDestinations.has(request.destination) || runtimeAssetPathPrefixes.some((prefix) => url.pathname.startsWith(prefix))),
    new StaleWhileRevalidate({
      cacheName: 'runtime-static-assets',
      plugins: [
        new ExpirationPlugin({
          maxEntries: 200,
          maxAgeSeconds: 60 * 60 * 24 * 30,
          purgeOnQuotaError: true,
        }),
      ],
    }),
  );
}

// Standard SW lifecycle methods
self.skipWaiting();
clientsClaim();
