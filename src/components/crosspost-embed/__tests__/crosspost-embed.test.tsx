import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CrosspostEmbed from '../crosspost-embed';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

const SOURCE_KEY_ADDRESS = '12D3KooWSourceAuthorKeyAddress';

const baseSource = {
  author: { address: SOURCE_KEY_ADDRESS, displayName: 'Source author', publicKey: SOURCE_KEY_ADDRESS, shortAddress: 'SourceAuthor' },
  cid: 'source-cid',
  communityAddress: 'music-posting.bso',
  content: '\nSource body\n',
  gallery: [{ htmlTagName: 'img', url: 'https://files.example/gallery.png' }],
  isCommunityVerified: false,
  link: 'https://files.example/link.jpg',
  postCid: 'source-cid',
  thumbnailUrl: 'https://board-set.example/thumbnail.jpg',
  timestamp: 1700000000,
  title: 'Source title',
};

const testState = vi.hoisted(() => ({
  sourcesByCid: {} as Record<string, Record<string, any>>,
  mediaInfoCalls: [] as { link?: string; thumbnailUrl?: string }[],
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCrosspost: ({ crosspost }: { crosspost: { cid: string } }) => testState.sourcesByCid[crosspost.cid],
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => [{ address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' }],
}));

vi.mock('../../../hooks/use-comment-media-info', () => ({
  useCommentMediaInfo: (link?: string, thumbnailUrl?: string) => {
    testState.mediaInfoCalls.push({ link, thumbnailUrl });
    return link ? { type: /\.(jpg|png)$/.test(link) ? 'image' : 'webpage', url: link } : undefined;
  },
}));

vi.mock('../../../lib/utils/time-utils', () => ({
  getFormattedDate: (timestamp: number) => `date:${timestamp}`,
}));

vi.mock('../../comment-media/comment-media', () => ({
  default: ({ commentMediaInfo, spoiler }: { commentMediaInfo?: { url: string }; spoiler?: boolean }) =>
    createElement('span', { 'data-spoiler': String(Boolean(spoiler)), 'data-testid': 'media', 'data-url': commentMediaInfo?.url }),
}));

vi.mock('../../markdown/markdown', () => ({
  default: ({ communityAddress, content }: { communityAddress?: string; content?: string }) =>
    createElement('div', { 'data-community-address': communityAddress, 'data-testid': 'markdown' }, content),
}));

let container: HTMLDivElement;
let root: Root;

const renderEmbed = async (source: Record<string, any>, nestedSources: Record<string, Record<string, any>> = {}, spoiler?: boolean) => {
  testState.sourcesByCid = { [source.cid]: source, ...nestedSources };
  await act(async () => {
    root.render(createElement(MemoryRouter, null, createElement(CrosspostEmbed, { crosspost: { cid: source.cid, comment: {} }, spoiler })));
  });
};

const getMediaUrls = () => Array.from(container.querySelectorAll('[data-testid="media"]')).map((node) => node.getAttribute('data-url'));
const getLinkPaths = () => Array.from(container.querySelectorAll('a')).map((link) => link.getAttribute('href'));

describe('CrosspostEmbed', () => {
  beforeEach(() => {
    testState.sourcesByCid = {};
    testState.mediaInfoCalls = [];
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the reposted comment's title, text, files, author and time from its embedded record", async () => {
    await renderEmbed(baseSource);

    expect(container.textContent).toContain('crosspost:');
    expect(container.textContent).toContain('Source title');
    expect(container.textContent).toContain('Source author');
    expect(container.textContent).toContain('(ID: SourceAu)');
    expect(container.textContent).toContain('date:1700000000');
    const markdown = container.querySelector('[data-testid="markdown"]');
    expect(markdown?.textContent).toBe('Source body');
    expect(markdown?.getAttribute('data-community-address')).toBe('music-posting.bso');
    expect(getMediaUrls()).toEqual(['https://files.example/link.jpg', 'https://files.example/gallery.png']);
  });

  it('marks the embed unverified, links only its claimed board and leaves out the board-set thumbnail until the board confirms it', async () => {
    await renderEmbed(baseSource);

    expect(container.textContent).toContain('(crosspost_unverified)');
    expect(getLinkPaths()).toEqual(['/mu']);
    expect(container.textContent).toContain('>>>/mu/');
    expect(testState.mediaInfoCalls.at(-1)).toEqual({ link: 'https://files.example/link.jpg', thumbnailUrl: undefined });
    expect(container.textContent).not.toContain('this_post_was_removed');
    expect(container.textContent).not.toContain('user_deleted_this_post');
  });

  it('links the comment by number and uses the board-set thumbnail once the board confirms it', async () => {
    await renderEmbed({ ...baseSource, isCommunityVerified: true, number: 123 });

    expect(container.textContent).not.toContain('crosspost_unverified');
    expect(getLinkPaths()).toEqual(['/mu/thread/source-cid']);
    expect(container.textContent).toContain('>>>/mu/123');
    expect(testState.mediaInfoCalls.at(-1)?.thumbnailUrl).toBe('https://board-set.example/thumbnail.jpg');
  });

  it.each([
    ['removed', { removed: true }, 'This_post_was_removed.'],
    ['deleted', { deleted: true }, 'user_deleted_this_post'],
    ['purged', { commentModeration: { purged: true } }, 'This_post_was_purged'],
  ])('replaces a %s comment with a placeholder once its board says so', async (_state, update, placeholder) => {
    await renderEmbed({ ...baseSource, ...update, isCommunityVerified: true });

    expect(container.textContent).toContain(placeholder);
    expect(container.textContent).not.toContain('Source title');
    expect(container.querySelector('[data-testid="markdown"]')).toBeNull();
    expect(getMediaUrls()).toEqual([]);
    expect(getLinkPaths()).toEqual(['/mu']);
  });

  it('links the claimed board from the signed record before the store gives it an address', async () => {
    await renderEmbed({ ...baseSource, communityAddress: undefined, communityName: 'music-posting.bso' });

    expect(getLinkPaths()).toEqual(['/mu']);
    expect(container.textContent).toContain('Source title');
  });

  it("identifies an author by the signing key while the author's name is unresolved", async () => {
    const namedAuthor = { ...baseSource.author, address: 'claimed.bso', name: 'claimed.bso', shortAddress: 'claimed.bso' };

    await renderEmbed({ ...baseSource, author: namedAuthor });
    expect(container.textContent).not.toContain('claimed.bso');
    expect(container.textContent).toContain(`(ID: ${SOURCE_KEY_ADDRESS.slice(8, 16)})`);

    await renderEmbed({ ...baseSource, author: { ...namedAuthor, nameResolved: true } });
    expect(container.textContent).toContain('(ID: claimed.bso)');
  });

  it('shows a link with nothing to preview as a line of text instead of a thumbnail', async () => {
    await renderEmbed({ ...baseSource, gallery: undefined, link: 'https://example.com/some/page' });

    expect(getMediaUrls()).toEqual([]);
    const link = container.querySelector('a[href="https://example.com/some/page"]');
    expect(link?.textContent).toBe('https://example.com/some/page');
    expect(link?.parentElement?.textContent).toBe('link: https://example.com/some/page');
  });

  it('falls back to Anonymous and hides the files of a spoilered comment behind the spoiler', async () => {
    await renderEmbed({ ...baseSource, author: { ...baseSource.author, displayName: undefined }, spoiler: true });

    expect(container.textContent).toContain('Anonymous');
    expect(Array.from(container.querySelectorAll('[data-testid="media"]')).map((node) => node.getAttribute('data-spoiler'))).toEqual(['true', 'true']);

    // A spoilered link stays behind the spoiler even when it has nothing to preview.
    await renderEmbed({ ...baseSource, gallery: undefined, link: 'https://example.com/some/page', spoiler: true });
    expect(getMediaUrls()).toEqual(['https://example.com/some/page']);
    expect(container.querySelector('a[href="https://example.com/some/page"]')).toBeNull();
  });

  it('shows the comment a reposted crosspost reposts in turn', async () => {
    await renderEmbed(
      { ...baseSource, crosspost: { cid: 'origin-cid', comment: {} } },
      { 'origin-cid': { ...baseSource, cid: 'origin-cid', content: 'Origin body', gallery: undefined, link: undefined, title: 'Origin title' } },
    );

    const embeds = container.querySelectorAll('[data-crosspost-cid]');
    expect(Array.from(embeds).map((embed) => embed.getAttribute('data-crosspost-cid'))).toEqual(['source-cid', 'origin-cid']);
    expect(embeds[0].contains(embeds[1])).toBe(true);
    expect(embeds[1].textContent).toContain('Origin title');
    expect(embeds[1].textContent).toContain('Origin body');
  });

  it("covers an unmarked comment's files with a spoiler mark from the crosspost that embeds it, at any depth", async () => {
    const getSpoilers = () => Array.from(container.querySelectorAll('[data-testid="media"]')).map((node) => node.getAttribute('data-spoiler'));

    await renderEmbed(baseSource, {}, true);
    expect(getSpoilers()).toEqual(['true', 'true']);

    // a mark on the comment in the middle of a chain covers the comment it reposts, and not the other way round
    await renderEmbed(
      { ...baseSource, gallery: undefined, spoiler: true, crosspost: { cid: 'origin-cid', comment: {} } },
      { 'origin-cid': { ...baseSource, cid: 'origin-cid', gallery: undefined } },
    );
    expect(getSpoilers()).toEqual(['true', 'true']);

    await renderEmbed(
      { ...baseSource, gallery: undefined, crosspost: { cid: 'origin-cid', comment: {} } },
      { 'origin-cid': { ...baseSource, cid: 'origin-cid', gallery: undefined, spoiler: true } },
    );
    expect(getSpoilers()).toEqual(['false', 'true']);
  });
});
