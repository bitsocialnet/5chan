import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { getReplyPageSortType } from '@bitsocial/bitsocial-react-hooks/dist/lib/page-sorts.js';
import PostDesktop from '../post-desktop';
import PostMobile from '../post-mobile';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type TestComment = {
  author?: {
    address?: string;
    displayName?: string;
    shortAddress?: string;
  };
  accountId?: string;
  cid?: string;
  communityAddress?: string;
  content?: string;
  deleted?: boolean;
  flairs?: Array<{ code?: string; text?: string; type?: string }>;
  gallery?: Array<{ alt?: string; height?: number; htmlTagName: string; url: string; width?: number }>;
  index?: number;
  link?: string;
  linkHeight?: number;
  linkWidth?: number;
  number?: number;
  parentCid?: string;
  pendingApproval?: boolean;
  pinned?: boolean;
  postCid?: string;
  approved?: boolean;
  removed?: boolean;
  replyCount?: number;
  replies?: {
    pages?: Record<
      string,
      {
        comments?: TestComment[];
      }
    >;
  };
  state?: string;
  spoiler?: boolean;
  thumbnailUrl?: string;
  timestamp?: number;
  updatedAt?: number;
};

const testState = vi.hoisted(() => ({
  addChallengeMock: vi.fn(),
  accountCommentsByCid: {} as Record<string, TestComment | undefined>,
  communities: {} as Record<string, { challenges?: unknown[] }>,
  flagPolicySubscriptions: [] as Array<string | undefined>,
  directoryEntryByAddress: {} as Record<string, { address: string; directoryCode?: string; features?: Record<string, unknown>; title?: string } | undefined>,
  hasMoreReplies: false,
  gifFrameRequests: vi.fn(),
  freshReplyInputs: [] as TestComment[][],
  moderationOptions: {} as Record<'approve' | 'reject', Record<string, any> | undefined>,
  publishCommentModerationMock: vi.fn(),
  openReplyModalMock: vi.fn(),
  pseudonymityMode: 'none',
  replyComments: [] as Array<TestComment | undefined>,
  setResetFunctionMock: vi.fn(),
  stateString: undefined as string | undefined,
  virtuosoProps: [] as Array<{ defaultItemHeight?: number; heightEstimates?: number[]; itemSize?: unknown }>,
  getVirtuosoStateMock: vi.fn(),
  virtuosoSnapshot: { ranges: [0], scrollTop: 0 },
  restoredVirtuosoStates: [] as Array<{ initialScrollTop?: number; restoreStateFrom?: { ranges: number[]; scrollTop: number } }>,
}));

const getMockPreloadedReplies = (comment?: TestComment, sortType?: string) => {
  if (!comment) {
    return [];
  }

  // Like the hooks, serve a sort from the page that stores it (a complete preloaded page serves every standard sort).
  const pageSortType = getReplyPageSortType(comment as unknown as Comment, sortType);
  const preloadedReplies = pageSortType ? (comment.replies?.pages?.[pageSortType]?.comments ?? []) : [];

  const compatibleReplies: TestComment[] = [];
  for (const reply of preloadedReplies) {
    if (!reply?.communityAddress || reply.communityAddress !== comment.communityAddress) {
      break;
    }
    compatibleReplies.push(reply);
  }

  return compatibleReplies;
};

vi.mock('../../hooks/use-active-account-field', () => ({
  useActiveAccountField: (selector: (account: unknown) => unknown) => selector({ id: 'viewer-account', author: { address: '0xviewer' } }),
}));

vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey, values }: { i18nKey?: string; values?: Record<string, unknown> }) =>
    createElement('span', {}, `${i18nKey ?? 'trans'}:${JSON.stringify(values ?? {})}`),
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', async () => {
  const { resolveReplySortType } = await vi.importActual<typeof import('@bitsocial/bitsocial-react-hooks/dist/lib/page-sorts.js')>(
    '@bitsocial/bitsocial-react-hooks/dist/lib/page-sorts.js',
  );
  return {
    resolveReplySortType,
    isAccountComment: () => false,
    useIsAccountComment: () => false,
    useAccount: () => ({ id: 'viewer-account', author: { address: '0xviewer' } }),
    useAccountComment: (options?: { commentCid?: string }) => (options?.commentCid ? testState.accountCommentsByCid[options.commentCid] : undefined),
    useEditedComment: () => ({ editedComment: undefined }),
    usePublishCommentModeration: (options?: Record<string, any>) => {
      testState.moderationOptions[options?.commentModeration?.approved === true ? 'approve' : 'reject'] = options;
      return {
        error: undefined,
        publishCommentModeration: testState.publishCommentModerationMock,
        state: 'initializing',
      };
    },
    useReplies: ({ comment, sortType }: { comment?: TestComment; sortType?: string }) => {
      testState.replyComments.push(comment);
      return {
        hasMore: testState.hasMoreReplies,
        loadMore: vi.fn(),
        replies: getMockPreloadedReplies(comment, sortType),
      };
    },
  };
});

vi.mock('react-virtuoso', () => ({
  Virtuoso: React.forwardRef(
    (
      {
        components,
        data = [],
        defaultItemHeight,
        heightEstimates,
        itemSize,
        itemContent,
        initialScrollTop,
        restoreStateFrom,
      }: {
        components?: { Footer?: React.ComponentType };
        data?: TestComment[];
        defaultItemHeight?: number;
        heightEstimates?: number[];
        itemSize?: unknown;
        itemContent: (index: number, item: TestComment) => React.ReactNode;
        initialScrollTop?: number;
        restoreStateFrom?: { ranges: number[]; scrollTop: number };
      },
      ref: React.ForwardedRef<{ getState: (cb: (snapshot: { ranges: number[]; scrollTop: number }) => void) => void }>,
    ) => {
      testState.virtuosoProps.push({ defaultItemHeight, heightEstimates, itemSize });
      testState.restoredVirtuosoStates.push({ initialScrollTop, restoreStateFrom });

      React.useImperativeHandle(ref, () => ({
        getState: (cb) => {
          testState.getVirtuosoStateMock();
          cb(testState.virtuosoSnapshot);
        },
      }));

      return createElement(
        'div',
        { 'data-testid': 'virtuoso' },
        data.map((item, index) => createElement('div', { key: item.cid ?? index }, itemContent(index, item))),
        components?.Footer ? createElement(components.Footer) : null,
      );
    },
  ),
}));

vi.mock('../../lib/get-short-address', () => ({
  default: (value?: string) => {
    if (!value) return '';
    if (value.includes('.')) return value;
    if (value.length < 20) return '';
    return value.slice(8, 20);
  },
}));

vi.mock('../post-styles/post-styles.module.css', () => ({
  default: new Proxy(
    {},
    {
      get: (_target, property) => String(property),
    },
  ),
}));

vi.mock('../../lib/utils/media-utils', () => ({
  getCommentFileCount: (comment?: TestComment) => (comment?.link ? 1 : 0) + (comment?.gallery?.length ?? 0),
  getCommentGalleryMediaInfos: (gallery?: TestComment['gallery']) =>
    (gallery ?? []).map((item) => ({ linkHeight: item.height, linkWidth: item.width, type: item.htmlTagName === 'img' ? 'image' : item.htmlTagName, url: item.url })),
  getGalleryFileLineWidth: () => 200,
  getDisplayMediaInfoType: (type?: string) => type ?? 'unknown',
  getHasThumbnail: () => true,
  getMediaDimensions: () => '100x100',
  getPostMediaTypeLabel: (commentMediaInfo: { url?: string } | undefined, resolvedType?: string) =>
    commentMediaInfo?.url?.includes('youtube.com') ? 'YouTube video' : (resolvedType ?? ''),
  getYouTubeEmbedPostMediaFileLink: (commentMediaInfo: { url?: string } | undefined) =>
    commentMediaInfo?.url?.includes('youtube.com') ? 'https://img.youtube.com/vi/abc123/maxresdefault.jpg' : undefined,
}));

vi.mock('../../lib/utils/post-utils', () => ({
  getTextColorForBackground: () => '#fff',
  hashStringToColor: () => '#000',
}));

vi.mock('../../lib/utils/time-utils', () => ({
  getFormattedDate: () => '2026-03-13',
  getFormattedTimeAgo: () => 'moments ago',
}));

vi.mock('../../lib/utils/pending-approval-moderation', () => ({
  approvePendingCommentModeration: { approved: true },
  isPendingApprovalAwaiting: (comment?: TestComment) =>
    comment?.pendingApproval === true && comment?.approved !== true && comment?.approved !== false && !comment?.removed,
  isPendingApprovalRejected: () => false,
  rejectPendingCommentModeration: { approved: false },
}));

vi.mock('../../lib/utils/url-utils', () => ({
  isValidURL: () => true,
  parseHttpUrl: (value: string) => new URL(value),
}));

vi.mock('../../lib/utils/view-utils', () => ({
  isAllView: (pathname: string) => pathname === '/all',
  isModQueueView: (pathname: string) => pathname === '/mod/queue' || pathname.endsWith('/mod/queue'),
  isModView: () => false,
  isPendingPostView: () => false,
  isPostPageView: (pathname: string) => pathname.includes('/thread/'),
  isSearchView: (pathname: string) => pathname === '/search',
  isSubscriptionsView: () => false,
}));

vi.mock('../../stores/use-mod-queue-store', () => ({
  default: (selector?: (state: { getAlertThresholdSeconds: () => number }) => unknown) => {
    const state = {
      getAlertThresholdSeconds: () => 0,
    };

    return selector ? selector(state) : state;
  },
}));

vi.mock('../../hooks/use-directories', () => ({
  findDirectoryByAddress: (_directories: unknown[], address?: string) => (address ? { address, features: {} } : undefined),
  useDirectories: () => [
    { address: 'music-posting.bso', title: '/mu/ - Music' },
    { address: 'anime.example.bso', title: '/a/ - Anime' },
    { address: 'games.example.bso', title: '/v/ - Video Games' },
  ],
}));

vi.mock('../../hooks/use-stable-community', () => ({
  useCommunityField: (address: string | undefined, selector: (community?: { challenges?: unknown[] }) => unknown) => {
    testState.flagPolicySubscriptions.push(address);
    return selector(address ? testState.communities[address] : undefined);
  },
}));

vi.mock('../../hooks/use-directory-entry', () => ({
  useDirectoryEntry: (address?: string) => (address ? testState.directoryEntryByAddress[address] : undefined),
}));

vi.mock('../../lib/utils/route-utils', () => ({
  getBoardPath: (address?: string) => (address ? 'mu' : undefined),
}));

vi.mock('../../hooks/use-author-address-click', () => ({
  default: () => vi.fn(),
}));

vi.mock('../../hooks/use-comment-media-info', () => ({
  useCommentMediaInfo: ({ link }: { link?: string } = {}) =>
    link
      ? {
          patternThumbnailUrl: link.includes('youtube.com') ? 'https://img.youtube.com/vi/abc123/maxresdefault.jpg' : undefined,
          type: link.includes('youtube.com') ? 'iframe' : link.endsWith('.gif') ? 'gif' : 'image',
          url: new URL(link).href,
        }
      : undefined,
}));

vi.mock('../../hooks/use-count-links-in-replies', () => ({
  default: () => 0,
}));

vi.mock('../../hooks/use-fetch-gif-first-frame', () => ({
  default: (url?: string) => {
    testState.gifFrameRequests(url);
    return { status: 'idle' };
  },
}));

vi.mock('../../hooks/use-hide', () => ({
  default: () => ({
    hidden: false,
    hide: vi.fn(),
    unhide: vi.fn(),
  }),
}));

vi.mock('../../hooks/use-state-string', () => ({
  default: () => testState.stateString,
}));

vi.mock('../../hooks/use-scroll-to-reply', () => ({
  default: () => undefined,
}));

vi.mock('../../hooks/use-current-time', () => ({
  useCurrentTime: () => 1_710_000_000,
}));

vi.mock('../../hooks/use-board-pseudonymity-mode', () => ({
  useBoardPseudonymityMode: () => testState.pseudonymityMode,
}));

vi.mock('../comment-content/comment-content', () => ({
  default: ({ appendContent, comment, prependContent }: { appendContent?: React.ReactNode; comment?: TestComment; prependContent?: React.ReactNode }) =>
    createElement('div', { 'data-testid': 'comment-content' }, prependContent, comment?.cid ?? 'missing', appendContent),
}));

vi.mock('../comment-media/comment-media', () => ({
  default: ({
    commentMediaInfo,
    onMediaLoadFailureChange,
    spoilerThumbnail,
  }: {
    commentMediaInfo: { url: string };
    onMediaLoadFailureChange?: (url: string) => void;
    spoilerThumbnail?: string;
  }) =>
    createElement(
      'div',
      {
        'data-testid': 'comment-media',
        'data-spoiler-thumbnail': spoilerThumbnail,
        onClick: () => onMediaLoadFailureChange?.(commentMediaInfo.url),
      },
      'media',
    ),
  MediaLoadFailureInfo: ({ url }: { url: string }) => createElement('a', { 'data-testid': 'media-failure', href: url }),
}));

vi.mock('../edit-menu/edit-menu', () => ({
  default: () => createElement('div', { 'data-testid': 'edit-menu' }, 'edit'),
}));

vi.mock('../failed-publish-notice', () => ({
  default: () => createElement('div', { 'data-testid': 'failed-publish-notice' }, 'failed-publish-notice'),
}));

vi.mock('../../lib/utils/embed-utils', () => ({
  canEmbed: () => false,
}));

vi.mock('../loading-ellipsis/loading-ellipsis', () => ({
  default: ({ string }: { string: string }) => createElement('div', { 'data-testid': 'loading-ellipsis' }, string),
}));

vi.mock('../post-menu-desktop/post-menu-desktop', () => ({
  default: ({ postMenu }: { postMenu: { communityAddress?: string } }) =>
    createElement('div', { 'data-testid': 'post-menu-desktop' }, postMenu.communityAddress ?? 'missing'),
}));

vi.mock('../reply-quote-preview/reply-quote-preview', () => ({
  default: ({ backlinkReply }: { backlinkReply?: TestComment }) => createElement('div', { 'data-testid': 'reply-quote-preview' }, backlinkReply?.cid ?? 'missing'),
}));

vi.mock('../tooltip/tooltip', () => ({
  default: ({ children }: { children?: React.ReactNode }) => createElement(React.Fragment, {}, children),
}));

vi.mock('../../stores/use-special-theme-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../stores/use-special-theme-store')>()),
  shouldShowSnow: () => false,
}));

vi.mock('../../stores/use-reply-modal-store', () => ({
  default: () => ({
    openReplyModal: testState.openReplyModalMock,
  }),
}));

vi.mock('../../stores/use-challenges-store', () => ({
  default: {
    getState: () => ({
      addChallenge: testState.addChallengeMock,
    }),
  },
}));

vi.mock('../../stores/use-feed-reset-store', () => ({
  default: (selector: (state: { setResetFunction: typeof testState.setResetFunctionMock }) => unknown) =>
    selector({
      setResetFunction: testState.setResetFunctionMock,
    }),
}));

vi.mock('../../hooks/use-register-fresh-replies', () => ({
  default: () => undefined,
}));

vi.mock('../../lib/utils/challenge-utils', () => ({
  alertChallengeVerificationFailed: vi.fn(),
}));

vi.mock('../../hooks/use-quoted-by-map', () => ({
  default: () => new Map(),
}));

vi.mock('../../hooks/use-progressive-render', () => ({
  default: (replies: TestComment[]) => replies,
}));

vi.mock('../../hooks/use-fresh-replies', () => ({
  default: (replies: TestComment[]) => {
    testState.freshReplyInputs.push(replies);
    return replies;
  },
}));

vi.mock('../../hooks/use-reply-height-estimates', () => ({
  default: ({ isMobile, replies }: { isMobile: boolean; replies: TestComment[] }) => ({
    defaultItemHeight: isMobile ? 222 : 111,
    heightEstimates: replies.map((_, index) => (isMobile ? 200 : 100) + index),
    itemSize: vi.fn(),
  }),
}));

vi.mock('../../lib/constants', () => ({
  BOARD_REPLIES_PREVIEW_FETCH_SIZE: 5,
  BOARD_REPLIES_PREVIEW_VISIBLE_COUNT: 3,
  REPLIES_PER_PAGE: 20,
}));

vi.mock('../../lib/utils/replies-preview-utils', () => ({
  computeOmittedCount: () => 0,
  filterRepliesForDisplay: (replies: TestComment[]) => replies,
  getPreviewDisplayReplies: (replies: TestComment[]) => [...replies],
  getTotalReplyCount: ({ replyCount }: { replyCount?: number }) => replyCount ?? 0,
  hasEnoughPreviewReplies: ({ replyCount, loadedCount, visibleCount }: { replyCount?: number; loadedCount: number; visibleCount: number }) =>
    loadedCount >= Math.min(visibleCount, replyCount ?? visibleCount),
}));

vi.mock('../../lib/utils/thread-scroll-utils', () => ({
  getThreadTopNavigationState: () => undefined,
  scrollThreadContainerToTop: () => true,
}));

vi.mock('../../hooks/use-delete-failed-post', () => ({
  default: () => ({
    canDeleteFailedPost: false,
    canRetryFailedPost: false,
    isDeletingFailedPost: false,
    isRetryingFailedPost: false,
    onDeleteFailedPost: vi.fn(),
    onRetryFailedPost: vi.fn(),
  }),
}));

vi.mock('../post-mobile/post-menu-mobile/post-menu-mobile', () => ({
  default: ({ postMenu }: { postMenu: { communityAddress?: string } }) =>
    createElement('div', { 'data-testid': 'post-menu-mobile' }, postMenu.communityAddress ?? 'missing'),
}));

vi.mock('../../lib/utils/reply-backlink-utils', () => ({
  getRenderableMobileBacklinks: () => ({
    directReplyBacklinks: [],
    opBacklinks: [],
    quotedReplyBacklinks: [],
  }),
}));

let container: HTMLDivElement;
let root: Root;

const flushEffects = async (count = 3) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const renderWithRoute = async (element: React.ReactNode, initialEntry = '/all') => {
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: [initialEntry] }, element));
  });
  await flushEffects();
};

const makeLegacyThread = (): TestComment => ({
  author: { address: '0xauthor', shortAddress: 'anon' },
  cid: 'post-1',
  content: 'Original post',
  link: 'https://example.com/file.png',
  linkHeight: 100,
  linkWidth: 100,
  number: 1,
  postCid: 'post-1',
  replyCount: 1,
  replies: {
    pages: {
      new: {
        comments: [
          {
            author: { address: '0xreply', shortAddress: 'reply' },
            cid: 'reply-1',
            content: 'Reply',
            number: 2,
            parentCid: 'post-1',
            postCid: 'post-1',
            communityAddress: 'music-posting.bso',
          },
        ],
      },
    },
  },
  communityAddress: 'music-posting.bso',
  timestamp: 1_710_000_000,
});

const makeLegacyThreadWithoutReplies = (): TestComment => ({
  ...makeLegacyThread(),
  replyCount: 0,
  replies: {
    pages: {
      new: {
        comments: [],
      },
    },
  },
});

describe('post community address compatibility', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.accountCommentsByCid = {};
    testState.communities = {};
    testState.flagPolicySubscriptions = [];
    testState.directoryEntryByAddress = {
      'music-posting.bso': { address: 'music-posting.bso', features: {} },
    };
    testState.hasMoreReplies = false;
    testState.freshReplyInputs = [];
    testState.pseudonymityMode = 'none';
    testState.replyComments = [];
    testState.stateString = undefined;
    testState.virtuosoProps = [];
    testState.virtuosoSnapshot = { ranges: [0], scrollTop: 0 };
    testState.restoredVirtuosoStates = [];
    testState.moderationOptions = { approve: undefined, reject: undefined };

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each([PostDesktop, PostMobile])('renders the local notice for unconfirmed pending posts on both layouts', async (Layout) => {
    const post = {
      accountId: 'owner',
      index: 0,
      state: 'unconfirmed',
      publishingState: 'unconfirmed',
      content: 'check the board',
      communityAddress: 'music-posting.bso',
    };
    await renderWithRoute(createElement(Layout, { post }), '/pending/0');
    expect(container.querySelector('[data-testid="failed-publish-notice"]')).not.toBeNull();
  });

  it('renders desktop multiboard posts with only communityAddress and still fetches replies', async () => {
    await renderWithRoute(createElement(PostDesktop, { post: makeLegacyThread() }));

    const primaryRepliesComment = testState.replyComments.find((comment) => comment?.cid === 'post-1');
    expect(primaryRepliesComment?.communityAddress).toBe('music-posting.bso');
    expect(primaryRepliesComment?.replies?.pages?.new?.comments?.[0]?.communityAddress).toBe('music-posting.bso');
    expect(container.querySelector('[data-testid="post-menu-desktop"]')?.textContent).toBe('music-posting.bso');
    expect(document.body.querySelector('a[href="/mu"]')?.textContent).toContain('mu');
    expect(container.querySelector('[data-testid="comment-media"]')).toBeTruthy();
    expect(container.textContent).toContain('reply-1');
  });

  it('renders YouTube media labels without splitting the brand name on desktop', async () => {
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      link: 'https://www.youtube.com/watch?v=abc123',
    };

    await renderWithRoute(createElement(PostDesktop, { post }), '/mu/thread/post-1');

    expect(container.textContent).toContain('(youtube video, 100x100)');
    expect(container.textContent).not.toContain('you tube video');
  });

  it('renders mobile multiboard posts with only communityAddress and still fetches replies', async () => {
    await renderWithRoute(createElement(PostMobile, { post: makeLegacyThread() }));

    const primaryRepliesComment = testState.replyComments.find((comment) => comment?.cid === 'post-1');
    expect(primaryRepliesComment?.communityAddress).toBe('music-posting.bso');
    expect(primaryRepliesComment?.replies?.pages?.new?.comments?.[0]?.communityAddress).toBe('music-posting.bso');
    expect(container.querySelector('[data-testid="post-menu-mobile"]')?.textContent).toBe('music-posting.bso');
    expect(document.body.querySelector('a[href="/mu"]')?.textContent).toContain('Board: mu');
    expect(container.querySelector('[data-testid="comment-media"]')).toBeTruthy();
    expect(container.textContent).toContain('reply-1');
  });

  it('does not fetch a hidden GIF to label the desktop file row', async () => {
    const link = 'https://example.com/private.gif';
    const post = { ...makeLegacyThreadWithoutReplies(), link, spoiler: true };
    await renderWithRoute(createElement(PostDesktop, { post }));
    expect(testState.gifFrameRequests).not.toHaveBeenCalledWith(link);
    await renderWithRoute(createElement(PostDesktop, { post: { ...post, spoiler: false } }));
    expect(testState.gifFrameRequests).toHaveBeenCalledWith(link);
  });

  it('shows mobile load failures for normalized post and reply URLs, then hides stale failures', async () => {
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new.comments?.[0];
    if (!reply) throw new Error('missing fixture reply');
    post.link = 'https://example.com/my photo.jpg';
    reply.link = 'https://EXAMPLE.COM/café.jpg';
    await renderWithRoute(createElement(PostMobile, { post }));
    const files = container.querySelectorAll<HTMLElement>('[data-testid="comment-media"]');
    expect(files).toHaveLength(2);
    await act(async () => files.forEach((file) => file.click()));
    const failedLinks = () => Array.from(container.querySelectorAll('[data-testid="media-failure"]'), (link) => link.getAttribute('href'));
    expect(failedLinks()).toEqual(['https://example.com/my%20photo.jpg', 'https://example.com/caf%C3%A9.jpg']);

    await renderWithRoute(createElement(PostMobile, { post: { ...post, link: 'https://example.com/replacement.jpg' } }));
    expect(failedLinks()).toEqual(['https://example.com/caf%C3%A9.jpg']);
  });

  it.each([
    ['desktop', PostDesktop],
    ['mobile', PostMobile],
  ] as const)('passes each post board spoiler to link and gallery files on %s', async (_label, PostComponent) => {
    const posts = ['anime.example.bso', 'games.example.bso', 'independent.example'].map((communityAddress, index) => ({
      ...makeLegacyThreadWithoutReplies(),
      cid: `spoiler-${index}`,
      communityAddress,
      gallery: [{ htmlTagName: 'img', url: `https://example.com/gallery-${index}.png` }],
      spoiler: true,
    }));

    await renderWithRoute(createElement(React.Fragment, {}, ...posts.map((post) => createElement(PostComponent, { key: post.cid, post }))), '/all');

    expect(Array.from(container.querySelectorAll('[data-testid="comment-media"]'), (media) => media.getAttribute('data-spoiler-thumbnail'))).toEqual([
      'assets/spoilers/a.png',
      'assets/spoilers/a.png',
      'assets/spoilers/v.png',
      'assets/spoilers/v.png',
      'assets/spoiler.png',
      'assets/spoiler.png',
    ]);
  });

  it('renders gallery files after the link file on desktop, each with its own file line', async () => {
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      gallery: [
        { height: 50, htmlTagName: 'img', url: 'https://example.com/gallery/458c5224f50e66cb0525c47b0e8b0726.jpg', width: 80 },
        { htmlTagName: 'video', url: 'https://example.com/gallery/second.webm' },
      ],
    };

    await renderWithRoute(createElement(PostDesktop, { post }), '/mu/thread/post-1');

    const files = container.querySelector('.files');
    expect(files?.querySelectorAll('[data-testid="comment-media"]')).toHaveLength(3);
    const fileLines = [...(files?.querySelectorAll<HTMLElement>('.fileText') ?? [])];
    expect(fileLines.map((line) => line.querySelector('a')?.getAttribute('href'))).toEqual([
      'https://example.com/file.png',
      'https://example.com/gallery/458c5224f50e66cb0525c47b0e8b0726.jpg',
      'https://example.com/gallery/second.webm',
    ]);
    // In a row of files, the link's image reads as a file too, long names are shortened like vichan's, and each
    // line wraps under its thumbnail.
    expect(fileLines.map((line) => line.textContent?.split(' (')[0])).toEqual(['file: file.png', 'file: 458c5224f50e66c⋯.jpg', 'file: second.webm']);
    expect(fileLines[1].querySelector('a')?.title).toBe('458c5224f50e66cb0525c47b0e8b0726.jpg');
    expect(fileLines.every((line) => line.style.getPropertyValue('--file-line-width') === '200px')).toBe(true);
  });

  it('keeps the link label and full line of a desktop post with only a link', async () => {
    await renderWithRoute(createElement(PostDesktop, { post: makeLegacyThreadWithoutReplies() }), '/mu/thread/post-1');

    const fileLine = container.querySelector<HTMLElement>('.fileText');
    expect(fileLine?.textContent).toContain('link: https://example.com/file.png');
    expect(fileLine?.style.getPropertyValue('--file-line-width')).toBe('');
  });

  it('renders desktop reply gallery files and keeps link-only posts out of a files row', async () => {
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new?.comments?.[0];
    if (!reply) {
      throw new Error('missing fixture reply');
    }
    reply.gallery = [{ htmlTagName: 'img', url: 'https://example.com/gallery/reply.jpg' }];

    await renderWithRoute(createElement(PostDesktop, { post }), '/mu/thread/post-1');

    const files = container.querySelectorAll('.files');
    expect(files).toHaveLength(1);
    expect(files[0].closest('[data-cid="reply-1"]')).toBeTruthy();
    expect(files[0].textContent).toContain('reply.jpg');
    expect(container.querySelectorAll('[data-testid="comment-media"]')).toHaveLength(2);
  });

  it('puts the board label on the first gallery file line of a desktop multiboard post without a link', async () => {
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      gallery: [{ htmlTagName: 'img', url: 'https://example.com/gallery/first.jpg' }],
      link: undefined,
    };

    await renderWithRoute(createElement(PostDesktop, { post }));

    const boardLink = document.body.querySelector('a[href="/mu"]');
    expect(boardLink?.closest('.fileText')?.textContent).toContain('first.jpg');
    expect(container.querySelectorAll('[data-testid="comment-media"]')).toHaveLength(1);
  });

  it('renders gallery files on mobile and leaves them out of deleted posts', async () => {
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      gallery: [
        { htmlTagName: 'img', url: 'https://example.com/gallery/first.jpg' },
        { htmlTagName: 'img', url: 'https://example.com/gallery/second.jpg' },
      ],
    };

    await renderWithRoute(createElement(PostMobile, { post }), '/mu/thread/post-1');
    expect(container.querySelector('.files')?.querySelectorAll('[data-testid="comment-media"]')).toHaveLength(3);

    await renderWithRoute(createElement(PostMobile, { post: { ...post, deleted: true } }), '/mu/thread/post-1');
    expect(container.querySelector('[data-testid="comment-media"]')).toBeNull();
  });

  it('renders desktop and mobile replies when the preferred sorts are not published', async () => {
    const post = makeLegacyThread();
    const publishedReplyPage = post.replies?.pages?.new;
    if (!publishedReplyPage) {
      throw new Error('missing fixture reply page');
    }
    post.replies = {
      pages: {
        best: publishedReplyPage,
      },
    };

    await renderWithRoute(createElement(PostDesktop, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('reply-1');

    await renderWithRoute(createElement(PostMobile, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('reply-1');

    await renderWithRoute(createElement(PostDesktop, { post }));
    expect(container.textContent).toContain('reply-1');

    await renderWithRoute(createElement(PostMobile, { post }));
    expect(container.textContent).toContain('reply-1');
  });

  it('hides stale initializing post footers after a thread post has loaded', async () => {
    testState.stateString = 'Initializing';
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      state: 'initializing',
      updatedAt: 1_710_000_100,
    };

    await renderWithRoute(createElement(PostDesktop, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).not.toContain('Initializing');
    expect(container.textContent).toContain('post-1');

    await renderWithRoute(createElement(PostMobile, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).not.toContain('Initializing');
    expect(container.textContent).toContain('post-1');
  });

  it('renders known developer badges and keeps anonymous as the default name on desktop and mobile', async () => {
    const post = {
      ...makeLegacyThread(),
      author: { address: 'bitsocialist.bso', shortAddress: 'bitsocialist.bso' },
    };
    const roles = { 'bitsocialist.bso': { role: 'owner' } };

    await renderWithRoute(createElement(PostDesktop, { post, roles } as any));
    expect(container.textContent).toContain('Anonymous');
    expect(container.textContent).toContain('## 5chan Dev');
    expect(container.querySelector('.capcodeAdminIcon')).toBeTruthy();

    await renderWithRoute(createElement(PostMobile, { post, roles } as any));
    expect(container.textContent).toContain('Anonymous');
    expect(container.textContent).toContain('## 5chan Dev');
    expect(container.querySelector('.capcodeAdminIcon')).toBeTruthy();
  });

  it.each([PostDesktop, PostMobile])('renders flags from signed policies outside the directory without subscribing flagless rows', async (Component) => {
    const address = 'independent.example';
    testState.communities[address] = {
      challenges: [
        { type: 'url/iframe', description: 'Add verified flag assertions to Bitsocial comments.', publicOptions: { allowedFlags: 'pol', requireFlag: 'false' } },
      ],
    };
    const post = { ...makeLegacyThreadWithoutReplies(), communityAddress: address, flairs: [{ text: 'flag:pol:AC' }] };
    await renderWithRoute(createElement(Component, { post } as any));
    expect(container.querySelector('img[title="Anarcho-Capitalist"]')).toBeTruthy();
    expect(testState.flagPolicySubscriptions).toContain(address);
    for (const suppressed of [
      { deleted: true },
      { removed: true },
      { commentModeration: { purged: true } },
      { commentModeration: { flairs: [{ text: '5chan:transferred' }] } },
      { raw: { commentUpdate: { flairs: [{ text: '5chan:transferred' }] } } },
    ]) {
      testState.flagPolicySubscriptions = [];
      await renderWithRoute(createElement(Component, { post: { ...post, ...suppressed } } as any));
      expect(container.querySelector('img[title="Anarcho-Capitalist"]')).toBeNull();
      expect(testState.flagPolicySubscriptions).toEqual([]);
    }
    testState.flagPolicySubscriptions = [];
    await renderWithRoute(createElement(Component, { post: { ...post, flairs: [] } } as any));
    expect(testState.flagPolicySubscriptions).toEqual([]);
  });

  it.each([PostDesktop, PostMobile])('does not enable flag display from unrelated or incomplete challenges', async (Component) => {
    const address = 'independent.example';
    const post = { ...makeLegacyThreadWithoutReplies(), communityAddress: address, flairs: [{ text: 'flag:pol:AC' }] };
    for (const challenge of [
      { type: 'url/iframe', description: 'Another challenge.', publicOptions: { allowedFlags: 'pol', requireFlag: 'false' } },
      { type: 'url/iframe', description: 'Add verified flag assertions to Bitsocial comments.', publicOptions: { allowedFlags: 'pol' } },
    ]) {
      testState.communities[address] = { challenges: [challenge] };
      await renderWithRoute(createElement(Component, { post } as any));
      expect(container.querySelector('img[title="Anarcho-Capitalist"]')).toBeNull();
    }
  });

  it('renders author flags for raw-address posts on non-primary directory candidate boards', async () => {
    testState.directoryEntryByAddress['nothing-is-beyond-our-reach.bso'] = {
      address: 'nothing-is-beyond-our-reach.bso',
      directoryCode: 'pol',
      features: { hasFlags: true },
      title: '/pol/ - Politically Incorrect',
    };
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      communityAddress: 'nothing-is-beyond-our-reach.bso',
      flairs: [{ text: 'flag:pol:AC' }],
    };

    await renderWithRoute(createElement(PostDesktop, { post } as any), '/nothing-is-beyond-our-reach.bso/thread/post-1');
    expect(container.querySelector('img[title="Anarcho-Capitalist"]')).toBeTruthy();

    await renderWithRoute(createElement(PostMobile, { post } as any), '/nothing-is-beyond-our-reach.bso/thread/post-1');
    expect(container.querySelector('img[title="Anarcho-Capitalist"]')).toBeTruthy();
  });

  it('renders the author shortAddress instead of deriving a user ID from the author address', async () => {
    testState.pseudonymityMode = 'per-post';
    const post = {
      ...makeLegacyThreadWithoutReplies(),
      author: { address: 'account-author.bso', shortAddress: 'B2mAZojE' },
    };

    await renderWithRoute(createElement(PostDesktop, { post } as any), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: B2mAZojE');
    expect(container.textContent).not.toContain('account-author.bso');

    await renderWithRoute(createElement(PostMobile, { post } as any), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: B2mAZojE');
    expect(container.textContent).not.toContain('account-author.bso');
  });

  it('keeps the published reply shortAddress when local account reply data has account author identity', async () => {
    testState.pseudonymityMode = 'per-post';
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new?.comments?.[0];
    if (!reply?.cid) {
      throw new Error('missing fixture reply');
    }
    reply.author = { address: 'published-reply-address', shortAddress: 'ReplyKid9' };
    testState.accountCommentsByCid[reply.cid] = {
      ...reply,
      accountId: 'viewer-account',
      author: { address: 'account-author.bso', shortAddress: 'account-author' },
    };

    await renderWithRoute(createElement(PostDesktop, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: ReplyKid');
    expect(container.textContent).not.toContain('ID: account');

    await renderWithRoute(createElement(PostMobile, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: ReplyKid');
    expect(container.textContent).not.toContain('ID: account');
  });

  it('hides account author identity when a cid-matched reply has no published user ID yet', async () => {
    testState.pseudonymityMode = 'per-post';
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new?.comments?.[0];
    if (!reply?.cid) {
      throw new Error('missing fixture reply');
    }
    reply.index = undefined;
    reply.author = {};
    testState.accountCommentsByCid[reply.cid] = {
      ...reply,
      accountId: 'viewer-account',
      author: { address: 'account-author.bso', shortAddress: 'account-author' },
    };

    await renderWithRoute(createElement(PostDesktop, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: Pending');
    expect(container.textContent).not.toContain('ID: account');

    await renderWithRoute(createElement(PostMobile, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: Pending');
    expect(container.textContent).not.toContain('ID: account');
  });

  it('shows a pending ID while published reply author metadata is missing', async () => {
    testState.pseudonymityMode = 'per-post';
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new?.comments?.[0];
    if (!reply) {
      throw new Error('missing fixture reply');
    }
    reply.cid = 'Qmb4NxbRDVVJF7w9QtwXuY94jqGAAx7Thx3JPuofDVPKY1';
    reply.author = {};

    await renderWithRoute(createElement(PostDesktop, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: Pending');

    await renderWithRoute(createElement(PostMobile, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: Pending');
  });

  it('shows a pending ID instead of the account author shortAddress while a reply is publishing', async () => {
    testState.pseudonymityMode = 'per-post';
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new?.comments?.[0];
    if (!reply) {
      throw new Error('missing fixture reply');
    }
    reply.cid = undefined;
    reply.state = 'publishing';
    reply.author = { shortAddress: 'account.author.shortAddress' };

    await renderWithRoute(createElement(PostDesktop, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: Pending');
    expect(container.textContent).not.toContain('account.author.shortAddress');

    await renderWithRoute(createElement(PostMobile, { post, showAllReplies: true }), '/mu/thread/post-1');
    expect(container.textContent).toContain('ID: Pending');
    expect(container.textContent).not.toContain('account.author.shortAddress');
  });

  it.each([
    { hasMoreReplies: false, list: 'plain' },
    { hasMoreReplies: true, list: 'virtualized' },
  ])('does not draw the unread marker under a publishing reply without a cid in the $list reply list', async ({ hasMoreReplies }) => {
    testState.hasMoreReplies = hasMoreReplies;
    const post = makeLegacyThread();
    const reply = post.replies?.pages?.new?.comments?.[0];
    if (!reply) {
      throw new Error('missing fixture reply');
    }
    reply.cid = undefined;
    reply.state = 'publishing';

    for (const PostComponent of [PostDesktop, PostMobile]) {
      await renderWithRoute(createElement(PostComponent, { post, showAllReplies: true }), '/mu/thread/post-1');
      expect(Boolean(container.querySelector('[data-testid="virtuoso"]'))).toBe(hasMoreReplies);
      expect(container.querySelector('.replyContainer')).not.toBeNull();
      expect(container.querySelector('.newPostsMarker')).toBeNull();
    }
  });

  it.each([
    ['desktop thread', PostDesktop, true, '/mu/thread/post-1'],
    ['mobile thread', PostMobile, true, '/mu/thread/post-1'],
    ['desktop board preview', PostDesktop, false, '/mu'],
    ['mobile board preview', PostMobile, false, '/mu'],
  ] as const)("keys the viewer's unpublished replies in the %s reply list", async (_list, PostComponent, showAllReplies, route) => {
    const post = makeLegacyThread();
    const publishedReply = post.replies?.pages?.new?.comments?.[0];
    if (!publishedReply) {
      throw new Error('missing fixture reply');
    }
    const accountReply = { ...publishedReply, cid: undefined, number: undefined, content: 'Pending', timestamp: 1_710_000_100 };
    post.replies = {
      pages: {
        new: { comments: [publishedReply, { ...accountReply, index: 0, state: 'publishing' }, { ...accountReply, index: 1, state: 'failed', timestamp: 1_710_000_200 }] },
      },
    };
    post.replyCount = 3;

    await renderWithRoute(createElement(PostComponent, { post, showAllReplies }), route);

    // React logs its missing-key warning once per test file, so an earlier render here can swallow it.
    // Read the keys React reconciled the reply rows with instead.
    const replyRowKeys = Array.from(container.querySelectorAll('.replyDesktop, .replyMobile'), (reply) => {
      const row = reply.parentElement as (HTMLElement & Record<string, { key?: string | null } | undefined>) | null;
      const fiberProperty = row ? Object.keys(row).find((property) => property.startsWith('__reactFiber$')) : undefined;
      return fiberProperty ? row?.[fiberProperty]?.key : undefined;
    });
    expect(replyRowKeys).toEqual(['reply-1', 'account-comment-0', 'account-comment-1']);
  });

  it('forwards Pretext-backed reply estimates into Virtuoso for desktop and mobile thread views', async () => {
    testState.hasMoreReplies = true;

    await renderWithRoute(createElement(PostDesktop, { post: makeLegacyThread(), showAllReplies: true }), '/mu/thread/post-1');
    expect(testState.virtuosoProps.at(-1)).toEqual({
      defaultItemHeight: 111,
      heightEstimates: [100],
      itemSize: expect.any(Function),
    });

    testState.virtuosoProps = [];
    await renderWithRoute(createElement(PostMobile, { post: makeLegacyThread(), showAllReplies: true }), '/mu/thread/post-1');
    expect(testState.virtuosoProps.at(-1)).toEqual({
      defaultItemHeight: 222,
      heightEstimates: [200],
      itemSize: expect.any(Function),
    });
  });

  it.each([
    ['desktop', PostDesktop],
    ['mobile', PostMobile],
  ] as const)('saves %s reply sizes on departure and restores them on back without snapshotting scroll ticks', async (mode, PostComponent) => {
    const post = { ...makeLegacyThread(), cid: `snapshot-${mode}` };
    const NavigationHarness = () => {
      const location = useLocation();
      const navigate = useNavigate();
      return createElement(
        React.Fragment,
        {},
        createElement('button', { 'data-testid': 'leave-thread', onClick: () => navigate('/') }, 'home'),
        createElement('button', { 'data-testid': 'back-to-thread', onClick: () => navigate(-1) }, 'back'),
        location.pathname.includes('/thread/') ? createElement(PostComponent, { post, showAllReplies: true }) : null,
      );
    };

    await renderWithRoute(createElement(NavigationHarness), `/mu/thread/${post.cid}`);
    expect(container.querySelector('[data-testid="virtuoso"]')).toBeNull();

    // Replies may become virtualized only after loading their first page.
    testState.hasMoreReplies = true;
    await renderWithRoute(createElement(NavigationHarness), `/mu/thread/${post.cid}`);
    expect(container.querySelector('[data-testid="virtuoso"]')).toBeTruthy();

    await act(async () => {
      for (let index = 0; index < 100; index += 1) window.dispatchEvent(new Event('scroll'));
    });
    expect(testState.getVirtuosoStateMock).not.toHaveBeenCalled();

    // Saving after a resize captures the latest item sizes too.
    testState.virtuosoSnapshot = { ranges: [1, 4], scrollTop: 480 };
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(testState.getVirtuosoStateMock).toHaveBeenCalledTimes(1);

    testState.virtuosoSnapshot = { ranges: [2, 5], scrollTop: 1024 };
    await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="leave-thread"]')?.click());
    expect(testState.getVirtuosoStateMock).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="virtuoso"]')).toBeNull();

    window.dispatchEvent(new Event('pagehide'));
    expect(testState.getVirtuosoStateMock).toHaveBeenCalledTimes(2);

    await act(async () => container.querySelector<HTMLButtonElement>('[data-testid="back-to-thread"]')?.click());
    expect(testState.restoredVirtuosoStates.at(-1)).toEqual({
      initialScrollTop: 1024,
      restoreStateFrom: { ranges: [2, 5], scrollTop: 1024 },
    });
  });

  it('preserves unchanged desktop preview inputs and updates them when replies change', async () => {
    const post = makeLegacyThread();
    const reply = post.replies!.pages!.new.comments![0];
    const replyPaginationOverride = { replies: [reply] };

    await renderWithRoute(createElement(PostDesktop, { post, replyPaginationOverride }));
    const firstPreview = testState.freshReplyInputs.at(-1);
    expect(firstPreview).toEqual([reply]);
    testState.freshReplyInputs = [];

    await renderWithRoute(createElement(PostDesktop, { post, replyPaginationOverride }));
    expect(testState.freshReplyInputs.length).toBeGreaterThan(0);
    expect(testState.freshReplyInputs.every((replies) => replies === firstPreview)).toBe(true);

    const updatedReply = { ...reply, cid: 'updated-reply', content: 'Updated preview' };
    await renderWithRoute(createElement(PostDesktop, { post, replyPaginationOverride: { replies: [updatedReply] } }));
    expect(testState.freshReplyInputs.at(-1)).toEqual([updatedReply]);
    expect(testState.freshReplyInputs.at(-1)).not.toBe(firstPreview);
    expect(container.textContent).toContain('updated-reply');
  });

  it.each(['off', 'item-size'] as const)('lays out mobile preview replies before a virtualized feed measures them in %s mode', async (mode) => {
    await renderWithRoute(createElement(PostMobile, { post: makeLegacyThread(), feedVirtualizationModeOverride: mode }));

    const reply = container.querySelector('.replyMobile');
    expect(reply).not.toBeNull();
    expect(reply?.classList.contains('pretextVirtualizedReply')).toBe(true);
  });

  it('keeps deferred mobile preview layout outside virtualized feeds', async () => {
    await renderWithRoute(createElement(PostMobile, { post: makeLegacyThread() }));

    const reply = container.querySelector('.replyMobile');
    expect(reply).not.toBeNull();
    expect(reply?.classList.contains('pretextVirtualizedReply')).toBe(false);
  });

  it('keeps board-card Pretext heights when preview replies are rendered', async () => {
    await renderWithRoute(createElement(PostDesktop, { post: makeLegacyThread() }));
    expect(container.querySelector('.postDesktop')?.getAttribute('data-pretext-height')).toBeTruthy();

    await renderWithRoute(createElement(PostMobile, { post: makeLegacyThread() }));
    expect(container.querySelector('.postMobile')?.getAttribute('data-pretext-height')).toBeTruthy();
  });

  it('keeps board-card Pretext heights for simple cards without preview replies', async () => {
    await renderWithRoute(createElement(PostDesktop, { post: makeLegacyThreadWithoutReplies() }));
    expect(container.querySelector('.postDesktop')?.getAttribute('data-pretext-height')).toBeTruthy();

    await renderWithRoute(createElement(PostMobile, { post: makeLegacyThreadWithoutReplies() }));
    expect(container.querySelector('.postMobile')?.getAttribute('data-pretext-height')).toBeTruthy();
  });

  it('does not show a mod queue age alert for published preview posts on the mod queue route', async () => {
    const publishedPost = {
      ...makeLegacyThread(),
      pendingApproval: false,
      timestamp: 1_700_000_000,
    };

    await renderWithRoute(createElement(PostDesktop, { post: publishedPost, showReplies: false }), '/mod/queue');
    expect(container.textContent).toContain('2026-03-13');
    expect(container.textContent).not.toContain('moments ago');

    await renderWithRoute(createElement(PostMobile, { post: publishedPost, showReplies: false }), '/mod/queue');
    expect(container.textContent).toContain('2026-03-13');
    expect(container.textContent).not.toContain('moments ago');
  });

  it('keeps the mod queue age alert for pending preview posts on the mod queue route', async () => {
    const pendingPost = {
      ...makeLegacyThread(),
      pendingApproval: true,
      timestamp: 1_700_000_000,
    };

    await renderWithRoute(createElement(PostDesktop, { post: pendingPost, showReplies: false }), '/mod/queue');
    expect(container.textContent).toContain('moments ago');

    await renderWithRoute(createElement(PostMobile, { post: pendingPost, showReplies: false }), '/mod/queue');
    expect(container.textContent).toContain('moments ago');
  });

  it('keeps approve and reject next to a failed mod queue moderation on desktop and mobile', async () => {
    const pendingPost = { ...makeLegacyThread(), pendingApproval: true };
    const getButtons = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === label);

    for (const PostComponent of [PostDesktop, PostMobile]) {
      const onApprove = vi.fn();
      const onReject = vi.fn();
      await renderWithRoute(
        createElement(PostComponent, {
          isModQueue: true,
          modQueueError: 'not a moderator',
          modQueueStatus: 'failed',
          onApprove,
          onReject,
          post: pendingPost,
          showReplies: false,
        }),
        '/mod/queue',
      );

      expect(getButtons('approve')).toHaveLength(1);
      expect(getButtons('reject')).toHaveLength(1);
      expect(container.textContent).toContain('failed: not a moderator');

      await act(async () => {
        getButtons('approve')[0]?.click();
      });
      expect(onApprove).toHaveBeenCalledTimes(1);
    }
  });

  it('lets a moderator retry a failed pending approval from the post page on desktop and mobile', async () => {
    const pendingPost = { ...makeLegacyThread(), pendingApproval: true };
    const roles = { '0xviewer': { role: 'moderator' } } as unknown as Comment['roles'];
    const getButtons = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === label);
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    for (const PostComponent of [PostDesktop, PostMobile]) {
      testState.publishCommentModerationMock.mockClear();
      await renderWithRoute(createElement(PostComponent, { post: pendingPost, roles, showReplies: false }), '/mu/thread/post-1');

      await act(async () => {
        getButtons('approve')[0]?.click();
        await Promise.resolve();
      });
      expect(testState.publishCommentModerationMock).toHaveBeenCalledTimes(1);
      expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('publishing');

      await act(async () => {
        testState.moderationOptions.approve?.onError(new Error('not a moderator'));
      });

      expect(getButtons('approve')).toHaveLength(1);
      expect(getButtons('reject')).toHaveLength(1);
      expect(container.textContent).toContain('failed: not a moderator');

      await act(async () => {
        getButtons('approve')[0]?.click();
        await Promise.resolve();
      });
      expect(testState.publishCommentModerationMock).toHaveBeenCalledTimes(2);
      expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('publishing');
    }

    confirmSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });
});
