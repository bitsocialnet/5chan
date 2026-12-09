import { describe, expect, it, vi } from 'vitest';
import { getBareCrosspostChain, hasAuthoritativeCommentPayload, mergeCommentFallback, withResolvedCommentCommunityAddress } from '../comment-utils';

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

describe('getBareCrosspostChain', () => {
  const origin = { content: 'origin text' };

  it('gives the reposted comment of a crosspost with no text or files of its own', () => {
    expect(getBareCrosspostChain({ crosspost: { cid: 'origin-cid', comment: origin } })).toEqual([{ cid: 'origin-cid', comment: origin }]);
  });

  it('follows a chain of bare crossposts down to the first comment with text or files', () => {
    const middle = { crosspost: { cid: 'origin-cid', comment: origin } };
    expect(getBareCrosspostChain({ crosspost: { cid: 'middle-cid', comment: middle } })).toEqual([{ cid: 'middle-cid', comment: middle }, middle.crosspost]);
  });

  it('gives nothing for a crosspost with its own text or files, or for a comment that reposts nothing', () => {
    const crosspost = { cid: 'origin-cid', comment: origin };
    expect(getBareCrosspostChain({ title: 'my take', crosspost })).toEqual([]);
    expect(getBareCrosspostChain({ gallery: [{ htmlTagName: 'img', url: 'https://example.com/cat.jpg' }], crosspost })).toEqual([]);
    expect(getBareCrosspostChain({ content: 'plain' })).toEqual([]);
    expect(getBareCrosspostChain(undefined)).toEqual([]);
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
