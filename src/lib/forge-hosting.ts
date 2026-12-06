import PKC, { createAnchorIpnsRecord } from '@pkcprotocol/pkc-js';
import type { PkcRpcChallengeSettings } from '@bitsocial/bitsocial-react-hooks';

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

export type ForgeHostedBoard = { forgeRpcUrl: string; anchorPrivateKey: string; createdAt: number };

/** Kept on the account, so account export backs up the anchor keys. */
export type ForgeHosting = { authKeys: Record<string, string>; boards: Record<string, ForgeHostedBoard> };

export const getForgeRpcUrl = (): string | undefined => import.meta.env.VITE_FORGE_RPC_URL?.trim().replace(/\/+$/, '') || undefined;

export const readForgeHosting = (account: object | undefined): ForgeHosting => {
  const stored = account && 'forgeHosting' in account ? (account.forgeHosting as Partial<ForgeHosting> | undefined) : undefined;
  return { authKeys: stored?.authKeys ?? {}, boards: stored?.boards ?? {} };
};

/** The text Forge's /auth/key-credential expects the account key to sign. */
export const forgeCredentialMessage = (service: string, challenge: string) => `forge-rpc-credential-v1\nservice: ${service}\nchallenge: ${challenge}`;

/** The HTTP origin of a Forge RPC websocket URL, which the signed message names. */
export const getForgeHttpOrigin = (forgeRpcUrl: string) => new URL(forgeRpcUrl.replace(/^ws(s?):/i, 'http$1:')).origin;

const base64ToBytes = (base64: string) => Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
const bytesToBase64 = (bytes: Uint8Array) => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(''));
const base64UrlToBase64 = (base64Url: string) => {
  const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  return base64 + '='.repeat((4 - (base64.length % 4)) % 4);
};

// PKCS #8 header for an Ed25519 key; a pkc private key is the 32-byte seed that follows it.
const PKCS8_ED25519_PREFIX = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

/** Signs like a pkc-js signer; stored signers may lack publicKey, so it is derived from the seed. */
const signWithAccountKey = async (privateKeyBase64: string, message: string) => {
  const seed = base64ToBytes(privateKeyBase64);
  if (seed.length !== 32) throw new Error('account key is not an ed25519 key');
  const key = await crypto.subtle.importKey('pkcs8', new Uint8Array([...PKCS8_ED25519_PREFIX, ...seed]), { name: 'Ed25519' }, true, ['sign']);
  const { x } = await crypto.subtle.exportKey('jwk', key);
  if (!x) throw new Error('could not derive the account public key');
  const signature = new Uint8Array(await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(message)));
  return { publicKey: base64UrlToBase64(x), signature: bytesToBase64(signature) };
};

const readJsonObject = async (response: Response): Promise<Record<string, unknown>> => {
  const json: unknown = await response.json().catch(() => undefined);
  return json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
};

const postToForge = async (url: string, body?: unknown) => {
  const response = await fetch(url, {
    method: 'POST',
    ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const { error } = await readJsonObject(response);
    throw new Error(typeof error === 'string' ? error : `Forge answered ${response.status}`);
  }
  return readJsonObject(response);
};

/** Gets a Forge RPC credential by signing a Forge challenge with the account's pkc key. */
export const requestForgeCredential = async (forgeRpcUrl: string, accountPrivateKey: string) => {
  const origin = getForgeHttpOrigin(forgeRpcUrl);
  const { challenge } = await postToForge(`${origin}/auth/key-challenge`);
  if (typeof challenge !== 'string') throw new Error('Forge sent no challenge');
  const { publicKey, signature } = await signWithAccountKey(accountPrivateKey, forgeCredentialMessage(origin, challenge));
  const { authKey } = await postToForge(`${origin}/auth/key-credential`, { publicKey, challenge, signature, label: '5chan' });
  if (typeof authKey !== 'string') throw new Error('Forge sent no credential');
  return authKey;
};

const FORGE_CONNECT_TIMEOUT_MS = 20_000;

/** A pkc-js client that talks only to Forge; the account's own client is untouched. */
export const connectToForge = async (forgeRpcUrl: string, authKey: string) => {
  const pkc = await PKC({ pkcRpcClientsOptions: [`${forgeRpcUrl}/${authKey}`] });
  try {
    const rpcClient = Object.values(pkc.clients.pkcRpcClients)[0];
    if (!rpcClient) throw new Error('no Forge RPC client');
    // pkc-js subscribes to the RPC settings on its own; they carry the challenges Forge offers.
    const settings =
      rpcClient.settings ??
      (await new Promise<ForgeRpcSettings>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Forge did not answer')), FORGE_CONNECT_TIMEOUT_MS);
        rpcClient.once('settingschange', (newSettings) => {
          clearTimeout(timer);
          resolve(newSettings);
        });
        pkc.once('error', (error) => {
          clearTimeout(timer);
          reject(error);
        });
      }));
    pkc.on('error', (error) => console.warn('Forge RPC error:', error));
    return { pkc, challenges: (settings.challenges ?? {}) as Record<string, PkcRpcChallengeSettings> };
  } catch (error) {
    await pkc.destroy().catch(() => {});
    throw error;
  }
};

/** pkc-js rejects RPC calls with the plain JSON-RPC error object, not an Error. */
const toError = (error: unknown) => {
  if (error instanceof Error) return error;
  const message = error && typeof error === 'object' && 'message' in error && typeof error.message === 'string' ? error.message : String(error);
  return new Error(message);
};

/**
 * Creates the board on Forge under the anchor, then signs and hands Forge the
 * anchor record that points at the minter key Forge holds. The caller starts it.
 */
export const hostBoardOnForge = async (pkc: ForgePkc, createOptions: Record<string, unknown>, anchorSigner: { address: string; privateKey: string }) => {
  // Forge refuses node-side thumbnail fetches: on a shared node, any poster's link could make them reach internal addresses.
  const settings = { ...(createOptions.settings && typeof createOptions.settings === 'object' ? createOptions.settings : {}), fetchThumbnailUrls: false };
  const community = await pkc
    .createCommunity({ ...createOptions, settings, anchor: { publicKey: anchorSigner.address } } as Parameters<ForgePkc['createCommunity']>[0])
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
export const openForgeBoard = (pkc: ForgePkc, address: string): Promise<ForgeBoard> =>
  pkc.createCommunity({ address }).catch((error: unknown) => Promise.reject(toError(error)));

// The fields board settings edits; settings (challenges included) only reach a client of the hosting node.
const FORGE_BOARD_FIELDS = ['address', 'title', 'description', 'rules', 'roles', 'features', 'suggested', 'flairs', 'settings', 'updatedAt'];

/** A plain copy of the board's fields, so a later update on the client cannot change a copy already rendered. */
export const readForgeBoard = (board: ForgeBoard): Record<string, unknown> =>
  structuredClone(Object.fromEntries(FORGE_BOARD_FIELDS.map((field) => [field, Reflect.get(board, field)])));

export const editForgeBoard = (board: ForgeBoard, communityEdit: Record<string, unknown>) =>
  board.edit(communityEdit as Parameters<ForgeBoard['edit']>[0]).catch((error: unknown) => Promise.reject(toError(error)));
