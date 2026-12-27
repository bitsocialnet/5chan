import { expect, it, vi } from 'vitest';

const registerRoute = vi.hoisted(() => vi.fn());
vi.mock('workbox-core', () => ({ clientsClaim: vi.fn() }));
vi.mock('workbox-precaching', () => ({ precacheAndRoute: vi.fn(), cleanupOutdatedCaches: vi.fn() }));
vi.mock('workbox-routing', () => ({ registerRoute }));
vi.mock('workbox-expiration', () => ({ ExpirationPlugin: class {} }));
vi.mock('workbox-strategies', () => ({ CacheFirst: class {}, NetworkFirst: class {}, StaleWhileRevalidate: class {} }));

it('keeps the fixed-name report assets out of the stale cache under a nested scope', async () => {
  const scope = 'https://example.org/ipfs/site/';
  vi.stubGlobal('self', { registration: { scope }, location: new URL(scope), __WB_MANIFEST: [], skipWaiting: vi.fn() });
  vi.stubEnv('PROD', true);
  try {
    await import('../sw');
    const cached = (file: string, destination: RequestDestination) =>
      registerRoute.mock.calls.some(([matches]) => matches({ url: new URL(file, scope), request: { destination } }));
    expect(cached('assets/chunk-123.js', 'script')).toBe(true);
    expect(cached('bug-report.js', 'script')).toBe(false);
    expect(cached('bug-network.js', 'script')).toBe(false);
    expect(cached('bug-report.css', 'style')).toBe(false);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  }
});
