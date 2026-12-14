/**
 * Forge Images (forgeimg.net) endpoints and Turnstile sitekey.
 *
 * Production values are the defaults. Dev builds can point at a local Forge
 * Images backend with these Vite env vars:
 * - VITE_FORGE_IMAGES_API_ORIGIN: upload API origin, e.g. http://127.0.0.1:3917
 * - VITE_FORGE_IMAGES_MEDIA_ORIGIN: media serve origin, e.g. http://127.0.0.1:3917/dev/media
 * - VITE_FORGE_IMAGES_TURNSTILE_SITEKEY: Turnstile sitekey, e.g. Cloudflare's
 *   always-pass invisible test key 1x00000000000000000000BB
 */

/** Public Turnstile sitekey of the Forge Images widget. */
const TURNSTILE_SITEKEY = '0x4AAAAAAFScwbbNFZtx0XVP';

/**
 * The 5chan hostnames on that widget's Cloudflare hostname list (subdomains included, as
 * Turnstile allows). Turnstile refuses a token anywhere else with error 110200, so the web
 * app offers Forge Images only on these: 5chan.app and its mirrors, and local development.
 * Adding a mirror means adding it to the widget in Cloudflare (10 hostnames at most on the
 * free plan) and here.
 */
const TURNSTILE_HOSTNAMES = ['5chan.app', '5chan.cc', '5channel.org', '5chan.eth.limo', '5chan.bso.limo', 'localhost'] as const;

const readEnv = (value: string | undefined, fallback: string): string => {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || fallback;
};

const readOrigin = (value: string | undefined, fallback: string): string => readEnv(value, fallback).replace(/\/+$/, '');

export const FORGE_IMAGES_API_ORIGIN = readOrigin(import.meta.env.VITE_FORGE_IMAGES_API_ORIGIN, 'https://img-api.bitsocialforge.com');

export const FORGE_IMAGES_MEDIA_ORIGIN = readOrigin(import.meta.env.VITE_FORGE_IMAGES_MEDIA_ORIGIN, 'https://forgeimg.net');

export const FORGE_IMAGES_TURNSTILE_SITEKEY = readEnv(import.meta.env.VITE_FORGE_IMAGES_TURNSTILE_SITEKEY, TURNSTILE_SITEKEY);

/**
 * Whether Forge Images' Turnstile widget works on this web hostname. A build with its own
 * sitekey (VITE_FORGE_IMAGES_TURNSTILE_SITEKEY) brings its own hostname list, so it is not checked.
 */
export function isForgeImagesHostname(hostname: string): boolean {
  if (FORGE_IMAGES_TURNSTILE_SITEKEY !== TURNSTILE_SITEKEY) return true;
  const host = hostname.toLowerCase().replace(/\.$/, '');
  return TURNSTILE_HOSTNAMES.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
}
