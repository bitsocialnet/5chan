import { describe, expect, it, vi } from 'vitest';
import { getBareCrosspostSource, hasAuthoritativeCommentPayload, mergeCommentFallback, withResolvedCommentCommunityAddress } from '../comment-utils';

describe('gallery-only comments', () => {
  const gallery = [{ htmlTagName: 'img', url: 'https://example.com/cat.jpg' }];

  it('count a gallery as payload', () => {
    expect(hasAuthoritativeCommentPayload({ gallery })).toBe(true);
    expect(hasAuthoritativeCommentPayload({ cid: 'cid' })).toBe(false);
  });

  it('keep a loaded gallery-only comment instead of its fallback', () => {
    const comment = { cid: 'cid', gallery };
    expect(mergeCommentFallback(comment, { cid: 'cid', content: 'fallback' })).toBe(comment);
  });
});

describe('getBareCrosspostSource', () => {
  const origin = { content: 'origin text' };

  it('gives the reposted comment of a crosspost with no text or files of its own', () => {
    expect(getBareCrosspostSource({ crosspost: { cid: 'origin-cid', comment: origin } })).toBe(origin);
  });

  it('follows a chain of bare crossposts down to the first comment with text or files', () => {
    const middle = { crosspost: { cid: 'origin-cid', comment: origin } };
    expect(getBareCrosspostSource({ crosspost: { cid: 'middle-cid', comment: middle } })).toBe(origin);
  });

  it('gives nothing for a crosspost with its own text or files, or for a comment that reposts nothing', () => {
    const crosspost = { cid: 'origin-cid', comment: origin };
    expect(getBareCrosspostSource({ title: 'my take', crosspost })).toBeUndefined();
    expect(getBareCrosspostSource({ gallery: [{ htmlTagName: 'img', url: 'https://example.com/cat.jpg' }], crosspost })).toBeUndefined();
    expect(getBareCrosspostSource({ content: 'plain' })).toBeUndefined();
    expect(getBareCrosspostSource(undefined)).toBeUndefined();
  });
});

describe('withResolvedCommentCommunityAddress', () => {
  it('preserves canonical comments without traversing their preloaded reply trees', () => {
    const readReplies = vi.fn(() => ({ pages: { new: { comments: [{ communityAddress: 'board.bso' }] } } }));
    const post = {
      communityAddress: 'board.bso',
      get replies() {
        return readReplies();
      },
    };

    expect(withResolvedCommentCommunityAddress(post)).toBe(post);
    expect(readReplies).not.toHaveBeenCalled();
  });

  it.each([undefined, null, 'unresolved', 0])('preserves an unresolved input: %s', (comment) => {
    expect(withResolvedCommentCommunityAddress(comment)).toBe(comment);
  });
});
