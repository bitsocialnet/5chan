import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ModQueueView from '../mod-queue';
import PostTransferModalHost from '../../../components/post-transfer-modal';
import usePostTransferStore from '../../../stores/use-post-transfer-store';
import { TRASH_BOARD_ADDRESS, TRASH_BOARD_PUBLIC_KEY } from '../../../lib/special-boards';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (callback: () => void | Promise<void>) => void | Promise<void> }).act as (callback: () => void | Promise<void>) => void | Promise<void>;

type TestComment = {
  approved?: boolean;
  archived?: boolean;
  author?: { displayName?: string };
  cid: string;
  commentModeration?: {
    archived?: boolean;
    purged?: boolean;
    removed?: boolean;
  };
  content?: string;
  communityAddress?: string;
  deleted?: boolean;
  flairs?: Array<Record<string, unknown>>;
  link?: string;
  number?: number;
  parentCid?: string;
  pendingApproval?: boolean;
  removed?: boolean;
  spoiler?: boolean;
  timestamp?: number;
  title?: string;
};

const testState = vi.hoisted(() => ({
  account: { author: { address: '0x123', shortAddress: '0x123' }, id: 'account', name: 'main' },
  accounts: [
    { author: { address: '0x123', shortAddress: '0x123' }, id: 'account', name: 'main' },
    { author: { address: '0x999', shortAddress: '0x999' }, id: 'throwaway-account', name: 'throwaway' },
  ],
  accountCommunityAddresses: ['music-posting.bso'],
  addChallengeMock: vi.fn(),
  communityError: null as Error | null,
  createAccountMock: vi.fn(),
  deleteAccountMock: vi.fn(),
  deleteCommentMock: vi.fn(),
  directories: [{ address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' }],
  dismissedCommentCids: [] as string[],
  feed: [] as TestComment[],
  hasMore: false,
  isMobile: false,
  loadMoreMock: vi.fn(),
  moderationOptions: {} as Record<'approve' | 'reject', Record<string, any> | undefined>,
  moderationPublishState: 'initializing',
  moderationPublishStateListeners: new Set<() => void>(),
  publishCommentMock: vi.fn(),
  publishCommentModerationActionMock: vi.fn(),
  publishCommentModerationMock: vi.fn(),
  queuedCommentHistory: [] as TestComment[],
  rememberCommentsInQueueMock: vi.fn(),
  resetMock: vi.fn(),
  setResetFunctionMock: vi.fn(),
  springStartMock: vi.fn(),
  useSpringMock: vi.fn(),
  viewMode: 'compact' as 'compact' | 'feed',
}));

const getModQueueState = () => ({
  dismissedCommentCids: testState.dismissedCommentCids,
  dismissCommentFromQueue: vi.fn(),
  getAlertThresholdSeconds: () => 6 * 60 * 60,
  queuedCommentHistory: testState.queuedCommentHistory,
  rememberCommentsInQueue: testState.rememberCommentsInQueueMock,
  setViewMode: vi.fn(),
  viewMode: testState.viewMode,
});

function useModQueueStoreMock<T>(selector?: (state: ReturnType<typeof getModQueueState>) => T) {
  const state = getModQueueState();
  return selector ? selector(state) : (state as T);
}
useModQueueStoreMock.getState = getModQueueState;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => {
      if (key === 'modQueue.transferTitleWithNumber') return `Move Post No.${options?.number} to /trash/`;
      if (key === 'trash') return 'Trash';
      return key;
    },
  }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', async (importOriginal) => ({
  getCommentMedia: (await importOriginal<typeof import('@bitsocial/bitsocial-react-hooks')>()).getCommentMedia,
  useAccount: () => testState.account,
  useAccounts: () => ({ accounts: testState.accounts }),
  useCommunity: () => ({
    error: testState.communityError,
    roles: {
      '0x123': { role: 'moderator' },
    },
    state: 'succeeded',
  }),
  useCommunities: ({ communities }: { communities?: Array<{ name: string }> } = {}) => ({
    communities: (communities ?? []).map(() => ({
      roles: {
        '0x123': { role: 'moderator' },
      },
    })),
  }),
  useEditedComment: ({ comment }: { comment?: TestComment }) => ({
    editedComment: comment,
    failedEdits: {},
    pendingEdits: {},
    succeededEdits: {},
  }),
  useFeed: () => ({
    feed: testState.feed,
    hasMore: testState.hasMore,
    loadMore: testState.loadMoreMock,
    reset: testState.resetMock,
    state: testState.hasMore ? 'fetching-ipns' : 'succeeded',
  }),
  usePublishCommentModeration: (options?: Record<string, any>) => {
    testState.moderationOptions[options?.commentModeration?.approved === true ? 'approve' : 'reject'] = options;
    // Like the real hook, a publishing state change re-renders the component that uses it.
    const state = React.useSyncExternalStore(subscribeToModerationPublishState, () => testState.moderationPublishState);
    return {
      publishCommentModeration: testState.publishCommentModerationMock,
      state,
    };
  },
}));

vi.mock('@bitsocial/bitsocial-react-hooks/dist/stores/accounts/index.js', () => ({
  default: (
    selector: (state: {
      accounts: Record<string, typeof testState.account>;
      accountsActions: {
        createAccount: typeof testState.createAccountMock;
        deleteAccount: typeof testState.deleteAccountMock;
        deleteComment: typeof testState.deleteCommentMock;
        publishComment: typeof testState.publishCommentMock;
        publishCommentModeration: typeof testState.publishCommentModerationActionMock;
      };
      accountsEditsSummaries: Record<string, Record<string, unknown>>;
      activeAccountId: string;
    }) => unknown,
  ) =>
    selector({
      accounts: { account: testState.account },
      accountsActions: {
        createAccount: testState.createAccountMock,
        deleteAccount: testState.deleteAccountMock,
        deleteComment: testState.deleteCommentMock,
        publishComment: testState.publishCommentMock,
        publishCommentModeration: testState.publishCommentModerationActionMock,
      },
      accountsEditsSummaries: { account: {} },
      activeAccountId: 'account',
    }),
}));

vi.mock('@floating-ui/react', () => ({
  autoUpdate: vi.fn(),
  flip: vi.fn(),
  offset: vi.fn(),
  shift: vi.fn(),
  size: vi.fn(),
  useFloating: () => ({
    floatingStyles: { position: 'fixed' },
    refs: {
      setFloating: () => undefined,
      setReference: () => undefined,
    },
    update: vi.fn(),
  }),
}));

vi.mock('@react-spring/web', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  const normalizeStyle = (style: Record<string, unknown> | undefined) =>
    style
      ? Object.fromEntries(
          Object.entries(style).map(([key, value]) => [
            key,
            typeof value === 'object' && value !== null && 'get' in value && typeof (value as { get: unknown }).get === 'function'
              ? (value as { get: () => unknown }).get()
              : value,
          ]),
        )
      : undefined;

  return {
    animated: {
      div: React.forwardRef(({ style, ...props }: any, ref) => React.createElement('div', { ...props, ref, style: normalizeStyle(style) })),
    },
    useSpring: testState.useSpringMock.mockImplementation(() => [
      {
        left: { get: () => 120 },
        top: { get: () => 50 },
      },
      {
        start: testState.springStartMock,
      },
    ]),
  };
});

vi.mock('@use-gesture/react', () => ({
  useDrag: () => () => ({}),
}));

vi.mock('react-virtuoso', () => ({
  Virtuoso: ({
    components,
    context,
    data = [],
    itemContent,
  }: {
    components?: { Footer?: React.ComponentType<{ context?: unknown }> };
    context?: unknown;
    data?: TestComment[];
    itemContent: (index: number, item: TestComment) => React.ReactNode;
  }) =>
    createElement(
      'div',
      { 'data-testid': 'virtuoso' },
      data.map((item, index) => createElement(React.Fragment, { key: item.cid }, itemContent(index, item))),
      components?.Footer ? createElement(components.Footer, { context }) : null,
    ),
}));

vi.mock('../../../stores/use-mod-queue-store', () => ({
  default: useModQueueStoreMock,
}));

vi.mock('../../../stores/use-feed-reset-store', () => ({
  default: (selector: (state: { setResetFunction: typeof testState.setResetFunctionMock }) => unknown) => selector({ setResetFunction: testState.setResetFunctionMock }),
}));

vi.mock('../../../stores/use-challenges-store', () => {
  const useChallengesStore = () => ({});
  useChallengesStore.getState = () => ({ addChallenge: testState.addChallengeMock });
  return { default: useChallengesStore };
});

vi.mock('../../../hooks/use-account-community-addresses', () => ({
  areStringArraysEqual: (previous: readonly string[] | undefined, next: readonly string[] | undefined) =>
    previous === next || (!!previous && !!next && previous.length === next.length && previous.every((value, index) => value === next[index])),
  useAccountCommunityAddresses: () => testState.accountCommunityAddresses,
}));

vi.mock('../../../hooks/use-community-identifiers', () => ({
  useCommunityIdentifier: (address: string | undefined) => (address ? { name: address } : undefined),
  useCommunityIdentifiers: (addresses: string[]) => addresses.map((address) => ({ name: address })),
}));

vi.mock('../../../hooks/use-current-time', () => ({
  useCurrentTime: () => 100_000,
}));

vi.mock('../../../hooks/use-directories', () => ({
  findDirectoryByAddress: (directories: typeof testState.directories, address: string) =>
    directories.find((directory) =>
      [directory.address, directory.directoryCode, directory.title].some(
        (value) => typeof value === 'string' && value.replace(/(\.bso|\.eth)$/, '') === address.replace(/(\.bso|\.eth)$/, ''),
      ),
    ),
  normalizeBoardAddress: (address: string) => address.replace(/(\.bso|\.eth)$/, ''),
  useDirectories: () => testState.directories,
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../../../components/error-display/error-display', () => ({
  default: ({ error }: { error?: Error }) => createElement('div', { 'data-testid': 'error-display' }, error?.message || 'error'),
}));

vi.mock('../../../components/footer/footer', () => ({
  PageFooterDesktop: ({ firstRow }: { firstRow: React.ReactNode }) => createElement('div', { 'data-testid': 'footer-desktop' }, firstRow),
  PageFooterMobile: ({ children }: { children: React.ReactNode }) => createElement('div', { 'data-testid': 'footer-mobile' }, children),
  StyleOnlyFooterFirstRow: () => createElement('div', { 'data-testid': 'style-footer-row' }),
}));

vi.mock('../../../components/loading-ellipsis/loading-ellipsis', () => ({
  default: ({ string }: { string: string }) => createElement('div', { 'data-testid': 'loading-ellipsis' }, string),
}));

vi.mock('../../../components/tooltip/tooltip', () => ({
  default: ({ children }: { children: React.ReactNode }) => createElement(React.Fragment, {}, children),
}));

vi.mock('../../../components/post', () => ({
  Post: ({
    isModQueue,
    isPublishing,
    modQueueStatus,
    onTransfer,
    post,
    showReplies,
  }: {
    isModQueue?: boolean;
    isPublishing?: boolean;
    modQueueStatus?: string | null;
    onTransfer?: () => void;
    post?: TestComment;
    showReplies?: boolean;
  }) =>
    createElement(
      'div',
      {
        'data-cid': post?.cid,
        'data-content': post?.content,
        'data-is-mod-queue': String(Boolean(isModQueue)),
        'data-is-publishing': String(Boolean(isPublishing)),
        'data-mod-queue-status': modQueueStatus ?? '',
        'data-show-replies': String(Boolean(showReplies)),
        'data-testid': 'mod-queue-feed-post',
      },
      post?.cid ?? 'missing',
      onTransfer ? createElement('button', { type: 'button', onClick: onTransfer }, 'Trash') : null,
    ),
}));

const subscribeToModerationPublishState = (listener: () => void) => {
  testState.moderationPublishStateListeners.add(listener);
  return () => {
    testState.moderationPublishStateListeners.delete(listener);
  };
};

const setModerationPublishState = async (state: string) => {
  await act(async () => {
    testState.moderationPublishState = state;
    testState.moderationPublishStateListeners.forEach((listener) => listener());
  });
};

let container: HTMLDivElement;
let root: Root;

const ModQueueWithLeaveButton = () => {
  const navigate = useNavigate();
  return createElement(
    React.Fragment,
    {},
    createElement('button', { type: 'button', 'data-testid': 'leave-route', onClick: () => navigate('/other') }, 'leave'),
    createElement(ModQueueView),
  );
};

const renderModQueue = async () => {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/mod/queue'] },
        createElement(Routes, {}, createElement(Route, { path: '/mod/queue', element: createElement(ModQueueView) })),
        // The app layout renders the transfer modal outside the routes.
        createElement(PostTransferModalHost),
      ),
    );
  });
};

const renderModQueueWithOtherRoute = async () => {
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/mod/queue'] },
        createElement(
          Routes,
          {},
          createElement(Route, { path: '/mod/queue', element: createElement(ModQueueWithLeaveButton) }),
          createElement(Route, {
            path: '/other',
            element: createElement('div', {}, createElement(Link, { to: '/mod/queue' }, 'queue'), createElement('span', {}, 'other route')),
          }),
        ),
        createElement(PostTransferModalHost),
      ),
    );
  });
};

describe('ModQueueView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.account = { author: { address: '0x123', shortAddress: '0x123' }, id: 'account', name: 'main' };
    testState.accounts = [
      { author: { address: '0x123', shortAddress: '0x123' }, id: 'account', name: 'main' },
      { author: { address: '0x999', shortAddress: '0x999' }, id: 'throwaway-account', name: 'throwaway' },
    ];
    testState.accountCommunityAddresses = ['music-posting.bso'];
    testState.communityError = null;
    testState.directories = [{ address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' }];
    testState.dismissedCommentCids = [];
    testState.feed = [];
    testState.hasMore = false;
    testState.isMobile = false;
    testState.createAccountMock.mockResolvedValue(undefined);
    testState.deleteAccountMock.mockResolvedValue(undefined);
    testState.publishCommentMock.mockResolvedValue({ index: 12 });
    // Transfer moderations only count once verified, so the default mock accepts each one.
    testState.publishCommentModerationActionMock.mockImplementation(
      async (options: { onChallengeVerification?: (verification: unknown, moderation: unknown) => Promise<void> }) => {
        await options.onChallengeVerification?.({ challengeSuccess: true }, {});
      },
    );
    testState.queuedCommentHistory = [];
    testState.springStartMock.mockReset();
    testState.useSpringMock.mockReset();
    testState.useSpringMock.mockImplementation(() => [
      {
        left: { get: () => 120 },
        top: { get: () => 50 },
      },
      {
        start: testState.springStartMock,
      },
    ]);
    testState.viewMode = 'compact';
    testState.moderationOptions = { approve: undefined, reject: undefined };
    testState.moderationPublishState = 'initializing';
    usePostTransferStore.setState({ activeTransferAccountId: null, activeTransferComment: null, transferStates: {} });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    document.body.style.userSelect = '';
    document.body.style.webkitUserSelect = '';
  });

  it('keeps the compact table visible with the empty state while an empty mod queue continues loading', async () => {
    testState.hasMore = true;

    await renderModQueue();

    const text = container.textContent ?? '';
    expect(text).toContain('No.');
    expect(text).toContain('excerpt');
    expect(text).toContain('queue_is_empty');
    expect(text.indexOf('No.')).toBeLessThan(text.indexOf('queue_is_empty'));
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
  });

  it('does not render a loading footer for an empty all-boards mod queue', async () => {
    testState.accountCommunityAddresses = ['music-posting.bso', 'tech-posting.bso'];
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.hasMore = true;

    await renderModQueue();

    expect(container.textContent).toContain('queue_is_empty');
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
  });

  it('keeps the empty queue state quiet when background community metadata fails', async () => {
    testState.communityError = new Error('community unavailable');
    testState.hasMore = true;

    await renderModQueue();

    expect(container.textContent).toContain('queue_is_empty');
    expect(container.querySelector('[data-testid="error-display"]')).toBeNull();
    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
  });

  it('shows a generic continuing load state after a queue item appears', async () => {
    testState.hasMore = true;
    testState.feed = [
      {
        cid: 'pending-reply',
        communityAddress: 'music-posting.bso',
        content: 'pending reply body',
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const loadingTexts = Array.from(container.querySelectorAll('[data-testid="loading-ellipsis"]')).map((element) => element.textContent);
    expect(container.textContent).toContain('pending reply body');
    expect(loadingTexts).toContain('looking_for_more_posts');
  });

  it('keeps the footer error visible when local queue history is shown while the live feed is empty', async () => {
    testState.communityError = new Error('community unavailable');
    testState.hasMore = true;
    testState.queuedCommentHistory = [
      {
        approved: true,
        cid: 'approved-history',
        communityAddress: 'music-posting.bso',
        content: 'recently approved body',
        pendingApproval: false,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const loadingTexts = Array.from(container.querySelectorAll('[data-testid="loading-ellipsis"]')).map((element) => element.textContent);
    expect(container.textContent).toContain('recently approved body');
    expect(container.querySelector('[data-testid="error-display"]')?.textContent).toBe('community unavailable');
    expect(loadingTexts).toContain('looking_for_more_posts');
  });

  it('keeps the settled queue visible until the refreshed queue finishes rebuilding', async () => {
    testState.viewMode = 'feed';
    const rejectedComment = {
      cid: 'just-rejected',
      communityAddress: 'music-posting.bso',
      content: 'just rejected body',
      pendingApproval: true,
      timestamp: 90_000,
    };
    const nextComment = {
      cid: 'next-pending',
      communityAddress: 'music-posting.bso',
      content: 'next pending body',
      pendingApproval: true,
      timestamp: 89_000,
    };
    const lastComment = {
      cid: 'last-pending',
      communityAddress: 'music-posting.bso',
      content: 'last pending body',
      pendingApproval: true,
      timestamp: 88_000,
    };
    testState.feed = [rejectedComment, nextComment, lastComment];
    const getRenderedFeedCids = () => Array.from(container.querySelectorAll('[data-testid="mod-queue-feed-post"]')).map((post) => post.getAttribute('data-cid'));

    await renderModQueue();

    expect(getRenderedFeedCids()).toEqual(['just-rejected', 'next-pending', 'last-pending']);

    testState.feed = [];
    testState.hasMore = true;
    testState.queuedCommentHistory = [{ ...rejectedComment, approved: false, pendingApproval: false }];
    await renderModQueue();

    expect(getRenderedFeedCids()).toEqual(['just-rejected', 'next-pending', 'last-pending']);

    testState.feed = [nextComment];
    await renderModQueue();

    expect(getRenderedFeedCids()).toEqual(['just-rejected', 'next-pending', 'last-pending']);

    testState.feed = [nextComment, lastComment];
    testState.hasMore = false;
    await renderModQueue();

    expect(getRenderedFeedCids()).toEqual(['next-pending', 'last-pending', 'just-rejected']);

    testState.account = { author: { address: '0x456', shortAddress: '0x456' }, id: 'other-account', name: 'other' };
    testState.feed = [
      {
        cid: 'other-account-pending',
        communityAddress: 'music-posting.bso',
        content: 'other account pending body',
        pendingApproval: true,
        timestamp: 87_000,
      },
    ];
    testState.hasMore = true;
    await renderModQueue();

    expect(getRenderedFeedCids()).toEqual(['other-account-pending', 'just-rejected']);
    expect(getRenderedFeedCids()).not.toContain('next-pending');
    expect(getRenderedFeedCids()).not.toContain('last-pending');
  });

  it('keeps the compact table visible and renders the empty state under its header after loading', async () => {
    testState.hasMore = false;

    await renderModQueue();

    const text = container.textContent ?? '';
    expect(text).toContain('No.');
    expect(text).toContain('excerpt');
    expect(text).toContain('queue_is_empty');
    expect(text.indexOf('No.')).toBeLessThan(text.indexOf('queue_is_empty'));
  });

  it('resets the board summary selection to all after leaving and returning to the route', async () => {
    testState.accountCommunityAddresses = ['music-posting.bso', 'sports-posting.bso'];
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'sports-posting.bso', directoryCode: 'sp', title: '/sp/ - Sports' },
    ];
    testState.feed = [
      {
        cid: 'music-pending',
        communityAddress: 'music-posting.bso',
        content: 'music pending body',
        pendingApproval: true,
        timestamp: 90_000,
      },
      {
        cid: 'sports-pending',
        communityAddress: 'sports-posting.bso',
        content: 'sports pending body',
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueueWithOtherRoute();

    const musicButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('mu'));
    expect(musicButton).toBeTruthy();

    await act(async () => {
      musicButton?.click();
    });

    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('mu'))?.className).toContain(
      'boardSummaryLinkSelected',
    );

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[data-testid="leave-route"]')?.click();
    });
    expect(container.textContent).toContain('other route');

    await act(async () => {
      container.querySelector<HTMLAnchorElement>('a[href="/mod/queue"]')?.click();
    });

    const allButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('all'));
    expect(allButton?.className).toContain('boardSummaryLinkSelected');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('mu'))?.className).not.toContain(
      'boardSummaryLinkSelected',
    );
  });

  it('keeps an open transfer when the board filter changes', async () => {
    testState.accountCommunityAddresses = ['music-posting.bso', 'sports-posting.bso'];
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'sports-posting.bso', directoryCode: 'sp', title: '/sp/ - Sports' },
    ];
    testState.feed = [
      { cid: 'music-pending', communityAddress: 'music-posting.bso', content: 'music pending body', number: 3, pendingApproval: true, timestamp: 90_000 },
      { cid: 'sports-pending', communityAddress: 'sports-posting.bso', content: 'sports pending body', number: 4, pendingApproval: true, timestamp: 90_000 },
    ];

    await renderModQueue();
    // The transfer may have been opened anywhere, such as a thread's edit menu; the filter only narrows the queue.
    await act(async () => {
      usePostTransferStore.getState().openTransfer(testState.feed[1] as any, 'account');
    });
    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);

    const musicButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent?.includes('mu'));
    await act(async () => {
      musicButton?.click();
    });

    expect(musicButton?.className).toContain('boardSummaryLinkSelected');
    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);
  });

  it('opens a full floating post preview from a compact excerpt hover', async () => {
    testState.feed = [
      {
        cid: 'pending-reply',
        communityAddress: 'music-posting.bso',
        content: 'pending reply body',
        number: 7,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const excerptLink = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent === 'pending reply body');
    expect(excerptLink).toBeTruthy();
    expect(document.body.querySelector('[data-mod-queue-excerpt-preview="true"]')).toBeNull();

    await act(async () => {
      excerptLink?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });

    const previewPost = document.body.querySelector('[data-mod-queue-excerpt-preview="true"] [data-testid="mod-queue-feed-post"]');
    expect(previewPost?.getAttribute('data-cid')).toBe('pending-reply');
    // Rendered like a quote-link hover preview: a clean read-only Post, not the
    // mod-queue feed layout (no leading <hr>, no inline approve/reject buttons).
    expect(previewPost?.getAttribute('data-is-mod-queue')).toBe('false');
    expect(previewPost?.getAttribute('data-show-replies')).toBe('false');
  });

  it('moves a queued post to /trash/ with a temporary account', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
      { address: 'anime-posting.bso', directoryCode: 'a', title: '/a/ - Anime & Manga' },
    ];
    testState.feed = [
      {
        author: { displayName: 'Original name' },
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        flairs: [{ text: 'flag:country:auto', type: 'country' }, { text: 'flash:loop' }],
        link: 'https://example.com/image.png',
        number: 8,
        pendingApproval: true,
        spoiler: true,
        timestamp: 90_000,
        title: 'Wrong board',
      },
    ];

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    expect(transferButton).toBeTruthy();

    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.textContent).toContain('Move Post No.8 to /trash/');
    expect(dialog?.textContent).toContain('/trash/ - Off-topic');
    expect(dialog?.textContent).not.toContain('/g/ - Technology');
    expect(dialog?.textContent).not.toContain('/a/ - Anime & Manga');
    expect(dialog?.textContent).toContain('modQueue.transferRecreateNotice');
    expect(dialog?.textContent).toContain('modQueue.transferRepliesNotice');
    expect(dialog?.textContent).toContain('modQueue.transferTemporaryAccountNotice');
    expect(dialog?.textContent).not.toContain('modQueue.transferAccount');
    expect(dialog?.querySelector('select')).toBeNull();
    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');
    expect(submitButton?.disabled).toBe(false);

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    expect(testState.createAccountMock).toHaveBeenCalledTimes(1);
    const temporaryAccountName = testState.createAccountMock.mock.calls[0][0];
    expect(temporaryAccountName).toEqual(expect.stringMatching(/^5chan-transfer-wrong-bo-/));
    expect(testState.publishCommentMock).toHaveBeenCalledTimes(1);
    const [payload, accountName] = testState.publishCommentMock.mock.calls[0];
    expect(accountName).toBe(temporaryAccountName);
    expect(payload).toMatchObject({
      communityAddress: TRASH_BOARD_ADDRESS,
      communityName: TRASH_BOARD_ADDRESS,
      communityPublicKey: TRASH_BOARD_PUBLIC_KEY,
      content: 'belongs on tech',
      flairs: [{ text: 'flash:loop' }],
      link: 'https://example.com/image.png',
      spoiler: true,
      title: 'Wrong board',
    });
    expect(payload.author).toBeUndefined();
    expect(typeof payload.onChallengeVerification).toBe('function');

    await act(async () => {
      await payload.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'transferred-post', number: 12 } }, { cid: 'transferred-post' });
      await Promise.resolve();
    });

    expect(testState.publishCommentModerationActionMock).toHaveBeenCalledTimes(2);
    expect(testState.publishCommentModerationActionMock.mock.calls[0][0]).toMatchObject({
      commentCid: 'transferred-post',
      communityAddress: TRASH_BOARD_ADDRESS,
      communityName: TRASH_BOARD_ADDRESS,
      communityPublicKey: TRASH_BOARD_PUBLIC_KEY,
      commentModeration: {
        flairs: [{ text: 'flash:loop' }, { text: '5chan:transferred' }],
      },
    });
    expect(testState.publishCommentModerationActionMock.mock.calls[1][0]).toMatchObject({
      commentCid: 'wrong-board-post',
      communityAddress: 'music-posting.bso',
      commentModeration: {
        approved: false,
        reason: 'Moved to >>>/trash/12, this post did not belong to /mu/ ([rules](/rules#mu))',
      },
    });
    expect(testState.deleteAccountMock).toHaveBeenCalledWith(temporaryAccountName);
    expect(dialog?.textContent).toContain('modQueue.transferSuccess');
    const targetPostLink = Array.from(dialog?.querySelectorAll<HTMLAnchorElement>('a') ?? []).find((link) => link.textContent === '>>>/trash/12');
    expect(targetPostLink?.getAttribute('href')).toBe('/trash/thread/transferred-post');
    expect(submitButton?.disabled).toBe(true);
    expect(testState.rememberCommentsInQueueMock).toHaveBeenCalledWith([
      expect.objectContaining({
        approved: false,
        cid: 'wrong-board-post',
        pendingApproval: false,
      }),
    ]);
    expect(container.textContent).toContain('rejected');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => ['approve', 'reject', 'Trash'].includes(button.textContent ?? ''))).toBe(
      false,
    );

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    expect(testState.createAccountMock).toHaveBeenCalledTimes(1);
    expect(testState.publishCommentMock).toHaveBeenCalledTimes(1);
    expect(testState.publishCommentModerationActionMock).toHaveBeenCalledTimes(2);
  });

  it('unlocks the transfer modal when trash challenge verification fails', async () => {
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on trash',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];
    let resolveDeleteAccount: () => void = () => undefined;
    testState.deleteAccountMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDeleteAccount = resolve;
        }),
    );

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');
    const closeButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.textContent === 'close');

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    const temporaryAccountName = testState.createAccountMock.mock.calls[0][0];
    const [payload] = testState.publishCommentMock.mock.calls[0];
    payload._onPendingCommentIndex(12);
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    let verificationPromise: Promise<void> | undefined;
    await act(async () => {
      verificationPromise = payload.onChallengeVerification({ challengeSuccess: false, reason: 'try again' }, { cid: 'failed-trash-post' });
      await Promise.resolve();
    });

    expect(alertSpy).toHaveBeenCalledTimes(1);
    expect(testState.deleteCommentMock).toHaveBeenCalledWith(12, temporaryAccountName);
    expect(testState.deleteAccountMock).toHaveBeenCalledWith(temporaryAccountName);
    expect(container.textContent).toContain('publishing');
    expect(closeButton?.disabled).toBe(true);
    expect(submitButton?.disabled).toBe(true);

    await act(async () => {
      resolveDeleteAccount();
      await verificationPromise;
      await Promise.resolve();
    });

    expect(dialog?.querySelector('[data-testid="error-display"]')?.textContent).toBe('try again');
    expect(container.textContent).not.toContain('publishing');
    expect(closeButton?.disabled).toBe(false);
    expect(submitButton?.disabled).toBe(false);
    expect(testState.publishCommentModerationActionMock).not.toHaveBeenCalled();
    alertSpy.mockRestore();
  });

  it('keeps post-acceptance transfer finalization failures from being retried', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];
    testState.publishCommentModerationActionMock.mockRejectedValueOnce(new Error('target marker failed'));

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.querySelector('select')).toBeNull();
    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    const [payload] = testState.publishCommentMock.mock.calls[0];
    await act(async () => {
      await payload.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'transferred-post' } }, { cid: 'transferred-post' });
      await Promise.resolve();
    });

    expect(dialog?.querySelector('[data-testid="error-display"]')?.textContent).toBe('target marker failed');
    expect(submitButton?.disabled).toBe(true);
    expect(testState.deleteAccountMock).toHaveBeenCalled();

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    expect(testState.publishCommentMock).toHaveBeenCalledTimes(1);

    const closeButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.textContent === 'close');
    await act(async () => {
      closeButton?.click();
    });

    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => button.textContent === 'Trash')).toBe(false);
  });

  it('awaits transfer publish rollback before enabling retry', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];
    let resolveDeleteAccount: () => void = () => undefined;
    testState.deleteAccountMock.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveDeleteAccount = resolve;
        }),
    );

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.querySelector('select')).toBeNull();
    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    const temporaryAccountName = testState.createAccountMock.mock.calls[0][0];
    const [payload] = testState.publishCommentMock.mock.calls[0];
    payload._onPendingCommentIndex(12);
    let onErrorPromise: Promise<void> | undefined;
    await act(async () => {
      onErrorPromise = payload.onError(new Error('publish failed'));
      await Promise.resolve();
    });

    expect(testState.deleteCommentMock).toHaveBeenCalledWith(12, temporaryAccountName);
    expect(testState.deleteAccountMock).toHaveBeenCalledWith(temporaryAccountName);
    expect(dialog?.textContent).toContain('publishing');
    expect(submitButton?.disabled).toBe(true);

    await act(async () => {
      resolveDeleteAccount();
      await onErrorPromise;
      await Promise.resolve();
    });

    expect(dialog?.querySelector('[data-testid="error-display"]')?.textContent).toBe('publish failed');
    expect(dialog?.textContent).not.toContain('publishing');
    expect(submitButton?.disabled).toBe(false);
  });

  it('only allows one transfer modal to be open from the mod queue', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
      {
        cid: 'also-wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'also belongs on tech',
        number: 9,
        pendingApproval: true,
        timestamp: 91_000,
      },
    ];

    await renderModQueue();

    let transferButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Trash');
    expect(transferButtons).toHaveLength(2);

    await act(async () => {
      transferButtons[0]?.click();
    });

    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);
    transferButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Trash');
    expect(transferButtons).toHaveLength(1);

    await act(async () => {
      transferButtons[0]?.click();
    });

    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    const closeButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.textContent === 'close');
    await act(async () => {
      closeButton?.click();
    });

    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(0);
    transferButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Trash');
    expect(transferButtons).toHaveLength(2);
  });

  it('keeps the transfer lock while a hidden active item is still publishing', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    const activeComment = {
      cid: 'wrong-board-post',
      communityAddress: 'music-posting.bso',
      content: 'belongs on tech',
      number: 8,
      pendingApproval: true,
      timestamp: 90_000,
    };
    const remainingComment = {
      cid: 'also-wrong-board-post',
      communityAddress: 'music-posting.bso',
      content: 'also belongs on tech',
      number: 9,
      pendingApproval: true,
      timestamp: 91_000,
    };
    testState.feed = [activeComment, remainingComment];

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.querySelector('select')).toBeNull();
    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });
    const [payload] = testState.publishCommentMock.mock.calls[0];

    testState.feed = [remainingComment];
    await renderModQueue();

    // The modal is not tied to the hidden row, so it stays open and keeps the lock while it publishes.
    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Trash')).toHaveLength(0);

    await act(async () => {
      await payload.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'transferred-post' } }, { cid: 'transferred-post' });
      await Promise.resolve();
    });

    expect(dialog?.textContent).toContain('modQueue.transferSuccess');
    const closeButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.textContent === 'close');
    await act(async () => {
      closeButton?.click();
    });

    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Trash')).toHaveLength(1);
  });

  it('keeps a publishing transfer when its row unmounts and mounts again', async () => {
    const activeComment = {
      cid: 'wrong-board-post',
      communityAddress: 'music-posting.bso',
      content: 'belongs on trash',
      number: 8,
      pendingApproval: true,
      timestamp: 90_000,
    };
    const remainingComment = {
      cid: 'other-post',
      communityAddress: 'music-posting.bso',
      content: 'stays in the queue',
      number: 9,
      pendingApproval: true,
      timestamp: 91_000,
    };
    testState.feed = [activeComment, remainingComment];

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });
    const submitButton = Array.from(
      document.body.querySelector('[role="dialog"][aria-labelledby="post-transfer-title"]')?.querySelectorAll<HTMLButtonElement>('button') ?? [],
    ).find((button) => button.type === 'submit');
    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });
    const [payload] = testState.publishCommentMock.mock.calls[0];

    // The row unmounts (scrolled out of a virtualized list, view switch, or a feed refresh) and comes back.
    testState.feed = [remainingComment];
    await renderModQueue();
    testState.feed = [activeComment, remainingComment];
    await renderModQueue();

    const dialogs = document.body.querySelectorAll<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialogs).toHaveLength(1);
    const remountedSubmitButton = Array.from(dialogs[0]?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');
    await act(async () => {
      remountedSubmitButton?.click();
      await Promise.resolve();
    });
    expect(testState.createAccountMock).toHaveBeenCalledTimes(1);
    expect(remountedSubmitButton?.disabled).toBe(true);
    // The remounted row still shows the transfer publishing; the other row keeps approve/reject but no Trash.
    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('publishing');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'approve')).toHaveLength(1);
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => button.textContent === 'Trash')).toBe(false);

    await act(async () => {
      await payload.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'transferred-post', number: 12 } }, { cid: 'transferred-post' });
      await Promise.resolve();
    });

    expect(dialogs[0]?.textContent).toContain('modQueue.transferSuccess');
    expect(container.textContent).toContain('rejected');
  });

  it("joins a transfer opened from the post edit menu's Trash", async () => {
    const editMenuComment = {
      cid: 'wrong-board-post',
      communityAddress: 'music-posting.bso',
      content: 'belongs on trash',
      number: 8,
      pendingApproval: true,
      timestamp: 90_000,
    };
    const otherComment = {
      cid: 'other-post',
      communityAddress: 'music-posting.bso',
      content: 'stays in the queue',
      number: 9,
      pendingApproval: true,
      timestamp: 91_000,
    };
    testState.feed = [editMenuComment, otherComment];

    await renderModQueue();
    // The post edit menu's Trash opens the transfer in the same store as the mod queue's Trash.
    await act(async () => {
      usePostTransferStore.getState().openTransfer(editMenuComment as any, 'account');
    });

    const dialogs = document.body.querySelectorAll<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialogs).toHaveLength(1);
    // Only the open transfer's row keeps Trash, and it does not open a second modal.
    const transferButtons = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Trash');
    expect(transferButtons).toHaveLength(1);
    await act(async () => {
      transferButtons[0]?.click();
    });
    expect(document.body.querySelectorAll('[role="dialog"][aria-labelledby="post-transfer-title"]')).toHaveLength(1);

    const submitButton = Array.from(dialogs[0]?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');
    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });
    const [payload] = testState.publishCommentMock.mock.calls[0];

    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('publishing');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => button.textContent === 'Trash')).toBe(false);

    await act(async () => {
      await payload.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'transferred-post', number: 12 } }, { cid: 'transferred-post' });
      await Promise.resolve();
    });

    expect(testState.createAccountMock).toHaveBeenCalledTimes(1);
    expect(dialogs[0]?.textContent).toContain('modQueue.transferSuccess');
    expect(container.textContent).toContain('rejected');
    expect(testState.rememberCommentsInQueueMock).toHaveBeenCalledWith([expect.objectContaining({ approved: false, cid: 'wrong-board-post', pendingApproval: false })]);
  });

  it('does not show transfer for queued replies', async () => {
    testState.feed = [
      {
        cid: 'pending-reply',
        communityAddress: 'music-posting.bso',
        content: 'pending reply body',
        number: 7,
        parentCid: 'thread-cid',
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => button.textContent === 'Trash')).toBe(false);
  });

  it.each([
    ['deleted', { deleted: true }],
    ['removed', { removed: true }],
    ['moderation removed', { commentModeration: { removed: true } }],
    ['purged', { commentModeration: { purged: true } }],
    ['archived', { archived: true }],
    ['moderation archived', { commentModeration: { archived: true } }],
    ['trash board', { communityAddress: TRASH_BOARD_ADDRESS }],
  ])('does not show transfer for %s queued posts', async (_label, commentPatch) => {
    testState.feed = [
      {
        cid: 'unavailable-post',
        communityAddress: 'music-posting.bso',
        content: 'already unavailable',
        number: 7,
        pendingApproval: true,
        timestamp: 90_000,
        ...commentPatch,
      },
    ];

    await renderModQueue();

    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => button.textContent === 'Trash')).toBe(false);
  });

  it('cleans up the temporary account and unlocks the transfer modal when the challenge is abandoned', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.querySelector('select')).toBeNull();
    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');

    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });
    expect(container.textContent).toContain('publishing');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => ['approve', 'reject', 'Trash'].includes(button.textContent ?? ''))).toBe(
      false,
    );

    const temporaryAccountName = testState.createAccountMock.mock.calls[0][0];
    const [payload] = testState.publishCommentMock.mock.calls[0];
    payload._onPendingCommentIndex(12);

    await act(async () => {
      await payload.onChallenge({ type: 'text-math' }, { cid: 'pending-transfer-post' });
    });

    const abandonTransferChallenge = testState.addChallengeMock.mock.calls[0][1];
    await act(async () => {
      await abandonTransferChallenge();
      await Promise.resolve();
    });

    expect(testState.deleteCommentMock).toHaveBeenCalledWith(12, temporaryAccountName);
    expect(testState.deleteAccountMock).toHaveBeenCalledWith(temporaryAccountName);
    expect(dialog?.textContent).toContain('Transfer challenge was abandoned.');
    expect(container.textContent).not.toContain('publishing');
    const closeButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.textContent === 'close');
    expect(closeButton?.disabled).toBe(false);
    expect(submitButton?.disabled).toBe(false);
  });

  it('opens and closes the transfer modal from feed mode', async () => {
    testState.viewMode = 'feed';
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    expect(container.querySelector('[data-testid="mod-queue-feed-post"]')?.getAttribute('data-cid')).toBe('wrong-board-post');
    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.textContent).toContain('Move Post No.8 to /trash/');

    const closeButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.textContent === 'close');
    await act(async () => {
      closeButton?.click();
    });

    expect(document.body.querySelector('[role="dialog"][aria-labelledby="post-transfer-title"]')).toBeNull();
  });

  it('locks feed-mode actions while transfer publishes and marks success as rejected', async () => {
    testState.viewMode = 'feed';
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const feedPost = container.querySelector('[data-testid="mod-queue-feed-post"]');
    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.querySelector('select')).toBeNull();

    const submitButton = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).find((button) => button.type === 'submit');
    await act(async () => {
      submitButton?.click();
      await Promise.resolve();
    });

    expect(feedPost?.getAttribute('data-is-publishing')).toBe('true');

    const [payload] = testState.publishCommentMock.mock.calls[0];
    await act(async () => {
      await payload.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'transferred-post' } }, { cid: 'transferred-post' });
      await Promise.resolve();
    });

    expect(feedPost?.getAttribute('data-is-publishing')).toBe('false');
    expect(feedPost?.getAttribute('data-mod-queue-status')).toBe('rejected');
    expect(Array.from(container.querySelectorAll<HTMLButtonElement>('button')).some((button) => button.textContent === 'Trash')).toBe(false);
  });

  it('keeps the transfer modal non-blocking and closes it with Escape', async () => {
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
    await act(async () => {
      transferButton?.click();
    });

    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"][aria-labelledby="post-transfer-title"]');
    expect(dialog?.textContent).toContain('Move Post No.8 to /trash/');

    await act(async () => {
      dialog?.querySelector('form')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"][aria-labelledby="post-transfer-title"]')).toBe(dialog);

    await act(async () => {
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"][aria-labelledby="post-transfer-title"]')).toBe(dialog);

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(document.body.querySelector('[role="dialog"][aria-labelledby="post-transfer-title"]')).toBeNull();
  });

  it('opens transfer modals centered in the viewport', async () => {
    const originalInnerWidth = window.innerWidth;
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 900 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 640 });
    testState.directories = [
      { address: 'music-posting.bso', directoryCode: 'mu', title: '/mu/ - Music' },
      { address: 'tech-posting.bso', directoryCode: 'g', title: '/g/ - Technology' },
    ];
    testState.feed = [
      {
        cid: 'wrong-board-post',
        communityAddress: 'music-posting.bso',
        content: 'belongs on tech',
        number: 8,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    try {
      await renderModQueue();

      const transferButton = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((button) => button.textContent === 'Trash');
      await act(async () => {
        transferButton?.click();
      });

      const [configFactory] = testState.useSpringMock.mock.calls[0] as [() => Record<string, unknown>, unknown[]];
      expect(configFactory()).toEqual({
        from: {
          left: 235,
          top: 320,
        },
      });
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: originalInnerWidth });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: originalInnerHeight });
    }
  });

  it('caps long content in the floating preview so the hover card stays compact', async () => {
    testState.feed = [
      {
        cid: 'long-post',
        communityAddress: 'music-posting.bso',
        content: 'x'.repeat(500),
        number: 9,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];

    await renderModQueue();

    const excerptLink = Array.from(container.querySelectorAll<HTMLAnchorElement>('a')).find((link) => link.textContent?.startsWith('xxx'));
    expect(excerptLink).toBeTruthy();

    await act(async () => {
      excerptLink?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
    });

    const previewPost = document.body.querySelector('[data-mod-queue-excerpt-preview="true"] [data-testid="mod-queue-feed-post"]');
    const previewContent = previewPost?.getAttribute('data-content') ?? '';
    // 350-char cap + a single ellipsis character (shorter than the feed's 1000).
    expect(previewContent.length).toBe(351);
    expect(previewContent.endsWith('…')).toBe(true);
  });

  it('shows approve and reject again next to the error after a rejected approval', async () => {
    testState.feed = [
      {
        cid: 'pending-post',
        communityAddress: 'music-posting.bso',
        content: 'waiting for a mod',
        number: 5,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    const alertSpy = vi.spyOn(window, 'alert').mockImplementation(() => undefined);
    const getButtons = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === label);

    await renderModQueue();
    await act(async () => {
      getButtons('approve')[0]?.click();
      await Promise.resolve();
    });
    expect(testState.publishCommentModerationMock).toHaveBeenCalledTimes(1);

    // A wrong challenge answer is terminal: hooks stops at 'failed' and does not retry on its own.
    testState.moderationPublishState = 'failed';
    await act(async () => {
      await testState.moderationOptions.approve?.onChallengeVerification({ challengeSuccess: false, challengeErrors: { 0: 'wrong answer' } }, {});
    });
    await renderModQueue();

    expect(getButtons('approve')).toHaveLength(1);
    expect(getButtons('reject')).toHaveLength(1);
    expect(container.querySelector('[data-testid="error-display"]')?.textContent).toContain('wrong answer');

    await act(async () => {
      getButtons('approve')[0]?.click();
      await Promise.resolve();
    });

    expect(testState.publishCommentModerationMock).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('publishing');
    expect(container.querySelector('[data-testid="error-display"]')).toBeNull();
    confirmSpy.mockRestore();
    alertSpy.mockRestore();
  });

  it('shows approve and reject again when the approval challenge answer fails to publish', async () => {
    testState.feed = [
      {
        cid: 'pending-post',
        communityAddress: 'music-posting.bso',
        content: 'waiting for a mod',
        number: 5,
        pendingApproval: true,
        timestamp: 90_000,
      },
    ];
    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => true);
    const getButtons = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === label);

    await renderModQueue();
    await act(async () => {
      getButtons('approve')[0]?.click();
      await Promise.resolve();
    });
    await setModerationPublishState('waiting-challenge-answers');
    await act(async () => {
      await testState.moderationOptions.approve?.onChallenge({ challenges: [] }, {});
    });
    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('publishing');

    // A challenge answer that fails to publish reaches no publish callback, and the hooks state stays
    // 'publishing-challenge-answer': only publishChallengeAnswers() rejects, which the challenge modal reports.
    await setModerationPublishState('publishing-challenge-answer');
    const onAnswersFailed = testState.addChallengeMock.mock.calls.at(-1)?.[2] as (error: unknown) => void;
    await act(async () => {
      onAnswersFailed(new Error('could not publish the challenge answer'));
    });

    expect(container.querySelector('[data-testid="loading-ellipsis"]')).toBeNull();
    expect(getButtons('approve')).toHaveLength(1);
    expect(getButtons('reject')).toHaveLength(1);
    expect(container.querySelector('[data-testid="error-display"]')?.textContent).toBe('could not publish the challenge answer');
    confirmSpy.mockRestore();
  });
});
