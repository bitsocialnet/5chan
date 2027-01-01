import PKC, { createAnchorIpnsRecord } from '@pkcprotocol/pkc-js';
import { FORGE_BOARD_PAGES } from '../data/board-defaults';
import { getTurnstileToken } from './utils/turnstile-utils';

/**
 * Board hosting on Forge RPC, for creating a board when no node is connected,
 * and for editing the settings of a board Forge hosts (only the hosting node
 * has them).
 *
 * Forge only creates and runs the board. The account keeps browsing and
 * posting over its own P2P client, and it keeps the board's anchor key: 5chan
 * generates the key, saves it in the account, and signs the anchor record
 * itself, so Forge never holds it.
 *
 * Off unless VITE_FORGE_RPC_URL names a Forge RPC websocket, e.g.
 * ws://127.0.0.1:9876.
 */

export type ForgePkc = Awaited<ReturnType<typeof PKC>>;
type ForgeRpcSettings = NonNullable<ForgePkc['clients']['pkcRpcClients'][string]['settings']>;

/** `created` is set once Forge has created the board. The key is saved before that, and kept when creating fails. */
export type ForgeHostedBoard = { forgeRpcUrl: string; anchorPrivateKey: string; createdAt: number; created?: boolean };

/** Kept on the account, so account export backs up the anchor keys. */
export type ForgeHosting = { authKeys: Record<string, string>; boards: Record<string, ForgeHostedBoard> };

// A credential or link proof must only travel to an unambiguous, secure origin.
const normalizeForgeRpcUrl = (value: string) => {
  const url = new URL(value.trim());
  const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
  if ((url.protocol !== 'wss:' && !(url.protocol === 'ws:' && loopback)) || url.username || url.password || url.search || url.hash || !/^\/*$/.test(url.pathname)) {
    throw new Error('Invalid Forge RPC URL');
  }
  return url.origin;
};

export const getForgeRpcUrl = (): string | undefined => {
  const configured = import.meta.env.VITE_FORGE_RPC_URL?.trim();
  if (!configured) return undefined;
  try {
    return normalizeForgeRpcUrl(configured);
  } catch {
    return undefined;
  }
};

export const readForgeHosting = (account: object | undefined): ForgeHosting => {
  const stored = account && 'forgeHosting' in account ? (account.forgeHosting as Partial<ForgeHosting> | undefined) : undefined;
  return { authKeys: stored?.authKeys ?? {}, boards: stored?.boards ?? {} };
};

/** The text Forge's /auth/key-credential expects the account key to sign. */
export const forgeCredentialMessage = (service: string, challenge: string) => `forge-rpc-credential-v1\nservice: ${service}\nchallenge: ${challenge}`;

/** The text Forge's dashboard expects the account key to sign to link this account there. */
export const forgeLinkMessage = (service: string, challenge: string) => `forge-rpc-link-v1\nservice: ${service}\nchallenge: ${challenge}`;

/** The HTTP origin of a Forge RPC websocket URL, which the signed message names. */
export const getForgeHttpOrigin = (forgeRpcUrl: string) => normalizeForgeRpcUrl(forgeRpcUrl).replace(/^ws/, 'http');

const base64ToBytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
const bytesToBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));

/** Use the same signer as 5chan's tripcodes, including in browsers without WebCrypto Ed25519. */
const signWithAccountKey = async (privateKeyBase64: string, message: string) => {
  const seed = base64ToBytes(privateKeyBase64);
  if (seed.length !== 32) throw new Error('account key is not an ed25519 key');
  const { ed25519 } = await import('@noble/curves/ed25519.js');
  return { publicKey: bytesToBase64(ed25519.getPublicKey(seed)), signature: bytesToBase64(ed25519.sign(new TextEncoder().encode(message), seed)) };
};

const readJsonObject = async (response: Response): Promise<Record<string, unknown>> => {
  const json: unknown = await response.json().catch(() => undefined);
  return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
};

/** Forge's refusal of a request. Decide on `code`; the message is Forge's own English sentence. */
export class ForgeRefusalError extends Error {
  readonly code?: string;
  /** With `address_limit`: when the address has room again, in Unix seconds. */
  readonly retryAt?: number;

  constructor(message: string, code?: string, retryAt?: number) {
    super(message);
    this.code = code;
    this.retryAt = retryAt;
  }
}

const postToForge = async (url: string, body?: unknown) => {
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const { error, code, retryAt } = await readJsonObject(response);
    throw new ForgeRefusalError(
      typeof error === 'string' ? error : `Forge answered ${response.status}`,
      typeof code === 'string' ? code : undefined,
      typeof retryAt === 'number' && Number.isFinite(retryAt) ? retryAt : undefined,
    );
  }
  return readJsonObject(response);
};

/** Gets a Forge RPC credential by signing a Forge challenge with the account's pkc key. */
export const requestForgeCredential = async (forgeRpcUrl: string, accountPrivateKey: string) => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  const { challenge } = await postToForge(`${origin}/auth/key-challenge`);
  if (typeof challenge !== 'string') throw new Error('Forge sent no challenge');
  const { publicKey, signature } = await signWithAccountKey(accountPrivateKey, forgeCredentialMessage(origin, challenge));
  const siteKey = import.meta.env.VITE_FORGE_RPC_TURNSTILE_SITEKEY?.trim();
  const getToken = window.electronApi?.getForgeTurnstileToken ?? getTurnstileToken;
  const turnstileToken = siteKey ? await getToken(siteKey) : undefined;
  const { authKey } = await postToForge(`${origin}/auth/key-credential`, { publicKey, challenge, signature, label: '5chan', turnstileToken });
  if (typeof authKey !== 'string') throw new Error('Forge sent no credential');
  return authKey;
};

/**
 * A Forge dashboard URL that links this account's Forge user, and the boards it
 * hosts there, to the dashboard account that opens it, so they can be managed
 * and exported there. The owner confirms in the dashboard; the link works once,
 * for 5 minutes. The proof rides in the URL fragment, which is not sent to servers.
 */
export const createForgeDashboardLink = async (forgeRpcUrl: string, accountPrivateKey: string) => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  const { challenge } = await postToForge(`${origin}/auth/key-challenge`);
  if (typeof challenge !== 'string') throw new Error('Forge sent no challenge');
  const { publicKey, signature } = await signWithAccountKey(accountPrivateKey, forgeLinkMessage(origin, challenge));
  const payload = btoa(JSON.stringify({ publicKey, signature, challenge })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${origin}/dashboard#link-app/${payload}`;
};

const FORGE_CONNECT_TIMEOUT_MS = 20_000;

/** A pkc-js client that talks only to Forge; the account's own client is untouched. */
export const connectToForge = async (forgeRpcUrl: string, authKey: string) => {
  const pkc = await PKC({ pkcRpcClientsOptions: [`${normalizeForgeRpcUrl(forgeRpcUrl)}/${authKey}`] });
  try {
    const rpcClient = Object.values(pkc.clients.pkcRpcClients)[0];
    if (!rpcClient) throw new Error('no Forge RPC client');
    // pkc-js subscribes to the RPC settings on its own; their first arrival shows Forge accepted the connection.
    if (!rpcClient.settings) {
      await new Promise<ForgeRpcSettings>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Forge did not answer')), FORGE_CONNECT_TIMEOUT_MS);
        rpcClient.once('settingschange', (newSettings) => {
          clearTimeout(timer);
          resolve(newSettings);
        });
        pkc.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      });
    }
    // RPC errors can include the authenticated WebSocket URL. Surface only the operation's error.
    pkc.on('error', () => {});
    return { pkc };
  } catch (error) {
    await pkc.destroy().catch(() => {});
    throw new Error(toError(error).message.replaceAll(authKey, '[redacted]'));
  }
};

export class ForgeBoardLimitError extends Error {}

/** pkc-js rejects RPC calls with the plain JSON-RPC error object, not an Error. */
const toError = (error: unknown) => {
  const object = error && typeof error === 'object' ? error : {};
  const data = 'data' in object && object.data && typeof object.data === 'object' ? object.data : {};
  // Forge's top-level message can be just "Permission denied". Its reason gives the board limit.
  if ('requiredPermission' in data && data.requiredPermission === 'maxCommunities') return new ForgeBoardLimitError();
  if ('reason' in data && typeof data.reason === 'string') return new Error(data.reason);
  if (error instanceof Error) return error;
  return new Error('message' in object && typeof object.message === 'string' ? object.message : String(error));
};

/**
 * Creates the board on Forge under the anchor, then signs and hands Forge the
 * anchor record that points at the minter key Forge holds. The caller starts it.
 */
export const hostBoardOnForge = async (pkc: ForgePkc, createOptions: Record<string, unknown>, anchorSigner: { address: string; privateKey: string }) => {
  // Forge refuses node-side thumbnail fetches: on a shared node, any poster's link could make them reach internal addresses.
  const settings = {
    ...(createOptions.settings && typeof createOptions.settings === 'object' ? createOptions.settings : {}),
    fetchThumbnailUrls: false,
    pages: FORGE_BOARD_PAGES,
  };
  // Both directory candidates and independent boards use Forge's 5chan Board Manager.
  const suggested = { ...(createOptions.suggested && typeof createOptions.suggested === 'object' ? createOptions.suggested : {}), uiType: '5chan' };
  const community = await pkc
    .createCommunity({ ...createOptions, suggested, settings, anchor: { publicKey: anchorSigner.address } } as Parameters<ForgePkc['createCommunity']>[0])
    .catch((error: unknown) => Promise.reject(toError(error)));
  const minterAddress = community.signer?.address;
  if (!('publishAnchorRecord' in community) || !minterAddress) throw new Error('Forge did not create a board it hosts');
  try {
    // A new board's first anchor record is sequence 0; prepareAnchorPublish is only for re-publishing.
    await community.publishAnchorRecord(await createAnchorIpnsRecord({ anchorSigner, minterIpnsName: minterAddress, sequence: 0 }));
  } catch (error) {
    // Until its anchor record is published the board is only a claim, and it still counts toward the account's limit.
    await community.delete().catch(() => {});
    throw toError(error);
  }
  return { address: community.address, start: () => community.start().catch((error: unknown) => Promise.reject(toError(error))) };
};

export type ForgeBoard = Awaited<ReturnType<ForgePkc['createCommunity']>>;

/** Opens a board this account owns on Forge, the node that holds its private settings. */
export const openForgeBoard = async (pkc: ForgePkc, address: string): Promise<ForgeBoard> => {
  // The RPC subscription can succeed without delivering its first update.
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      pkc.createCommunity({ address }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Forge did not answer')), FORGE_CONNECT_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    throw toError(error);
  } finally {
    clearTimeout(timer);
  }
};

// The fields board settings edits; settings (challenges included) only reach a client of the hosting node.
const FORGE_BOARD_FIELDS = ['address', 'title', 'description', 'rules', 'roles', 'features', 'suggested', 'flairs', 'settings', 'updatedAt'];

/** A plain copy of the board's fields, so a later update on the client cannot change a copy already rendered. */
export const readForgeBoard = (board: ForgeBoard): Record<string, unknown> =>
  structuredClone(Object.fromEntries(FORGE_BOARD_FIELDS.map((field) => [field, Reflect.get(board, field)])));

export const editForgeBoard = (board: ForgeBoard, communityEdit: Record<string, unknown>) =>
  board.edit(communityEdit as Parameters<ForgeBoard['edit']>[0]).catch((error: unknown) => Promise.reject(toError(error)));
