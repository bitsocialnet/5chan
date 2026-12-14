import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearIndexerSearch, fetchIndexedBoardsFromChain, getIndexedPostComment, getIndexerSearch, type IndexedPost } from '../search-indexer';
import { get5archiveThreadUrl } from '../archive-post-link';
import { getSearchProvider } from '../search-providers';

const provider = getSearchProvider('5archive');
const providers = [provider];

const getIndexedPost = (overrides: Partial<IndexedPost> = {}): IndexedPost => ({
  archived: 1,
  author_address: '12D3KooWBDNnYLKvEYeo39TpcyJmNrpQTGgfW466L3V6MNhq2jPf',
  author_name: 'Esteban',
  cid: 'reply-cid',
  community_address: 'business-and-finance.bso',
  content: 'archived reply',
  deleted: 0,
  depth: 1,
  indexed_at: 1_700_000_100,
  parent_cid: 'post-cid',
  post_cid: 'post-cid',
  removed: 0,
  reply_count: 2,
  timestamp: 1_700_000_000,
  title: null,
  ...overrides,
});

describe('5archive fallback', () => {
  const threadCid = 'QmVun2SrP71pkDQ8VFpgD4TssWHbgnV2PumFfC6PaeL8ZJ';
  const replyCid = 'QmdgqXYdYS9RmR4iteLi7HazsW954ZXd2uv4f77THUSztZ';
  const otherCid = 'QmPySt3uLik4K5VARv1MMzsVgsb8NJJgkfvNEqxmj9Wpk3';
  const reply = getIndexedPost({ cid: replyCid, parent_cid: threadCid, post_cid: threadCid });
  const thread = getIndexedPost({ cid: threadCid, depth: 0, parent_cid: null, post_cid: threadCid });

  const respond = (post?: IndexedPost) => ({ ok: true, json: async () => ({ post }) });

  afterEach(() => vi.unstubAllGlobals());

  it('offers the thread permalink after one exact public match', async () => {
    const fetchMock = vi.fn().mockResolvedValue(respond(thread));
    vi.stubGlobal('fetch', fetchMock);

    await expect(get5archiveThreadUrl(threadCid, '')).resolves.toBe(`https://5archive.org/c/${threadCid}`);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([`https://api.5archive.org/api/posts/${threadCid}`]);
  });

  it.each([
    [replyCid, ''],
    [threadCid, `#${replyCid}`],
    [threadCid, `#p${replyCid}`],
  ])('keeps the reply CID in the link for %s%s and verifies its parent thread', async (routeCid, hash) => {
    const fetchMock = vi.fn(async (url: string) => respond(url.endsWith(replyCid) ? reply : thread));
    vi.stubGlobal('fetch', fetchMock);

    await expect(get5archiveThreadUrl(routeCid, hash)).resolves.toBe(`https://5archive.org/c/${replyCid}`);
    const requestedCids = routeCid === replyCid ? [replyCid, threadCid] : [threadCid, replyCid];
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(requestedCids.map((cid) => `https://api.5archive.org/api/posts/${cid}`));
  });

  it.each([thread, getIndexedPost({ ...reply, deleted: 1 }), getIndexedPost({ ...reply, removed: 1 }), getIndexedPost({ ...reply, post_cid: replyCid })])(
    'rejects a different, redacted, or inconsistent record',
    async (post) => {
      const fetchMock = vi.fn().mockResolvedValue(respond(post));
      vi.stubGlobal('fetch', fetchMock);
      await expect(get5archiveThreadUrl(replyCid, '')).resolves.toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    },
  );

  it('hides the fallback if the archive cannot serve the original thread', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(respond(reply)).mockResolvedValueOnce({ ok: false, status: 404 }));
    await expect(get5archiveThreadUrl(replyCid, '')).resolves.toBeNull();
  });

  it('opens an anchored reply from a different reply permalink on the same thread', async () => {
    const otherReply = { ...reply, cid: otherCid };
    const records = new Map([
      [threadCid, thread],
      [replyCid, reply],
      [otherCid, otherReply],
    ]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => respond(records.get(url.slice(url.lastIndexOf('/') + 1)))),
    );

    await expect(get5archiveThreadUrl(replyCid, `#p${otherCid}`)).resolves.toBe(`https://5archive.org/c/${otherCid}`);
  });

  it.each([{ ok: false, status: 404 }, { ok: false, status: 503 }, respond({ ...reply, post_cid: otherCid })])(
    'keeps the route permalink when the requested anchor is unavailable or belongs to another thread',
    async (unavailableAnchor) => {
      const fetchMock = vi.fn(async (url: string) => (url.endsWith(threadCid) ? respond(thread) : unavailableAnchor));
      vi.stubGlobal('fetch', fetchMock);

      await expect(get5archiveThreadUrl(threadCid, `#p${replyCid}`)).resolves.toBe(`https://5archive.org/c/${threadCid}`);
    },
  );

  it('does not mistake a temporary failure while verifying the root for an absent thread', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(respond(reply)).mockResolvedValueOnce({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetchMock);

    await expect(get5archiveThreadUrl(replyCid, '')).rejects.toThrow('503');
  });

  it('skips invalid CID paths', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(get5archiveThreadUrl('..', '')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('search indexer client', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('requests the provider search API and caches identical searches', async () => {
    const query = `cache-${Date.now()}`;
    const response = { query, posts: [], page: 2, limit: 25, total: 0 };
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => response });
    vi.stubGlobal('fetch', fetchMock);

    const first = getIndexerSearch(providers, query, 2);
    const second = getIndexerSearch(providers, query, 2);

    expect(first).toBe(second);
    await expect(first).resolves.toEqual({ ...response, providerId: provider.id, threadPosts: {} });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(`https://api.5archive.org/api/search?q=${encodeURIComponent(query)}&page=2&limit=25&status=active&nsfw=true`);
  });

  it('caches and refreshes each post status independently', async () => {
    const query = `status-cache-${Date.now()}`;
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ query, posts: [], page: 1, limit: 25, total: 0 }) });
    vi.stubGlobal('fetch', fetchMock);

    const active = getIndexerSearch(providers, query, 1, 'active');
    const archived = getIndexerSearch(providers, query, 1, 'archived');
    const all = getIndexerSearch(providers, query, 1, 'all');
    await Promise.all([active, archived, all]);
    expect(fetchMock.mock.calls.map(([url]) => new URL(url).searchParams.get('status'))).toEqual(['active', 'archived', 'all']);
    expect(getIndexerSearch(providers, query, 1, 'archived')).toBe(archived);
    expect(getIndexerSearch(providers, query, 1, 'all')).toBe(all);

    clearIndexerSearch(providers, query, 1, 'archived');
    expect(getIndexerSearch(providers, query, 1, 'active')).toBe(active);
    expect(getIndexerSearch(providers, query, 1, 'all')).toBe(all);
    const refreshed = getIndexerSearch(providers, query, 1, 'archived');
    expect(refreshed).not.toBe(archived);
    await refreshed;
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('loads the thread OP of each matched reply once', async () => {
    const query = `threads-${Date.now()}`;
    const reply = { ...getIndexedPost(), cid: 'reply-cid' };
    const secondReply = { ...getIndexedPost(), cid: 'other-reply-cid' };
    const threadPost = { ...getIndexedPost(), cid: 'post-cid', depth: 0, parent_cid: null, content: 'the thread' };
    const fetchMock = vi.fn().mockImplementation((url: string) =>
      Promise.resolve({
        ok: true,
        json: async () => (url.includes('/api/posts/') ? { post: threadPost } : { query, page: 1, limit: 25, total: 2, posts: [reply, secondReply, threadPost] }),
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getIndexerSearch(providers, query, 1);

    expect(result.threadPosts).toEqual({ 'post-cid': threadPost });
    // One search request plus a single request for the thread both replies belong to.
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1][0]).toBe('https://api.5archive.org/api/posts/post-cid');
  });

  it('keeps the results when a thread OP cannot be loaded', async () => {
    const query = `missing-thread-${Date.now()}`;
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string) =>
        url.includes('/api/posts/')
          ? Promise.resolve({ ok: false, status: 404 })
          : Promise.resolve({ ok: true, json: async () => ({ query, page: 1, limit: 25, total: 1, posts: [getIndexedPost()] }) }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getIndexerSearch(providers, query, 1);

    expect(result.posts).toHaveLength(1);
    expect(result.threadPosts).toEqual({});
  });

  it('hands the query to the next indexer when the ranked one fails', async () => {
    const query = `failover-${Date.now()}`;
    const backup = { ...provider, apiUrl: 'https://api.backup.example', id: 'backup' };
    const fetchMock = vi
      .fn()
      .mockImplementation((url: string) =>
        url.startsWith('https://api.5archive.org')
          ? Promise.reject(new Error('down'))
          : Promise.resolve({ ok: true, json: async () => ({ query, page: 1, limit: 25, total: 0, posts: [] }) }),
      );
    vi.stubGlobal('fetch', fetchMock);

    const result = await getIndexerSearch([provider, backup], query, 1);

    // The answering indexer is reported, so the page can credit it instead of the ranked-first one.
    expect(result.providerId).toBe('backup');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('reports the last failure when no indexer answers', async () => {
    const query = `all-down-${Date.now()}`;
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getIndexerSearch([provider, { ...provider, id: 'backup' }], query, 1)).rejects.toThrow('503');
  });

  it('replays a fresh failure so the render that awaits it can show the error', async () => {
    const query = `replay-${Date.now()}`;
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 503 });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getIndexerSearch(providers, query, 1)).rejects.toThrow('503');
    await expect(getIndexerSearch(providers, query, 1)).rejects.toThrow('503');
    // One request: re-rendering after the rejection must not spin up a new one.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retries a stale failed search instead of replaying it forever', async () => {
    const query = `retry-${Date.now()}`;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503 })
      .mockResolvedValue({ ok: true, json: async () => ({ query, page: 1, limit: 25, total: 0, posts: [] }) });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getIndexerSearch(providers, query, 1)).rejects.toThrow('503');

    // Coming back to the same search later refetches rather than showing the old error.
    vi.setSystemTime(Date.now() + 60_000);
    await expect(getIndexerSearch(providers, query, 1)).resolves.toMatchObject({ query });

    // The retry is cached like any other success, so rendering again does not refetch.
    vi.setSystemTime(Date.now() + 60_000);
    await expect(getIndexerSearch(providers, query, 1)).resolves.toMatchObject({ query });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });

  it('rejects invalid provider responses and supports cache invalidation', async () => {
    const query = `invalid-${Date.now()}`;
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ nope: true }) });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getIndexerSearch(providers, query, 1)).rejects.toThrow('invalid response');
    clearIndexerSearch(providers, query, 1);
    void getIndexerSearch(providers, query, 1).catch(() => undefined);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('rejects provider posts with unsafe render fields', async () => {
    const query = `unsafe-${Date.now()}`;
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        query,
        page: 1,
        limit: 25,
        total: 1,
        posts: [
          {
            archived: 0,
            author_address: null,
            author_name: null,
            cid: 'cid',
            community_address: 'board.bso',
            content: { html: '<script>' },
            deleted: 0,
            depth: 0,
            indexed_at: 1,
            parent_cid: null,
            post_cid: 'cid',
            removed: 0,
            reply_count: 0,
            timestamp: 1,
            title: null,
          },
        ],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(getIndexerSearch(providers, query, 1)).rejects.toThrow('invalid response');
  });

  it('publishes the pending and answered summary through the injected publisher', async () => {
    const query = `summary-${Date.now()}`;
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ query, page: 1, limit: 25, total: 3, posts: [] }) });
    vi.stubGlobal('fetch', fetchMock);
    const publish = vi.fn();

    const request = getIndexerSearch(providers, query, 1, 'archived', publish);
    await Promise.resolve();
    expect(publish).toHaveBeenCalledWith(query, 'archived', 'pending', undefined, undefined);

    await request;
    await Promise.resolve();
    expect(publish).toHaveBeenLastCalledWith(query, 'archived', 'answered', 3, provider.id);
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('publishes a failed summary when no indexer answers', async () => {
    const query = `summary-failed-${Date.now()}`;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    const publish = vi.fn();

    await expect(getIndexerSearch(providers, query, 1, 'all', publish)).rejects.toThrow('503');
    await Promise.resolve();
    expect(publish).toHaveBeenLastCalledWith(query, 'all', 'failed', undefined, undefined);
  });

  it.each([true, false])('ignores an earlier status request after the current one answers (earlier success: %s)', async (ok) => {
    const query = `late-status-${ok}-${Date.now()}`;
    let finishEarlier: (value: unknown) => void = () => {};
    const earlierResponse = new Promise((resolve) => {
      finishEarlier = resolve;
    });
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(earlierResponse)
        .mockResolvedValue({ ok: true, json: async () => ({ query, posts: [], page: 1, limit: 25, total: 2 }) }),
    );
    const publish = vi.fn();
    const earlier = getIndexerSearch(providers, query, 1, 'active', publish).catch(() => undefined);
    await getIndexerSearch(providers, query, 1, 'archived', publish);
    expect(publish).toHaveBeenLastCalledWith(query, 'archived', 'answered', 2, provider.id);
    const publishedCount = publish.mock.calls.length;

    finishEarlier({ ok, status: 503, json: async () => ({ query, posts: [], page: 1, limit: 25, total: 100 }) });
    await earlier;
    expect(publish).toHaveBeenCalledTimes(publishedCount);
  });
});

describe('getIndexedPostComment', () => {
  it('maps an indexed result onto the comment shape the post components render', () => {
    const comment = getIndexedPostComment(getIndexedPost());

    expect(comment.cid).toBe('reply-cid');
    expect(comment.postCid).toBe('post-cid');
    expect(comment.parentCid).toBe('post-cid');
    expect(comment.communityAddress).toBe('business-and-finance.bso');
    expect(comment.content).toBe('archived reply');
    expect(comment.replyCount).toBe(2);
    expect(comment.timestamp).toBe(1_700_000_000);
    expect(comment.archived).toBe(true);
    expect(comment.deleted).toBe(false);
    expect(comment.removed).toBe(false);
    expect(comment.author?.displayName).toBe('Esteban');
    // The User ID pill needs the pseudonym a published comment carries.
    expect(comment.author?.shortAddress).toBe('BDNnYLKvEYeo');
    // No author address: an unverified payload must not be able to claim a dev or role badge.
    expect(comment.author?.address).toBeUndefined();
  });

  it('restores the published payload from the provider raw comment', () => {
    const raw = JSON.stringify({
      comment: {
        author: { address: 'author.eth', displayName: 'stale name' },
        link: 'https://example.com/image.png',
        linkHeight: 200,
        linkWidth: 300,
        spoiler: true,
        communityAddress: 'business-and-finance.eth',
      },
      commentUpdate: {
        author: { community: { firstCommentTimestamp: 1_600_000_000 } },
        number: 1597,
        replies: { pages: { new: { comments: [{ cid: 'nested' }] } } },
        upvoteCount: 3,
      },
    });

    const comment = getIndexedPostComment(getIndexedPost({ raw, thumbnail_url: 'https://example.com/thumb.png' }));

    expect(comment.number).toBe(1597);
    expect(comment.upvoteCount).toBe(3);
    expect(comment.link).toBe('https://example.com/image.png');
    expect(comment.linkWidth).toBe(300);
    expect(comment.spoiler).toBe(true);
    expect(comment.thumbnailUrl).toBe('https://example.com/thumb.png');
    // Indexed columns stay authoritative over the raw payload.
    expect(comment.communityAddress).toBe('business-and-finance.bso');
    expect(comment.author?.displayName).toBe('Esteban');
    expect((comment.author as { community?: { firstCommentTimestamp?: number } })?.community?.firstCommentTimestamp).toBe(1_600_000_000);
    // Reply pages are dropped so search results do not carry nested feeds around.
    expect(comment.replies).toBeUndefined();
  });

  it('falls back to the indexed columns when the raw payload is missing or invalid', () => {
    const comment = getIndexedPostComment(getIndexedPost({ raw: 'not json', deleted: 1, link: 'https://example.com/fallback.png' }));

    expect(comment.number).toBeUndefined();
    expect(comment.deleted).toBe(true);
    expect(comment.link).toBe('https://example.com/fallback.png');
    expect(comment.content).toBe('archived reply');
  });

  it('lists the boards the provider indexed, dropping malformed rows', async () => {
    const board = { address: 'music-posting.bso', description: null, nsfw: 0, post_count: 50, title: '/mu/ - Music' };
    // A path or URL as the address is dropped too: it would become an off-site link on the results page.
    const malformed = [{ title: 'no address' }, { address: 'bad.bso', post_count: -1, title: null }, { address: '/evil.example', post_count: 1, title: null }];
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ communities: [board, ...malformed] }) });
    vi.stubGlobal('fetch', fetchMock);

    await expect(fetchIndexedBoardsFromChain(providers)).resolves.toEqual([board]);
    expect(fetchMock.mock.calls[0][0]).toBe('https://api.5archive.org/api/communities');
  });

  it('answers null when every provider fails, instead of throwing, and an empty list when the provider has none', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 503 }));
    await expect(fetchIndexedBoardsFromChain(providers)).resolves.toBeNull();

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ communities: [] }) }));
    await expect(fetchIndexedBoardsFromChain(providers)).resolves.toEqual([]);
  });
});
