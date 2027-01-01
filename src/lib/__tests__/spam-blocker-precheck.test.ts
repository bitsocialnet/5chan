import { ed25519 } from '@noble/curves/ed25519.js';
import * as cborg from 'cborg';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createPrecheckSessionId,
  fetchPrecheckStatus,
  getLocalAuthorHistory,
  getPrecheckIframeUrl,
  getSpamBlockerPrecheckPlan,
  postSignedSpamBlockerRequest,
  type LocalAuthorHistory,
} from '../spam-blocker-precheck';
import { SpamBlockerRateLimitError, SpamBlockerUnreachableError } from '../spam-blocker-errors';
import { createSignedPrecheckPayload } from '../spam-blocker-precheck-signature';

const connectionPolicyFlags = ['blockTor', 'blockVpn', 'blockProxy', 'blockDatacenter'];

const spamBlocker = (serverUrl = 'https://spamblocker.bitsocial.net/api/v1') => ({ type: 'url/iframe', challenge: `${serverUrl}/precheck` });

const fromBase64Url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (character) => character.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

describe('getSpamBlockerPrecheckPlan', () => {
  const post = { isReply: false };
  const reply = { isReply: true };
  const modRoles = { roles: ['moderator', 'admin', 'owner'] };
  // 5chan's default board challenges (src/data/board-defaults.ts) as pkc-js publishes them.
  const defaultBoard = [
    { type: 'text/plain', exclude: [modRoles, { rateLimit: 5, rateLimitChallengeSuccess: false }] },
    { type: 'text/plain', exclude: [modRoles, { publicationType: { post: true, reply: true, vote: true } }] },
    {
      ...spamBlocker(),
      exclude: [
        { publicationType: { reply: true } },
        modRoles,
        { postCount: 10, firstCommentTimestamp: 604800, rateLimit: 3, rateLimitChallengeSuccess: true },
        { replyCount: 20, firstCommentTimestamp: 604800, rateLimit: 3, rateLimitChallengeSuccess: true },
      ],
    },
    {
      ...spamBlocker(),
      exclude: [
        { publicationType: { post: true } },
        modRoles,
        { postCount: 10, firstCommentTimestamp: 604800, rateLimit: 6, rateLimitChallengeSuccess: true },
        { replyCount: 20, firstCommentTimestamp: 604800, rateLimit: 6, rateLimitChallengeSuccess: true },
      ],
    },
  ];

  it('keys the pass by the challenge index of the spam blocker that checks the post, and pre-answers nothing else', () => {
    expect(getSpamBlockerPrecheckPlan(defaultBoard, post)?.getChallengeAnswers('pass')).toEqual({ 2: 'pass' });
    expect(getSpamBlockerPrecheckPlan(defaultBoard, reply)?.getChallengeAnswers('pass')).toEqual({ 3: 'pass' });
    expect(getSpamBlockerPrecheckPlan(defaultBoard, post)?.serverUrl).toBe('https://spamblocker.bitsocial.net/api/v1');
  });

  it("does not pre-check a post the board's spam blocker skips", () => {
    expect(getSpamBlockerPrecheckPlan(defaultBoard, { ...post, authorRole: 'moderator' })).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan([defaultBoard[2]], reply)).toBeUndefined();
  });

  it.each(['', '?blockTor=true'])('defers private whitelist and .bso exemptions to the board (%s)', (suffix) => {
    const challenges = [
      { type: 'text/plain', description: 'Match publication properties against regex patterns.', exclude: [{ challenges: [1] }, { challenges: [2] }] },
      { type: 'text/plain', description: 'Whitelist author addresses.', exclude: [{ challenges: [0] }, { challenges: [2] }] },
      { ...spamBlocker(), challenge: `${spamBlocker().challenge}${suffix}`, exclude: [{ challenges: [0] }, { challenges: [1] }, modRoles] },
    ];
    expect(getSpamBlockerPrecheckPlan(challenges, post)).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan(challenges, reply)).toBeUndefined();
  });

  it('does not run a shared precheck when one applicable instance has a challenge-dependent exemption', () => {
    expect(getSpamBlockerPrecheckPlan([{ type: 'text/plain' }, spamBlocker(), { ...spamBlocker(), exclude: [{ challenges: [0] }] }], post)).toBeUndefined();
  });

  it('keeps prechecks when a challenge-dependent exemption cannot apply to this publication', () => {
    const challenges = [{ type: 'text/plain' }, { ...spamBlocker(), exclude: [{ challenges: [0], publicationType: { reply: true } }] }];
    expect(getSpamBlockerPrecheckPlan(challenges, post)?.getChallengeAnswers('pass')).toEqual({ 1: 'pass' });
    expect(getSpamBlockerPrecheckPlan(challenges, reply)).toBeUndefined();
  });

  it('keeps prechecks when a known role makes the dependent exemption impossible', () => {
    const challenges = [{ type: 'text/plain' }, { ...spamBlocker(), exclude: [{ challenges: [0], roles: ['owner'] }] }];
    expect(getSpamBlockerPrecheckPlan(challenges, { ...post, authorRole: 'moderator' })).toBeDefined();
    expect(getSpamBlockerPrecheckPlan(challenges, { ...post, authorRole: 'owner' })).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan(challenges, post)).toBeUndefined();
  });

  it.each([[], [-1], [2], ['0'], null])('ignores empty or invalid challenge dependencies: %j', (challenges) => {
    expect(getSpamBlockerPrecheckPlan([{ type: 'text/plain' }, { ...spamBlocker(), exclude: [{ challenges }] }], post)?.getChallengeAnswers('pass')).toEqual({
      1: 'pass',
    });
  });

  describe('authors with the karma a board exempts', () => {
    const nowSeconds = 1_800_000_000;
    const weekAgo = nowSeconds - 604800;
    const established: LocalAuthorHistory = { postCount: 10, replyCount: 0, firstCommentTimestamp: weekAgo, lastHourCount: 0 };

    it("skips the pre-check when the account's own comments on the board meet an exclude", () => {
      expect(getSpamBlockerPrecheckPlan(defaultBoard, { ...post, authorHistory: established, nowSeconds })).toBeUndefined();
      // Twenty replies exempt an author's posts too.
      const replier = { ...established, postCount: 0, replyCount: 20 };
      expect(getSpamBlockerPrecheckPlan(defaultBoard, { ...post, authorHistory: replier, nowSeconds })).toBeUndefined();
      expect(getSpamBlockerPrecheckPlan(defaultBoard, { ...reply, authorHistory: replier, nowSeconds })).toBeUndefined();
    });

    it('pre-checks an author short of any condition, or over the rate limit', () => {
      const plan = (authorHistory: LocalAuthorHistory) => getSpamBlockerPrecheckPlan(defaultBoard, { ...post, authorHistory, nowSeconds })?.getChallengeAnswers('pass');
      expect(plan({ ...established, postCount: 9 })).toEqual({ 2: 'pass' });
      expect(plan({ ...established, firstCommentTimestamp: weekAgo + 1 })).toEqual({ 2: 'pass' });
      expect(plan({ ...established, firstCommentTimestamp: undefined })).toEqual({ 2: 'pass' });
      expect(plan({ ...established, lastHourCount: 3 })).toEqual({ 2: 'pass' });
    });

    it('pre-checks when an exclude depends on something only the board knows', () => {
      const scoreExcluded = [{ ...spamBlocker(), exclude: [{ postScore: 10 }] }];
      expect(getSpamBlockerPrecheckPlan(scoreExcluded, { ...post, authorHistory: established, nowSeconds })?.getChallengeAnswers('pass')).toEqual({ 0: 'pass' });
      expect(getSpamBlockerPrecheckPlan([{ ...spamBlocker(), exclude: [{ postCount: 10 }] }], post)?.getChallengeAnswers('pass')).toEqual({ 0: 'pass' });
    });
  });

  it('pre-checks a board with a question challenge ahead of the spam blocker, leaving the question for the board to ask', () => {
    const question = { type: 'text/plain', challenge: 'What is 2+2?' };
    expect(getSpamBlockerPrecheckPlan([question, spamBlocker()], post)?.getChallengeAnswers('pass')).toEqual({ 1: 'pass' });
    expect(getSpamBlockerPrecheckPlan([question, question, spamBlocker()], reply)?.getChallengeAnswers('pass')).toEqual({ 2: 'pass' });
    expect(getSpamBlockerPrecheckPlan([spamBlocker(), question], post)?.getChallengeAnswers('pass')).toEqual({ 0: 'pass' });
  });

  it('pre-checks with the first spam blocker when the board runs two on different servers', () => {
    const plan = getSpamBlockerPrecheckPlan([spamBlocker('https://other.example/api/v1'), spamBlocker()], post);
    expect(plan?.serverUrl).toBe('https://other.example/api/v1');
    // The second one, on another server, does not take this pass and checks the post itself after the upload.
    expect(plan?.getChallengeAnswers('pass')).toEqual({ 0: 'pass' });
  });

  it.each(connectionPolicyFlags.flatMap((flag) => ['true', 'false'].map((value) => [flag, value])))(
    'recognizes %s=%s without putting policy into API URLs',
    (flag, value) => {
      const marker = { ...spamBlocker(), challenge: `${spamBlocker().challenge}?${flag}=${value}` };
      const plan = getSpamBlockerPrecheckPlan([marker], post);
      expect(plan?.serverUrl).toBe('https://spamblocker.bitsocial.net/api/v1');
      expect(plan?.getChallengeAnswers('pass')).toEqual({ 0: 'pass' });
    },
  );

  it('recognizes a combined connection policy and verifies exemptions before uploads', () => {
    const policy = { version: 1, rules: [{ challengeIndex: 0, type: 'verified-author-name-suffix', suffix: '.bso' }] };
    const query = new URLSearchParams(connectionPolicyFlags.map((flag) => [flag, 'true']));
    query.set('precheckExemptions', JSON.stringify(policy));
    const marker = { ...spamBlocker(), challenge: `${spamBlocker().challenge}?${query}`, exclude: [{ challenges: [0] }, { roles: ['moderator'] }] };
    const plan = getSpamBlockerPrecheckPlan([{ type: 'text/plain' }, marker], { ...post, authorRole: 'moderator' });
    expect(plan?.serverUrl).toBe('https://spamblocker.bitsocial.net/api/v1');
    expect(plan?.verifyExemptions).toBe(true);
    expect(plan?.getChallengeAnswers('pass')).toEqual({ 1: 'pass' });
  });

  it.each(connectionPolicyFlags.flatMap((flag) => [`?${flag}=yes`, `?${flag}=`, `?${flag}=true&${flag}=false`]))(
    'rejects malformed connection policy values and duplicates: %s',
    (suffix) => expect(getSpamBlockerPrecheckPlan([{ ...spamBlocker(), challenge: `${spamBlocker().challenge}${suffix}` }], post)).toBeUndefined(),
  );

  const wallet = { address: '0xholder' };

  it('reads which boards accept a paid pass, without requiring an exemption policy', () => {
    const contract = `0x${'aB'.repeat(20)}`;
    const plan = (suffix: string) => getSpamBlockerPrecheckPlan([{ ...spamBlocker(), challenge: `${spamBlocker().challenge}${suffix}` }], { ...post, wallet });
    expect(plan(`?blockTor=true&acceptedPasses=${contract}`)).toMatchObject({ wallets: { eth: wallet } });
    expect(plan(`?acceptedPasses=${contract}%2C${contract}`)).toMatchObject({ wallets: { eth: wallet } });
    expect(plan(`?acceptedPasses=${contract}`)).not.toHaveProperty('verifyExemptions');
    expect(plan('?blockTor=true')).not.toHaveProperty('wallets');
  });

  it('still asks about a pass for a post the board does not check, since only the spam blocker can open Tor for its file', () => {
    const plan = (marker: string, exclude: unknown[], context: object = { ...post, wallet }) =>
      getSpamBlockerPrecheckPlan([{ type: 'text/plain' }, { ...spamBlocker(), challenge: `${spamBlocker().challenge}${marker}`, exclude }], { ...post, ...context });
    const accepts = `?blockTor=true&acceptedPasses=0x${'aB'.repeat(20)}`;
    for (const exclude of [[{ publicationType: { post: true } }], [{ challenges: [0] }]]) {
      expect(plan(accepts, exclude)).toMatchObject({ wallets: { eth: wallet }, isSkipped: true });
      expect(plan(accepts, exclude, {})).toBeUndefined();
      expect(plan('?blockTor=true', exclude)).toBeUndefined();
    }
    expect(plan(accepts, [])).not.toHaveProperty('isSkipped');
  });

  it.each(['?acceptedPasses=', '?acceptedPasses=true', `?acceptedPasses=0x${'a'.repeat(40)},`, `?acceptedPasses=0x${'a'.repeat(40)}&acceptedPasses=0x${'a'.repeat(40)}`])(
    'ignores a malformed list of passes: %s',
    (suffix) => expect(getSpamBlockerPrecheckPlan([{ ...spamBlocker(), challenge: `${spamBlocker().challenge}${suffix}` }], post)).toBeUndefined(),
  );

  it('shares one pass across challenges on the same server with different Tor policies', () => {
    const challenges = ['true', 'false'].map((blockTor) => ({ ...spamBlocker(), challenge: `${spamBlocker().challenge}?blockTor=${blockTor}` }));
    const plan = getSpamBlockerPrecheckPlan([...challenges, spamBlocker()], post);
    expect(plan?.serverUrl).toBe('https://spamblocker.bitsocial.net/api/v1');
    expect(plan?.getChallengeAnswers('pass')).toEqual({ 0: 'pass', 1: 'pass', 2: 'pass' });
  });

  it.each(['?blockTor=yes', '?blockTor=', '?blockTor=true&blockTor=false', '?blockTor=true&unknown=value', '?unknown=value', '#blockTor=true'])(
    'ignores malformed or unsupported policy markers: %s',
    (suffix) => {
      expect(getSpamBlockerPrecheckPlan([{ ...spamBlocker(), challenge: `${spamBlocker().challenge}${suffix}` }], post)).toBeUndefined();
    },
  );

  it('ignores spam blockers that publish no pre-check URL and insecure or malformed URLs', () => {
    expect(getSpamBlockerPrecheckPlan([{ type: 'url/iframe' }], post)).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan([{ type: 'url/iframe', challenge: 'http://spamblocker.example/api/v1/precheck' }], post)).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan([{ type: 'url/iframe', challenge: 'https://spamblocker.example/api/v1/evaluate' }], post)).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan([{ type: 'text/plain', challenge: 'https://spamblocker.example/api/v1/precheck' }], post)).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan(undefined, post)).toBeUndefined();
    expect(getSpamBlockerPrecheckPlan([{ type: 'url/iframe', challenge: 'http://localhost:3000/api/v1/precheck' }], post)?.serverUrl).toBe(
      'http://localhost:3000/api/v1',
    );
  });
});

describe('createSignedPrecheckPayload', () => {
  it('signs the request with the author key the way the spam blocker verifies it', async () => {
    const privateKey = ed25519.utils.randomSecretKey();
    const sessionId = createPrecheckSessionId();
    const payload = createSignedPrecheckPayload({
      communityAddress: 'music-posting.bso',
      privateKey: toBase64(privateKey),
      publication: { author: { address: 'author.bso', displayName: undefined }, content: 'hello', title: undefined, timestamp: 1_700_000_000 },
      sessionId,
      timestamp: 1_700_000_001,
    });

    const decoded = cborg.decode(fromBase64Url(payload)) as Record<string, unknown> & {
      signature: { signature: Uint8Array; publicKey: Uint8Array; type: string; signedPropertyNames: string[] };
    };
    expect(sessionId).toMatch(/^precheck-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    expect(decoded.publication).toEqual({ author: { address: 'author.bso' }, content: 'hello', timestamp: 1_700_000_000 });
    expect(decoded.signature.type).toBe('ed25519');
    expect(decoded.signature.signedPropertyNames).toEqual(['sessionId', 'communityAddress', 'publication', 'timestamp']);
    expect(decoded.signature.publicKey).toEqual(ed25519.getPublicKey(privateKey));

    // The server re-encodes the named properties of the decoded body and verifies them.
    const signed = Object.fromEntries(decoded.signature.signedPropertyNames.map((name) => [name, decoded[name]]));
    const bytes = (value: Uint8Array) => Uint8Array.from(value);
    expect(ed25519.verify(bytes(decoded.signature.signature), bytes(cborg.encode(signed)), bytes(decoded.signature.publicKey))).toBe(true);
  });
});

describe('getLocalAuthorHistory', () => {
  it("counts the comments the board accepted, the earliest one, and the last hour's of the post's type", () => {
    const nowSeconds = 1_800_000_000;
    const accountComments = [
      { cid: 'post-1', timestamp: nowSeconds - 900_000 },
      { cid: 'reply-1', parentCid: 'post-1', timestamp: nowSeconds - 600 },
      { cid: 'post-2', timestamp: nowSeconds - 1200 },
      { cid: 'post-3', timestamp: nowSeconds - 7200 },
      // Never accepted by the board.
      { timestamp: nowSeconds - 1_000_000 },
    ];
    expect(getLocalAuthorHistory({ accountComments, isReply: false, nowSeconds })).toEqual({
      postCount: 3,
      replyCount: 1,
      firstCommentTimestamp: nowSeconds - 900_000,
      lastHourCount: 1,
    });
    expect(getLocalAuthorHistory({ accountComments, isReply: true, nowSeconds }).lastHourCount).toBe(1);
    expect(getLocalAuthorHistory({ accountComments: [], isReply: false, nowSeconds })).toEqual({ postCount: 0, replyCount: 0, lastHourCount: 0 });
  });
});

describe('createPrecheckSessionId', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates a v4 UUID session id on browsers without crypto.randomUUID', () => {
    vi.stubGlobal('crypto', { getRandomValues: (bytes: Uint8Array) => bytes.fill(0xff) });
    expect(createPrecheckSessionId()).toBe('precheck-ffffffff-ffff-4fff-bfff-ffffffffffff');
  });
});

describe('getPrecheckIframeUrl', () => {
  it('puts the session in the iframe path the challenge modal reads, and the payload in the fragment', () => {
    expect(getPrecheckIframeUrl({ payload: 'abc', serverUrl: 'https://spamblocker.example/api/v1', sessionId: 'precheck-1' })).toBe(
      'https://spamblocker.example/api/v1/iframe/precheck-1/precheck#payload=abc',
    );
  });
});

describe('fetchPrecheckStatus', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reads the status and the rejection message', async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ status: 'failed', outcome: { title: 'Blocked', message: ' You are blocked from posting ' } })));
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchPrecheckStatus({ serverUrl: 'https://spamblocker.example/api/v1', sessionId: 'precheck-1' })).resolves.toEqual({
      status: 'failed',
      message: 'You are blocked from posting',
    });
    expect(fetchMock).toHaveBeenCalledWith('https://spamblocker.example/api/v1/challenge/status/precheck-1', expect.objectContaining({ credentials: 'omit' }));
  });

  it('fails when the server answers without a status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ completed: false, error: 'Session not found' }))),
    );
    await expect(fetchPrecheckStatus({ serverUrl: 'https://spamblocker.example/api/v1', sessionId: 'precheck-1' })).rejects.toThrow('no status');
  });
});

describe('verified exemption precheck capability', () => {
  it('checks dependent exemptions on the server before uploading, including moderators', () => {
    const policy = { version: 1, rules: [{ challengeIndex: 0, type: 'verified-author-name-suffix', suffix: '.bso' }] };
    const marker = `https://spamblocker.bitsocial.net/api/v1/precheck?blockTor=true&precheckExemptions=${encodeURIComponent(JSON.stringify(policy))}`;
    const challenges = [{ type: 'text/plain' }, { type: 'url/iframe', challenge: marker, exclude: [{ challenges: [0] }, { roles: ['moderator'] }] }];
    const plan = getSpamBlockerPrecheckPlan(challenges, { isReply: false, authorRole: 'moderator' });
    expect(plan?.verifyExemptions).toBe(true);
    expect(plan?.getChallengeAnswers('pass')).toEqual({ 1: 'pass' });
  });
});

describe('temporary signed request limits', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(['json', 'seconds', 'date'])('reads a known retry time from %s', async (format) => {
    const retryAt = Math.floor(Date.now() / 1000) + 60;
    const headers = format === 'seconds' ? { 'Retry-After': '60' } : format === 'date' ? { 'Retry-After': new Date(retryAt * 1000).toUTCString() } : undefined;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ message: 'Too many checks', ...(format === 'json' ? { retryAt } : {}) }), { status: 429, headers })),
    );
    const error = await postSignedSpamBlockerRequest({ url: 'https://spamblocker.test/api/v1/precheck/exemption', body: new Uint8Array([1]) }).catch(
      (error: unknown) => error,
    );
    expect(error).toBeInstanceOf(SpamBlockerRateLimitError);
    expect((error as SpamBlockerRateLimitError).message).toBe('Too many checks');
    expect(Math.abs((error as SpamBlockerRateLimitError).retryAt! - retryAt)).toBeLessThanOrEqual(1);
  });

  it.each([undefined, 'invalid', '-10', '99999999'])('does not invent a countdown for an unknown or invalid Retry-After: %s', async (header) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 429, ...(header ? { headers: { 'Retry-After': header } } : {}) })),
    );
    const error = await postSignedSpamBlockerRequest({ url: 'https://spamblocker.test/api/v1/precheck/exemption', body: new Uint8Array([1]) }).catch(
      (error: unknown) => error,
    );
    expect(error).toBeInstanceOf(SpamBlockerRateLimitError);
    expect((error as SpamBlockerRateLimitError).retryAt).toBeUndefined();
    expect((error as SpamBlockerRateLimitError).message).toBe('Posting is temporarily rate-limited. Try again later.');
  });
});

describe('unreachable spam blocker', () => {
  afterEach(() => vi.unstubAllGlobals());

  const post = () =>
    postSignedSpamBlockerRequest({ url: 'https://spamblocker.test/api/v1/precheck/exemption', body: new Uint8Array([1]) }).catch((error: unknown) => error);

  // A dead tunnel's or proxy's error page carries no CORS header, so the browser rejects the request itself.
  it.each([
    ['the request fails', async () => Promise.reject(new TypeError('Failed to fetch'))],
    ["the answer is not the spam blocker's JSON", async () => new Response('<html>error code: 1033</html>', { status: 530 })],
  ])('names the server when %s', async (_name, implementation) => {
    vi.stubGlobal('fetch', vi.fn(implementation));
    const error = await post();
    expect(error).toBeInstanceOf(SpamBlockerUnreachableError);
    expect((error as SpamBlockerUnreachableError).host).toBe('spamblocker.test');
  });

  it("keeps the server's own refusal as its answer", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ code: 'unavailable', message: 'Upload authorization is busy. Try again later.' }), { status: 503 })),
    );
    expect(await post()).toEqual({ ok: false, status: 503, body: { code: 'unavailable', message: 'Upload authorization is busy. Try again later.' } });
  });
});
