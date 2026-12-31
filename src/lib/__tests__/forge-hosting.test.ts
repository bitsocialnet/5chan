import { createPublicKey, generateKeyPairSync, verify } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createForgeDashboardLink,
  forgeCredentialMessage,
  forgeLinkMessage,
  ForgeBoardLimitError,
  ForgeRefusalError,
  getForgeRpcUrl,
  getForgeHttpOrigin,
  hostBoardOnForge,
  readForgeHosting,
  requestForgeCredential,
} from '../forge-hosting';
import type { ForgePkc } from '../forge-hosting';

// pkc-js signs the record itself (covered by its tests and Forge's real-node check); here only what 5chan hands it matters.
const { createAnchorIpnsRecordMock } = vi.hoisted(() => ({ createAnchorIpnsRecordMock: vi.fn(async () => new Uint8Array([7, 7, 7])) }));
vi.mock('@pkcprotocol/pkc-js', () => ({ default: vi.fn(), createAnchorIpnsRecord: createAnchorIpnsRecordMock }));

/** A pkc-js style account key: the base64 32-byte ed25519 seed, with its base64 raw public key. */
const pkcAccountKey = () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const { x } = publicKey.export({ format: 'jwk' });
  return { privateKey: seed.toString('base64'), publicKey: Buffer.from(String(x), 'base64url').toString('base64') };
};

const jsonResponse = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('forge hosting', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each(['http://host.test', 'ws://host.test', 'wss://user@host.test', 'wss://host.test/path', 'wss://host.test?query', 'wss://host.test#x'])(
    'does not connect or send a link proof to %s',
    async (url) => {
      vi.stubEnv('VITE_FORGE_RPC_URL', url);
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      expect(getForgeRpcUrl()).toBeUndefined();
      await expect(createForgeDashboardLink(url, pkcAccountKey().privateKey)).rejects.toThrow('Invalid Forge RPC URL');
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it('maps the RPC websocket URL to the HTTP origin the signature names', () => {
    expect(getForgeHttpOrigin('ws://127.0.0.1:9876')).toBe('http://127.0.0.1:9876');
    expect(getForgeHttpOrigin('wss://rpc.example.com/')).toBe('https://rpc.example.com');
  });

  it('gets a credential by signing the service-bound challenge with the account key', async () => {
    const account = pkcAccountKey();
    vi.stubGlobal('crypto', { subtle: {} });
    const requests: { url: string; body?: Record<string, string> }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        requests.push({ url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
        return url.endsWith('/auth/key-challenge') ? jsonResponse(200, { challenge: 'kc.test.mac', expiresAt: 0 }) : jsonResponse(201, { authKey: 'fk_issued' });
      }),
    );

    await expect(requestForgeCredential('ws://127.0.0.1:9876', account.privateKey)).resolves.toBe('fk_issued');

    expect(requests.map(({ url }) => url)).toEqual(['http://127.0.0.1:9876/auth/key-challenge', 'http://127.0.0.1:9876/auth/key-credential']);
    const body = requests[1].body ?? {};
    expect(body).toMatchObject({ publicKey: account.publicKey, challenge: 'kc.test.mac', label: '5chan' });
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(account.publicKey, 'base64').toString('base64url') }, format: 'jwk' });
    const message = Buffer.from(forgeCredentialMessage('http://127.0.0.1:9876', 'kc.test.mac'));
    expect(verify(null, message, key, Buffer.from(body.signature, 'base64'))).toBe(true);
  });

  it('passes a fresh Turnstile token to the credential endpoint and stops if verification fails', async () => {
    vi.stubEnv('VITE_FORGE_RPC_TURNSTILE_SITEKEY', ' site-key ');
    const getForgeTurnstileToken = vi.fn().mockResolvedValueOnce('challenge-token').mockRejectedValueOnce(new Error('Turnstile failed'));
    const fetchMock = vi.fn(async (url: string, _init?: RequestInit) =>
      jsonResponse(200, url.endsWith('/auth/key-challenge') ? { challenge: 'kc.test.mac' } : { authKey: 'fk_issued' }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const oldApi = window.electronApi;
    window.electronApi = { getForgeTurnstileToken } as unknown as typeof window.electronApi;
    try {
      const account = pkcAccountKey();
      await requestForgeCredential('wss://rpc.example.com', account.privateKey);
      expect(getForgeTurnstileToken).toHaveBeenCalledWith('site-key');
      expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ turnstileToken: 'challenge-token' });
      await expect(requestForgeCredential('wss://rpc.example.com', account.privateKey)).rejects.toThrow('Turnstile failed');
      expect(fetchMock.mock.calls.filter(([url]) => url.endsWith('/auth/key-credential'))).toHaveLength(1);
    } finally {
      window.electronApi = oldApi;
    }
  });

  it('distinguishes the board limit from other server denials', async () => {
    const createCommunity = vi
      .fn()
      .mockRejectedValueOnce({ message: 'Permission denied', data: { requiredPermission: 'maxCommunities', reason: 'Community limit reached (maxCommunities=1)' } })
      .mockRejectedValueOnce({ message: 'Permission denied', data: { requiredPermission: 'createCommunity', reason: 'Cannot create communities' } });
    const pkc = { createCommunity } as unknown as ForgePkc;
    const anchor = { address: 'anchor', privateKey: 'private' };
    await expect(hostBoardOnForge(pkc, {}, anchor)).rejects.toBeInstanceOf(ForgeBoardLimitError);
    await expect(hostBoardOnForge(pkc, {}, anchor)).rejects.toThrow('Cannot create communities');
  });

  it("reports Forge's reason when it refuses a credential", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) =>
        url.endsWith('/auth/key-challenge')
          ? jsonResponse(200, { challenge: 'kc.test.mac' })
          : jsonResponse(403, { error: 'Anti-spam check failed', code: 'antispam_failed' }),
      ),
    );
    await expect(requestForgeCredential('ws://127.0.0.1:9876', pkcAccountKey().privateKey)).rejects.toThrow('Anti-spam check failed');
  });

  it('keeps the code and the day there is room again when Forge refuses a new key by its address', async () => {
    const refusal = {
      error: 'This connection already started a free board in the last 30 days. Sign in with a Forge account to host another.',
      code: 'address_limit',
      pass: 'off',
      retryAt: 1800000000,
    };
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => (url.endsWith('/auth/key-challenge') ? jsonResponse(200, { challenge: 'kc.test.mac' }) : jsonResponse(429, refusal))),
    );
    const error = await requestForgeCredential('ws://127.0.0.1:9876', pkcAccountKey().privateKey).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ForgeRefusalError);
    expect(error).toMatchObject({ message: refusal.error, code: 'address_limit', retryAt: 1800000000 });
  });

  it('builds a dashboard link whose fragment carries a link proof signed for this Forge', async () => {
    const account = pkcAccountKey();
    const fetchMock = vi.fn(async () => jsonResponse(200, { challenge: 'kc.link.mac', expiresAt: 0 }));
    vi.stubGlobal('fetch', fetchMock);

    const url = await createForgeDashboardLink('wss://rpc.example.com', account.privateKey);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]).toEqual(['https://rpc.example.com/auth/key-challenge', expect.objectContaining({ method: 'POST', redirect: 'error' })]);
    const [base, payload] = url.split('#link-app/');
    expect(base).toBe('https://rpc.example.com/dashboard');
    expect(payload).toMatch(/^[A-Za-z0-9_-]+$/);
    const proof = JSON.parse(Buffer.from(payload, 'base64url').toString());
    expect(proof).toMatchObject({ publicKey: account.publicKey, challenge: 'kc.link.mac' });
    const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(account.publicKey, 'base64').toString('base64url') }, format: 'jwk' });
    const signature = Buffer.from(proof.signature, 'base64');
    expect(verify(null, Buffer.from(forgeLinkMessage('https://rpc.example.com', 'kc.link.mac')), key, signature)).toBe(true);
    // A link proof can never be redeemed as a credential.
    expect(verify(null, Buffer.from(forgeCredentialMessage('https://rpc.example.com', 'kc.link.mac')), key, signature)).toBe(false);
  });

  it('creates the board under the anchor and hands Forge an anchor record it signed for the minter', async () => {
    const anchorSigner = { address: '12D3KooWAnchor', privateKey: pkcAccountKey().privateKey };
    const minterAddress = '12D3KooWMinter';
    const publishAnchorRecord = vi.fn(async () => ({}));
    const start = vi.fn(async () => Promise.reject({ code: -32004, message: 'Conflict' }));
    const community = { address: anchorSigner.address, signer: { address: minterAddress }, publishAnchorRecord, start, delete: vi.fn() };
    const createCommunity = vi.fn(async () => community);
    const pkc = { createCommunity } as unknown as ForgePkc;

    const hosted = await hostBoardOnForge(pkc, { title: 'Tech', settings: { fetchThumbnailUrls: true, challenges: [] } }, anchorSigner);

    expect(hosted.address).toBe(anchorSigner.address);
    expect(createCommunity).toHaveBeenCalledWith({
      title: 'Tech',
      suggested: { uiType: '5chan' },
      settings: {
        fetchThumbnailUrls: false,
        challenges: [],
        pages: {
          posts: [{ name: '@pkcprotocol/active-page-sort', options: { noBumpKeywords: 'sage', bumpLimit: '300' }, preloaded: true }],
          replies: [{ name: 'old', preloaded: true }, { name: 'new' }],
        },
      },
      anchor: { publicKey: anchorSigner.address },
    });
    // A new board's first record is sequence 0: pkc-js refuses prepareAnchorPublish before any record exists.
    expect(createAnchorIpnsRecordMock).toHaveBeenCalledWith({ anchorSigner, minterIpnsName: minterAddress, sequence: 0 });
    expect(publishAnchorRecord).toHaveBeenCalledWith(new Uint8Array([7, 7, 7]));
    expect(community.delete).not.toHaveBeenCalled();
    await expect(hosted.start()).rejects.toThrow('Conflict');
  });

  it('drops the claim and reports a readable error when Forge refuses the anchor record', async () => {
    const community = {
      address: '12D3KooWAnchor',
      signer: { address: '12D3KooWMinter' },
      publishAnchorRecord: vi.fn(async () => Promise.reject({ code: -32602, message: 'record is not signed by the anchor' })),
      delete: vi.fn(async () => {}),
    };
    const pkc = { createCommunity: vi.fn(async () => community) } as unknown as ForgePkc;
    await expect(hostBoardOnForge(pkc, {}, { address: '12D3KooWAnchor', privateKey: pkcAccountKey().privateKey })).rejects.toThrow('record is not signed by the anchor');
    expect(community.delete).toHaveBeenCalledTimes(1);
  });

  it('refuses a community Forge does not host', async () => {
    const pkc = { createCommunity: vi.fn(async () => ({ address: '12D3KooWAnchor' })) } as unknown as ForgePkc;
    await expect(hostBoardOnForge(pkc, {}, { address: '12D3KooWAnchor', privateKey: pkcAccountKey().privateKey })).rejects.toThrow(
      'Forge did not create a board it hosts',
    );
  });

  it('reads an account without Forge data as empty', () => {
    expect(readForgeHosting({})).toEqual({ authKeys: {}, boards: {} });
    expect(readForgeHosting(undefined)).toEqual({ authKeys: {}, boards: {} });
  });
});
