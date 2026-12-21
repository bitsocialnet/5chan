import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { createInstance } from 'i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CommentContent from '../comment-content';
import { getPostOptionResults } from '../../../lib/utils/post-options-utils';
import { CompleteThreadCidsContext } from '../../../hooks/use-complete-thread-cids';
import englishTranslations from '../../../../public/translations/en/default.json';

const boardStatusI18n = createInstance();
void boardStatusI18n.init({ lng: 'en', resources: { en: { translation: englishTranslations } }, initAsync: false });

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type TestComment = {
  authorBanExpiresAt?: number;
  author?: {
    address?: string;
    community?: {
      banExpiresAt?: number;
    };
  };
  cid?: string;
  commentModeration?: {
    purged?: boolean;
  };
  content?: string;
  deleted?: boolean;
  edit?: {
    content?: string;
    timestamp: number;
  };
  error?: unknown;
  errors?: unknown[];
  number?: number;
  original?: {
    content?: string;
  };
  parentCid?: string;
  pendingApproval?: boolean;
  publishingState?: string;
  postCid?: string;
  quotedCids?: string[];
  raw?: {
    comment?: {
      content?: string;
    };
  };
  reason?: string;
  removed?: boolean;
  state?: string;
  communityAddress?: string;
  crosspost?: { cid: string; comment: Record<string, unknown> };
  spoiler?: boolean;
  timestamp?: number;
};

const testState = vi.hoisted(() => ({
  boardRecord: undefined as Record<string, unknown> | undefined,
  community: {} as { challenges?: unknown },
  useCommunity: vi.fn(),
  commentsByCid: {} as Record<string, TestComment>,
  formattedDate: '2024-01-01 12:00:00',
  formattedTimeAgo: '2 hours ago',
  directories: [
    { address: 'site-feedback.bso', directoryCode: 'q', title: '/q/ - 5chan Feedback' },
    { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
  ],
  isMobile: false,
  params: {} as Record<string, string>,
  pathname: '/mu',
  numberToCid: {} as Record<string, Record<number, string>>,
  postNumbers: {} as Record<string, number>,
  stateString: 'Publishing',
  unavailableCids: new Set<string>(),
}));

vi.mock('react-i18next', async () => {
  const actual = await vi.importActual<typeof import('react-i18next')>('react-i18next');
  return {
    Trans: ({
      components,
      i18nKey,
      values,
    }: {
      components?: Record<number, React.ReactElement<Record<string, unknown>>>;
      i18nKey: string;
      values?: Record<string, unknown>;
    }) =>
      i18nKey === 'board_uses_ai_moderation'
        ? createElement(actual.Trans, { i18n: boardStatusI18n, i18nKey, components })
        : createElement(
            'span',
            { 'data-testid': `trans-${i18nKey}` },
            values?.timestamp ? `${i18nKey}:${values.timestamp}` : i18nKey,
            components?.[1]
              ? React.cloneElement(components[1], {
                  'data-testid': `trans-action-${i18nKey}`,
                  children: i18nKey,
                })
              : null,
          ),
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) => {
        if (key === 'waiting_board_post_check' || key === 'waiting_board_challenge_verification') {
          return boardStatusI18n.t(key);
        }
        if (key === 'reason_reason') {
          return `reason:${options?.reason}`;
        }
        if (key === 'pending_mod_approval_reason') {
          return `pending-reason:${options?.reason}`;
        }
        if (key === 'ban_expires_at') {
          return `ban:${options?.address}:${options?.timestamp}`;
        }
        return key;
      },
    }),
  };
});

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useLocation: () => ({ pathname: testState.pathname }),
    useParams: () => testState.params,
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', async () => {
  const { getAvailablePostSortTypes, getPreloadedPostSortType } = await vi.importActual<typeof import('@bitsocial/bitsocial-react-hooks/dist/lib/page-sorts.js')>(
    '@bitsocial/bitsocial-react-hooks/dist/lib/page-sorts.js',
  );
  return {
    getAvailablePostSortTypes,
    getPreloadedPostSortType,
    useComment: ({ commentCid }: { commentCid?: string }) => (commentCid ? testState.commentsByCid[commentCid] : undefined),
    useCommunity: (options: unknown) => {
      testState.useCommunity(options);
      return testState.community;
    },
  };
});

vi.mock('../../../hooks/use-stable-community', () => ({
  useCommunityField: <T,>(address: string | undefined, selector: (community: unknown) => T) =>
    address && testState.boardRecord ? selector(testState.boardRecord) : undefined,
}));

vi.mock('../../../hooks/use-community-identifiers', () => ({
  useCommunityIdentifier: (address?: string) => (address ? { name: address } : undefined),
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/communities-pages', () => ({
  default: (selector: (state: { comments: Record<string, TestComment> }) => unknown) =>
    selector({
      comments: testState.commentsByCid,
    }),
}));

vi.mock('../../../stores/use-post-number-store', () => ({
  getScopedNumberToCidMap: (numberToCid: Record<string, Record<number, string>>, communityAddress?: string) =>
    communityAddress ? numberToCid[communityAddress] : undefined,
  default: (selector: (state: { cidToNumber: Record<string, number>; numberToCid: Record<string, Record<number, string>> }) => unknown) =>
    selector({
      cidToNumber: testState.postNumbers,
      numberToCid: testState.numberToCid,
    }),
}));

vi.mock('../../../lib/get-short-address', () => ({
  default: (address?: string) => `short:${address}`,
}));

vi.mock('../../../lib/utils/time-utils', () => ({
  getFormattedDate: () => testState.formattedDate,
  getFormattedTimeAgo: () => testState.formattedTimeAgo,
}));

vi.mock('../../../lib/utils/quote-link-utils', async () => ({
  getPurgedQuoteNumbers: (await vi.importActual<typeof import('../../../lib/utils/quote-link-utils')>('../../../lib/utils/quote-link-utils')).getPurgedQuoteNumbers,
  isUnavailableQuoteTarget: (comment?: TestComment) => Boolean(comment?.cid && testState.unavailableCids.has(comment.cid)),
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => testState.directories,
}));

vi.mock('../../../hooks/use-state-string', () => ({
  default: () => testState.stateString,
}));

vi.mock('../../loading-ellipsis/loading-ellipsis', () => ({
  default: ({ string }: { string: string }) => createElement('span', { 'data-testid': 'loading-ellipsis' }, string),
}));

vi.mock('../../error-display/error-display', () => ({
  default: ({ displayMessage, error, inline, showImmediately }: { displayMessage?: string; error?: Error; inline?: boolean; showImmediately?: boolean }) =>
    createElement(
      'button',
      {
        'data-display-message': displayMessage,
        'data-testid': 'error-display',
        'data-inline': String(Boolean(inline)),
        'data-show-immediately': String(Boolean(showImmediately)),
      },
      displayMessage || error?.message || String(error),
    ),
}));

vi.mock('../../reply-quote-preview/reply-quote-preview', () => ({
  default: ({
    isOP,
    isQuotelinkReply,
    isQuotelinkUnavailable,
    quotelinkNumber,
    quotelinkReply,
  }: {
    isOP?: boolean;
    isQuotelinkReply?: boolean;
    isQuotelinkUnavailable?: boolean;
    quotelinkNumber?: number;
    quotelinkReply?: TestComment;
  }) =>
    createElement(
      'span',
      {
        'data-number': quotelinkNumber,
        'data-op': String(Boolean(isOP)),
        'data-testid': isQuotelinkReply ? 'reply-quote-preview' : 'quote-preview',
        'data-unavailable': String(Boolean(isQuotelinkUnavailable)),
      },
      quotelinkReply?.cid || `quote:${quotelinkNumber}`,
    ),
}));

vi.mock('../../crosspost-embed/crosspost-embed', () => ({
  default: ({ crosspost, spoiler }: { crosspost: { cid: string }; spoiler?: boolean }) =>
    createElement('div', { 'data-spoiler': String(Boolean(spoiler)), 'data-testid': 'crosspost-embed' }, crosspost.cid),
}));

vi.mock('../../markdown/markdown', () => ({
  default: ({ content, purgedQuoteNumbers }: { content?: string; purgedQuoteNumbers?: ReadonlySet<number> }) =>
    createElement('div', { 'data-purged-quote-numbers': [...(purgedQuoteNumbers ?? [])].join(','), 'data-testid': 'markdown' }, content),
}));

vi.mock('../../tooltip/tooltip', () => ({
  default: ({ children, content }: { children?: React.ReactNode; content: string }) => createElement('span', { 'data-testid': 'tooltip', title: content }, children),
}));

let container: HTMLDivElement;
let root: Root;

type TestRoleMap = Record<string, { role?: string }>;

const renderContent = async (comment: TestComment, roles?: TestRoleMap) => {
  await act(async () => {
    root.render(createElement(CommentContent, { comment, roles } as any));
  });
};

const renderContentWithProps = async (props: { appendContent?: React.ReactNode; comment: TestComment; prependContent?: React.ReactNode }) => {
  await act(async () => {
    root.render(createElement(CommentContent, props as any));
  });
};

const queryMarkdownText = () => Array.from(container.querySelectorAll('[data-testid="markdown"]')).map((node) => node.textContent ?? '');

describe('CommentContent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.boardRecord = undefined;
    testState.community = {};
    testState.commentsByCid = {};
    testState.formattedDate = '2024-01-01 12:00:00';
    testState.formattedTimeAgo = '2 hours ago';
    testState.isMobile = false;
    testState.params = {};
    testState.pathname = '/mu';
    testState.numberToCid = {};
    testState.postNumbers = {};
    testState.stateString = 'Publishing';
    testState.unavailableCids = new Set<string>();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders quote previews for replies and filters out inline quoted numbers', async () => {
    testState.commentsByCid = {
      'quoted-1': { cid: 'quoted-1', number: 11 },
      'quoted-2': { cid: 'quoted-2', number: 12 },
    };
    testState.postNumbers = {
      'quoted-1': 11,
      'quoted-2': 12,
    };

    await renderContent({
      cid: 'reply-1',
      content: '>>11 already referenced inline',
      parentCid: 'quoted-1',
      postCid: 'post-1',
      quotedCids: ['quoted-1', 'quoted-2'],
    });

    const previews = container.querySelectorAll('[data-testid="reply-quote-preview"]');
    expect(previews).toHaveLength(1);
    expect(previews[0]?.textContent).toBe('quoted-2');
  });

  it('hides the sage marker of replies only on boards whose bump order reads it', async () => {
    const reply = { cid: 'reply-1', communityAddress: 'music-posting.bso', content: 'quiet reply\nsage', parentCid: 'post-1', postCid: 'post-1' };

    await renderContent(reply);
    expect(queryMarkdownText()).toEqual(['quiet reply\nsage']);

    testState.boardRecord = {
      pageSorts: { posts: { active: { name: '@pkcprotocol/active-page-sort', publicOptions: { noBumpKeywords: 'sage' } } } },
      posts: { pages: { active: { comments: [{ cid: 'post-1' }], nextCid: 'next' } }, pageCids: { active: 'first' } },
    };
    await renderContent({ ...reply });
    expect(queryMarkdownText()).toEqual(['quiet reply']);

    await renderContent({ cid: 'post-1', communityAddress: 'music-posting.bso', content: 'thread\nsage', postCid: 'post-1' });
    expect(queryMarkdownText()).toEqual(['thread\nsage']);
  });

  it('drops blank lines around a comment, including those left by a hidden marker', async () => {
    await renderContent({ cid: 'post-1', communityAddress: 'music-posting.bso', content: '\n\n  some text\n\nmore\n\n\n\n \n', postCid: 'post-1' });
    expect(queryMarkdownText()).toEqual(['some text\n\nmore']);

    await renderContent({ cid: 'post-2', communityAddress: 'music-posting.bso', content: '\u3000\u3000∧＿∧\n\u3000（´∀｀）\n\n', postCid: 'post-2' });
    expect(queryMarkdownText()).toEqual(['\u3000\u3000∧＿∧\n\u3000（´∀｀）']);

    testState.boardRecord = {
      pageSorts: { posts: { active: { name: '@pkcprotocol/active-page-sort', publicOptions: { noBumpKeywords: 'sage' } } } },
      posts: { pages: { active: { comments: [{ cid: 'post-1' }], nextCid: 'next' } }, pageCids: { active: 'first' } },
    };
    await renderContent({ cid: 'reply-1', communityAddress: 'music-posting.bso', content: 'quiet reply\n\n\n\nsage', parentCid: 'post-1', postCid: 'post-1' });
    expect(queryMarkdownText()).toEqual(['quiet reply']);
  });

  it('marks quotes of purged same-thread replies once the thread is completely loaded', async () => {
    testState.numberToCid = { 'music-posting.bso': { 158: 'thread-cid', 162: 'reply-162' } };
    testState.postNumbers = { 'thread-cid': 158, 'reply-162': 162 };
    const reply = {
      cid: 'reply-162',
      communityAddress: 'music-posting.bso',
      content: '>>161\nBig if true',
      number: 162,
      parentCid: 'thread-cid',
      postCid: 'thread-cid',
      quotedCids: ['purged-161'],
    };
    const renderInThread = async (completeThreadCids?: ReadonlySet<string>, comment: TestComment = reply, roles?: TestRoleMap) => {
      await act(async () => {
        root.render(createElement(CompleteThreadCidsContext.Provider, { value: completeThreadCids }, createElement(CommentContent, { comment, roles } as any)));
      });
    };
    const getPurgedQuoteNumbersAttribute = () => container.querySelector('[data-testid="markdown"]')?.getAttribute('data-purged-quote-numbers');

    await renderInThread(new Set(['thread-cid', 'reply-162']));
    expect(getPurgedQuoteNumbersAttribute()).toBe('161');

    // While replies may still be unloaded, or when the loaded thread is another one, nothing is known.
    await renderInThread(undefined);
    expect(getPurgedQuoteNumbersAttribute()).toBe('');
    await renderInThread(new Set(['other-thread-cid', 'purged-161']));
    expect(getPurgedQuoteNumbersAttribute()).toBe('');
    // A reply newer than the loaded copy of the thread may quote replies that copy does not have yet.
    await renderInThread(new Set(['thread-cid']));
    expect(getPurgedQuoteNumbersAttribute()).toBe('');

    await renderInThread(new Set(['thread-cid', 'reply-162', 'purged-161']));
    expect(getPurgedQuoteNumbersAttribute()).toBe('');

    // A purged quote whose number was cached before the purge but is not in the text is prepended as unavailable.
    testState.postNumbers = { ...testState.postNumbers, 'purged-150': 150 };
    testState.commentsByCid = { 'purged-150': { cid: 'purged-150', number: 150 } };
    await renderInThread(new Set(['thread-cid', 'reply-162']), { ...reply, quotedCids: ['purged-150'] });
    const prependedQuote = container.querySelector('[data-testid="reply-quote-preview"]');
    expect(prependedQuote?.getAttribute('data-number')).toBe('150');
    expect(prependedQuote?.getAttribute('data-unavailable')).toBe('true');
    testState.commentsByCid = {};

    // Moderator replies render through BBCode, which must pass the numbers on to its Markdown.
    await renderInThread(
      new Set(['thread-cid', 'reply-162']),
      { ...reply, author: { address: '0xmod' }, content: '[b]banned[/b] for >>161' },
      { '0xmod': { role: 'moderator' } },
    );
    expect(container.querySelector('strong')?.textContent).toBe('banned');
    expect(Array.from(container.querySelectorAll('[data-testid="markdown"]')).map((node) => node.getAttribute('data-purged-quote-numbers'))).toContain('161');
  });

  it('shows the reposted comment of a crosspost after the text the crossposter added, and alone when none was added', async () => {
    const crosspost = { cid: 'source-cid', comment: { content: 'Source body' } };

    await renderContent({ cid: 'post-1', content: 'my take', postCid: 'post-1', crosspost });
    // the embed is downloaded on first use
    await act(async () => {
      await import('../../crosspost-embed');
    });

    const blockquote = container.querySelector('blockquote');
    const embed = container.querySelector('[data-testid="crosspost-embed"]');
    expect(embed?.textContent).toBe('source-cid');
    expect(embed?.getAttribute('data-spoiler')).toBe('false');
    expect(blockquote?.lastChild).toBe(embed);
    expect(queryMarkdownText()).toEqual(['my take']);

    await renderContent({ cid: 'post-2', postCid: 'post-2', crosspost });

    expect(container.querySelector('blockquote')?.textContent).toBe('source-cid');

    // the crossposter's spoiler mark reaches the reposted comment's files
    await renderContent({ cid: 'post-3', postCid: 'post-3', spoiler: true, crosspost });

    expect(container.querySelector('[data-testid="crosspost-embed"]')?.getAttribute('data-spoiler')).toBe('true');
  });

  it('leaves the reposted comment out of a removed or deleted crosspost', async () => {
    const crosspost = { cid: 'source-cid', comment: { content: 'Source body' } };

    await renderContent({ cid: 'post-1', postCid: 'post-1', removed: true, crosspost });
    expect(container.querySelector('[data-testid="crosspost-embed"]')).toBeNull();

    await renderContent({ cid: 'post-1', postCid: 'post-1', deleted: true, crosspost });
    expect(container.querySelector('[data-testid="crosspost-embed"]')).toBeNull();
  });

  it('renders prepended content before reply quote previews and markdown', async () => {
    testState.commentsByCid = {
      'quoted-1': { cid: 'quoted-1', number: 11 },
    };
    testState.postNumbers = {
      'quoted-1': 11,
    };

    await renderContentWithProps({
      comment: {
        cid: 'reply-1',
        content: 'body',
        parentCid: 'quoted-1',
        postCid: 'post-1',
      },
      prependContent: createElement('span', { 'data-testid': 'prepend' }, 'failed notice'),
    });

    const blockquote = container.querySelector('blockquote');
    const prepend = container.querySelector('[data-testid="prepend"]');
    const preview = container.querySelector('[data-testid="reply-quote-preview"]');
    const markdown = container.querySelector('[data-testid="markdown"]');

    expect(blockquote?.firstChild).toBe(prepend);
    expect(preview?.textContent).toBe('quoted-1');
    expect(markdown?.textContent).toBe('body');
    expect(blockquote?.querySelectorAll('br')).toHaveLength(1);
  });

  it('renders appended content after markdown with a two-line break separator', async () => {
    await renderContentWithProps({
      appendContent: createElement('span', { 'data-testid': 'append' }, 'media failed'),
      comment: {
        cid: 'post-1',
        content: 'body',
        postCid: 'post-1',
      },
    });

    const blockquote = container.querySelector('blockquote');
    const markdown = container.querySelector('[data-testid="markdown"]');
    const append = container.querySelector('[data-testid="append"]');

    expect(markdown?.textContent).toBe('body');
    expect(append?.textContent).toBe('media failed');
    expect(blockquote?.lastChild).toBe(append);
    expect(blockquote?.querySelectorAll('br')).toHaveLength(2);
  });

  it('renders whitelisted BBCode only for board moderator authors', async () => {
    await renderContent(
      {
        author: { address: '0xmod' },
        cid: 'post-1',
        communityAddress: 'music-posting.bso',
        content: '[b]bold[/b] [color=red][size=24][url=https://example.com]large red[/url][/size][/color] [x]literal[/x]',
        postCid: 'post-1',
      },
      {
        '0xmod': { role: 'moderator' },
      },
    );

    expect(container.querySelector('strong')?.textContent).toBe('bold');
    expect(container.querySelector('[class*="colorRed"]')?.textContent).toBe('large red');
    expect(container.querySelector('[class*="size24"]')?.textContent).toBe('large red');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('https://example.com/');
    expect(container.textContent).toContain('[x]literal[/x]');

    await renderContent(
      {
        author: { address: '0xuser' },
        cid: 'post-2',
        communityAddress: 'music-posting.bso',
        content: '[b]plain[/b]',
        postCid: 'post-2',
      },
      {
        '0xuser': { role: 'user' },
      },
    );

    expect(container.querySelector('strong')).toBeNull();
    expect(queryMarkdownText()).toEqual(['[b]plain[/b]']);
  });

  it('renders code blocks for moderator authors on code-enabled boards', async () => {
    testState.pathname = '/q/thread/post-1';

    await renderContent(
      {
        author: { address: '0xmod' },
        cid: 'post-1',
        communityAddress: 'site-feedback.bso',
        content: 'test [code]bitsocial[/code]',
        postCid: 'post-1',
      },
      {
        '0xmod': { role: 'admin' },
      },
    );

    const code = container.querySelector('code');
    expect(code?.textContent).toBe('bitsocial');
    expect(container.textContent).toContain('test');
    expect(container.textContent).not.toContain('[code]');
  });

  it('waits for role data before rendering role-sensitive BBCode content', async () => {
    const comment = {
      author: { address: '0xmod' },
      cid: 'post-1',
      communityAddress: 'music-posting.bso',
      content: '[color=red]hello[/color]',
      postCid: 'post-1',
    };

    await renderContent(comment);

    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('loading');
    expect(container.textContent).not.toContain('[color=red]');
    expect(queryMarkdownText()).toEqual([]);

    await renderContent(comment, {});

    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
    expect(queryMarkdownText()).toEqual(['[color=red]hello[/color]']);
  });

  it('ignores unsupported BBCode styling values for moderator authors', async () => {
    await renderContent(
      {
        author: { address: '0xmod' },
        cid: 'post-1',
        content: '[color=#ff0000]hex[/color] [color=blue]blue[/color] [url=javascript:alert(1)]bad[/url] [size=huge]huge[/size]',
        postCid: 'post-1',
      },
      {
        '0xmod': { role: 'admin' },
      },
    );

    expect(container.textContent).toContain('hex');
    expect(container.textContent).toContain('blue');
    expect(container.textContent).toContain('bad');
    expect(container.textContent).toContain('huge');
    expect(container.querySelector('[class*="colorRed"]')).toBeNull();
    expect(container.querySelector('[class*="colorBlue"]')).toBeNull();
    expect(container.querySelector('a')).toBeNull();
    expect(container.querySelector('[class*="sizeLarge"]')).toBeNull();
    expect(container.querySelector('[class*="size24"]')).toBeNull();
  });

  it('truncates long comments outside the post view and expands them on demand', async () => {
    const longComment = 'x'.repeat(1105);

    await renderContent({
      cid: 'post-1',
      content: longComment,
      postCid: 'post-1',
    });

    expect(queryMarkdownText()[0]).toHaveLength(1000);

    const expandButton = container.querySelector('[data-testid="trans-action-comment_too_long"]');
    expect(expandButton).toBeTruthy();

    await act(async () => {
      expandButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(queryMarkdownText()[0]).toHaveLength(1105);
  });

  it('labels the post the author was banned for', async () => {
    await renderContent({
      author: {
        community: {
          banExpiresAt: 1700000000,
        },
      },
      authorBanExpiresAt: 1700000000,
      cid: 'post-1',
      communityAddress: 'music-posting.bso',
      content: 'body',
      postCid: 'post-1',
    });

    expect(container.textContent).toContain('(user_banned_for_this_post)');
    expect(container.querySelector('[data-testid="tooltip"]')?.getAttribute('title')).toContain('ban:short:music-posting.bso:2024-01-01 12:00:00');
  });

  it("does not label the banned author's other posts", async () => {
    await renderContent({
      author: {
        community: {
          banExpiresAt: 1700000000,
        },
      },
      cid: 'post-2',
      communityAddress: 'music-posting.bso',
      content: 'body',
      postCid: 'post-2',
    });

    expect(container.textContent).not.toContain('user_banned_for_this_post');
    expect(container.querySelector('[data-testid="tooltip"]')).toBeNull();
  });

  it('renders moderation and deletion states with the expected messaging', async () => {
    await renderContent({
      cid: 'post-1',
      commentModeration: {
        purged: true,
      },
      content: 'ignored',
      postCid: 'post-1',
    });
    expect(container.textContent).toContain('This_post_was_purged');

    await renderContent({
      cid: 'post-2',
      content: 'ignored',
      postCid: 'post-2',
      reason: 'Moved to >>>/int/, this post did not belong to /jp/ ([rules](/rules#jp))',
      removed: true,
    });
    expect(container.textContent).toContain('this_post_was_removed');
    expect(queryMarkdownText()).toEqual(['Reason: Moved to >>>/int/, this post did not belong to /jp/ ([rules](/rules#jp))']);

    await renderContent({
      cid: 'post-3',
      content: 'ignored',
      deleted: true,
      postCid: 'post-3',
      reason: 'self-delete',
    });
    expect(container.textContent).toContain('user_deleted_this_post');
    expect(queryMarkdownText()).toEqual(['Reason: self-delete']);
  });

  it('renders pending approval, ban details, and loading or failed states', async () => {
    await renderContent({
      authorBanExpiresAt: 1_704_067_200,
      cid: 'post-1',
      content: 'queued body',
      pendingApproval: true,
      postCid: 'post-1',
      reason: 'rules violation',
      communityAddress: 'music-posting.bso',
    });

    expect(container.textContent).toContain('pending_mod_approval');
    expect(container.textContent).toContain('pending-reason:rules violation');
    expect(queryMarkdownText()).toEqual(['queued body', 'pending-reason:rules violation']);
    const pendingReasonMarkdown = container.querySelectorAll('[data-testid="markdown"]')[1];
    expect(pendingReasonMarkdown?.parentElement?.className).toContain('pendingApprovalReason');
    const tooltip = container.querySelector('[data-testid="tooltip"]');
    expect(tooltip?.getAttribute('title')).toContain('ban:short:music-posting.bso:2024-01-01 12:00:00');

    testState.stateString = 'Failed to publish';
    await renderContent({
      content: 'still pending',
      postCid: 'post-2',
      state: 'failed',
    });
    expect(container.textContent).not.toContain('Failed to publish');
    expect(container.textContent).toContain('still pending');
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();

    testState.stateString = 'Publishing';
    await renderContent({
      content: 'still pending',
      postCid: 'post-3',
      state: 'publishing',
    });
    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('Publishing');
  });

  it('waits until challenge answers are submitted before showing the AI notice, including on retries', async () => {
    testState.community = {
      challenges: [
        { type: 'url/iframe', description: 'Spamblocker' },
        { type: 'text/plain', description: 'Moderate Bitsocial publications with AI.' },
      ],
    };
    const comment = { content: 'pending reply', parentCid: 'thread-cid', communityAddress: 'nothing-is-beyond-our-reach.bso', state: 'pending' };

    for (const publishingState of ['waiting-challenge', 'waiting-challenge-answers', 'publishing-challenge-answer']) {
      await renderContent({ ...comment, publishingState });
      expect(container.textContent).not.toContain('AI moderation');
    }

    await renderContent({ ...comment, publishingState: 'waiting-challenge-verification' });
    expect(container.textContent).toContain('This board uses AI moderation');

    await renderContent({ ...comment, publishingState: 'waiting-challenge' });
    expect(container.textContent).not.toContain('AI moderation');
  });

  it('explains board checks using only the target board public AI challenge metadata', async () => {
    testState.community = {
      challenges: [
        { type: 'text/plain', description: 'Moderate Bitsocial publications with AI.' },
        { type: 'text/plain', description: 'Moderate Bitsocial publications with AI.', pendingApproval: true },
      ],
    };
    const comment = { content: 'pending post', communityAddress: 'outdoors-posting.bso', state: 'pending' };
    await renderContent({ ...comment, publishingState: 'waiting-challenge' });

    expect(container.textContent).toContain('Waiting for the board to check your post');
    expect(container.textContent).not.toContain('AI moderation');

    await renderContent({ ...comment, publishingState: 'waiting-challenge-verification' });
    expect(container.textContent).toContain('Waiting for the board to verify your challenge answers');
    expect(container.textContent).toContain('This board uses AI moderation to check posts against its rules.');
    const links = container.querySelectorAll('a[href="https://bitsocial.net/apps/ai-moderation-challenge"]');
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute('rel')).toBe('noopener noreferrer');
    // The notice must use the theme link colors, not the browser default blue/purple anchor styling.
    expect(links[0].className).toContain('link');
    expect(testState.useCommunity).toHaveBeenLastCalledWith({ community: { name: 'outdoors-posting.bso' }, onlyIfCached: true });

    testState.community = { challenges: [] };
    await renderContent({ ...comment, publishingState: 'waiting-challenge-verification' });
    expect(container.textContent).toContain('Waiting for the board to verify your challenge answers');
    expect(container.textContent).not.toContain('AI moderation');
  });

  it.each([
    undefined,
    [],
    [null],
    [{ type: 'text/plain', description: 'This board does not use AI moderation.' }],
    [{ type: 'text/plain', description: 'Custom AI challenge' }],
    [{ type: 'url/iframe', description: 'Moderate Bitsocial publications with AI.' }],
    [{ type: 'text/plain', name: '@bitsocial/ai-moderation-challenge' }],
  ])('does not infer AI moderation from absent or unrecognized metadata: %j', async (challenges) => {
    testState.community = { challenges };
    await renderContent({ communityAddress: 'outdoors-posting.bso', publishingState: 'waiting-challenge-verification', state: 'pending' });
    expect(container.textContent).toContain('Waiting for the board to verify your challenge answers');
    expect(container.textContent).not.toContain('This board uses');
  });

  it.each(['publishing-challenge-request', 'waiting-challenge-answers', 'publishing-challenge-answer', 'fetching-community-ipns'])(
    'preserves the existing status during %s without reading moderation metadata',
    async (publishingState) => {
      testState.community = { challenges: [{ type: 'text/plain', description: 'Moderate Bitsocial publications with AI.' }] };
      testState.stateString = publishingState;
      await renderContent({ communityAddress: 'outdoors-posting.bso', publishingState, state: 'pending' });
      expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe(publishingState);
      expect(container.textContent).not.toContain('This board uses');
      expect(testState.useCommunity).not.toHaveBeenCalled();
    },
  );

  it('removes the board-check notice on success and prioritizes a failure over stale waiting state', async () => {
    testState.community = { challenges: [{ type: 'text/plain', description: 'Moderate Bitsocial publications with AI.' }] };
    const comment = { communityAddress: 'outdoors-posting.bso', publishingState: 'waiting-challenge-verification' };
    await renderContent({ ...comment, state: 'pending' });
    expect(container.textContent).toContain('This board uses');

    await renderContent({ ...comment, state: 'failed', error: new Error('Unable to publish') });
    expect(container.textContent).toContain('Unable to publish');
    expect(container.textContent).not.toContain('This board uses');

    await renderContent({ ...comment, cid: 'accepted-post', state: 'succeeded' });
    expect(container.textContent).not.toContain('Waiting for');
    expect(container.textContent).not.toContain('This board uses');
  });

  it('does not show AI moderation without a known publication target', async () => {
    testState.community = { challenges: [{ type: 'text/plain', description: 'Moderate Bitsocial publications with AI.' }] };
    await renderContent({ publishingState: 'waiting-challenge-verification', state: 'pending' });
    expect(container.textContent).toContain('Waiting for the board to verify your challenge answers');
    expect(container.textContent).not.toContain('This board uses');
    expect(testState.useCommunity).toHaveBeenLastCalledWith(undefined);
  });

  it('shows the fortune derived from the post CID instead of a result stored in the comment', async () => {
    testState.pathname = '/b/thread/post-1';
    const timestamp = 1800000000;
    const content = 'body[fortune color=#d302a7]Godly Luck[/fortune]';
    const expectedFortune = getPostOptionResults({ content: '[fortune]', cid: 'post-1', timestamp, directoryCode: 'b', isEdited: false }).fortune;

    await renderContent({ content, postCid: 'post-1', state: 'publishing', timestamp });

    expect(queryMarkdownText()).toEqual(['body']);
    expect(container.querySelector('.fortune')).toBeNull();

    await renderContent({ cid: 'post-1', content, postCid: 'post-1', timestamp });

    expect(queryMarkdownText()).toEqual(['body']);
    expect(container.querySelector('.fortune')?.textContent).toBe(`Your fortune: ${expectedFortune?.text}`);

    await renderContent({ cid: 'post-1', content, edit: { content, timestamp }, postCid: 'post-1', timestamp });

    expect(queryMarkdownText()).toEqual(['body']);
    expect(container.querySelector('.fortune')).toBeNull();

    // A mod's edit of their own post resends the same text with a delete or undelete; it keeps the result.
    const raw = { comment: { content } };
    await renderContent({ cid: 'post-1', content, edit: { content, timestamp }, postCid: 'post-1', raw, timestamp });

    expect(container.querySelector('.fortune')?.textContent).toBe(`Your fortune: ${expectedFortune?.text}`);

    const editedContent = 'edited body[fortune]';
    await renderContent({ cid: 'post-1', content: editedContent, edit: { content: editedContent, timestamp }, postCid: 'post-1', raw, timestamp });

    expect(queryMarkdownText()).toEqual(['edited body']);
    expect(container.querySelector('.fortune')).toBeNull();
  });

  it('shows the dice roll derived from the post CID before the comment on dice boards', async () => {
    testState.pathname = '/tg/thread/post-1';
    const timestamp = 1800000000;
    const expectedDice = getPostOptionResults({ content: '[dice=2d6]', cid: 'post-1', timestamp, directoryCode: 'tg', isEdited: false }).diceText;

    await renderContent({ cid: 'post-1', content: '[dice=2d6]dice body', postCid: 'post-1', timestamp });

    expect(queryMarkdownText()).toEqual(['dice body']);
    expect(container.querySelector('blockquote > strong')?.textContent).toBe(expectedDice);
  });

  it('reads only the post board options in a cross-board preview on a dice board', async () => {
    const { directories } = testState;
    testState.pathname = '/tg/thread/post-1';
    testState.directories = [...directories, { address: 'random.bso', directoryCode: 'b', title: '/b/ - Random' }];
    const expectedFortune = getPostOptionResults({ content: '[fortune]', cid: 'b-post', timestamp: 1800000000, directoryCode: 'b', isEdited: false }).fortune;

    try {
      // /b/ has no dice, so the dice marker stays text on the /tg/ route too, as it reads on /b/ itself.
      await renderContent({ cid: 'b-post', communityAddress: 'random.bso', content: '[dice=1d6]body[fortune]', postCid: 'b-post', timestamp: 1800000000 });

      expect(queryMarkdownText()).toEqual(['[dice=1d6]body']);
      expect(container.querySelector('blockquote > strong')).toBeNull();
      expect(container.querySelector('.fortune')?.textContent).toBe(`Your fortune: ${expectedFortune?.text}`);
    } finally {
      testState.directories = directories;
    }
  });

  it('keeps the fortune stored by a post from before the CID derivation', async () => {
    testState.pathname = '/s5s/thread/post-1';

    await renderContent({ cid: 'post-1', content: 'we remain positive[fortune color=#7fec11]Bad Luck[/fortune]', postCid: 'post-1', timestamp: 1793496024 });

    expect(queryMarkdownText()).toEqual(['we remain positive']);
    expect(container.querySelector<HTMLElement>('.fortune')?.textContent).toBe('Your fortune: Bad Luck');
    expect(container.querySelector<HTMLElement>('.fortune')?.style.color).toBe('rgb(127, 236, 17)');
  });

  it('leaves fortune and dice markers as comment text outside their boards', async () => {
    await renderContent({ cid: 'post-1', content: '[dice=2d6]body[fortune]', postCid: 'post-1', timestamp: 1800000000 });

    expect(queryMarkdownText()).toEqual(['[dice=2d6]body[fortune]']);
    expect(container.querySelector('.fortune')).toBeNull();
  });

  it.each([
    ['unconfirmed', 'unconfirmed', 'post_delivery_unknown'],
    ['succeeded', 'already-published', 'post_already_published'],
  ])('keeps the text and shows a final status instead of a spinner for %s posts without a CID', async (state, publishingState, message) => {
    await renderContent({ state, publishingState, content: 'recoverable text' });
    expect(queryMarkdownText()).toEqual(['recoverable text']);
    expect(container.textContent).toContain(message);
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
  });

  it('keeps the draft beside a cancellation notice without a publishing spinner', async () => {
    testState.stateString = 'Publishing';
    await renderContentWithProps({
      comment: { state: 'pending', publishingState: 'cancellation-pending', content: 'recoverable text' },
      prependContent: createElement('span', null, 'Try saving again'),
    });
    expect(queryMarkdownText()).toEqual(['recoverable text']);
    expect(container.textContent).toContain('Try saving again');
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
  });

  it('renders failed unpublished comment errors through ErrorDisplay', async () => {
    testState.stateString = 'Failed';
    await renderContent({
      content: 'still pending',
      errors: [new Error('spam blocker server error')],
      postCid: 'post-2',
      state: 'failed',
    });

    const errorDisplay = container.querySelector('[data-testid="error-display"]');
    expect(errorDisplay?.textContent).toBe('spam blocker server error');
    expect(errorDisplay?.getAttribute('data-display-message')).toBe('spam blocker server error');
    expect(errorDisplay?.getAttribute('data-inline')).toBe('true');
    expect(errorDisplay?.getAttribute('data-show-immediately')).toBe('true');
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
  });

  it('falls back to a short label for failed unpublished comments without a message', async () => {
    testState.stateString = 'Failed';
    await renderContent({
      content: 'still pending',
      errors: [{ details: { provider: 'gateway', reason: 'timeout' } }],
      postCid: 'post-2',
      state: 'failed',
    });

    const errorDisplay = container.querySelector('[data-testid="error-display"]');
    expect(errorDisplay?.textContent).toBe('Error');
    expect(errorDisplay?.getAttribute('data-display-message')).toBe('Error');
    expect(container.textContent).not.toContain('provider: gateway');
  });
});
