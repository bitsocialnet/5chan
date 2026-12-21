import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useFailedPostRetryStore, { isRetrying } from '../../../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../../../stores/use-pending-post-navigation-store';
import usePendingUploadPostStore from '../../../stores/use-pending-upload-post-store';
import PendingPost from '../pending-post';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type TestComment = {
  accountId?: string;
  publishAttemptId?: string;
  cid?: string;
  communityAddress?: string;
  content?: string;
  index?: number;
  pendingUploadId?: number;
};

const testState = vi.hoisted(() => ({
  accountCommentIndex: undefined as string | undefined,
  accountCommentLookupOptions: undefined as { commentIndex?: number } | undefined,
  accountComments: [] as TestComment[],
  accountCommentsState: 'succeeded',
  challengeCount: 0,
  directories: [] as Array<{ address: string; title?: string }>,
  getBoardPathMock: vi.fn<(address: string) => string>(),
  locationState: null as { boardPath?: string; pendingPost?: TestComment; pendingUploadId?: number; retryAttemptId?: string } | null,
  navigateMock: vi.fn(),
  post: undefined as TestComment | undefined,
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useLocation: () => ({
      state: testState.locationState,
    }),
    useNavigate: () => testState.navigateMock,
    useParams: () => ({
      accountCommentIndex: testState.accountCommentIndex,
    }),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => undefined,
  useAccountComment: (options?: { commentIndex?: number }) => {
    testState.accountCommentLookupOptions = options;
    return testState.post;
  },
  useAccountComments: () => ({
    accountComments: testState.accountComments,
    state: testState.accountCommentsState,
  }),
}));

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => testState.directories,
}));

vi.mock('../../../lib/utils/route-utils', () => ({
  getBoardPath: (address: string) => testState.getBoardPathMock(address),
}));

vi.mock('../../../stores/use-challenges-store', () => ({
  default: (selector: (state: { challenges: unknown[] }) => unknown) => selector({ challenges: Array.from({ length: testState.challengeCount }) }),
}));

vi.mock('../../../components/post', async () => {
  const { createElement, memo } = await vi.importActual<typeof import('react')>('react');

  return {
    Post: memo(
      ({ post }: { post?: TestComment }) =>
        createElement(
          'div',
          { 'data-pending-upload-id': post?.pendingUploadId, 'data-post-index': post?.index, 'data-testid': 'post-view' },
          post?.cid ?? post?.content ?? 'no-post',
        ),
      (previousProps, nextProps) => previousProps.post?.cid === nextProps.post?.cid,
    ),
  };
});

let container: HTMLDivElement;
let root: Root;
const scrollToMock = vi.fn();
const originalScrollTo = window.scrollTo;

const flushEffects = async (count = 4) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
};

const renderPendingPost = async () => {
  await act(async () => {
    root.render(createElement(PendingPost));
  });
  await flushEffects();
};

describe('PendingPost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.accountCommentIndex = undefined;
    testState.accountCommentLookupOptions = undefined;
    testState.accountComments = [];
    testState.accountCommentsState = 'succeeded';
    testState.challengeCount = 0;
    testState.directories = [];
    testState.getBoardPathMock.mockReset();
    testState.locationState = null;
    testState.navigateMock.mockReset();
    testState.post = undefined;
    useFailedPostRetryStore.setState({ busy: [], requests: [], pending: undefined });
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
    usePendingUploadPostStore.setState({ pendingUploadPosts: [] });

    window.scrollTo = scrollToMock;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    usePendingPostNavigationStore.getState().clearPendingPostNavigation();
    window.scrollTo = originalScrollTo;
  });

  it('shows a new thread whose file is still being checked and uploaded as its pending post', async () => {
    testState.accountCommentIndex = 'upload';
    testState.locationState = { boardPath: 'mu' };
    const { id } = usePendingUploadPostStore.getState().startPendingUploadPost({
      attachment: { kind: 'file', file: new File(['png'], 'chosen.png', { type: 'image/png' }), name: 'chosen.png', mimeType: 'image/png' },
      boardChallenges: undefined,
      boardPath: 'mu',
      draftKey: '/mu',
      nonokoRedirectPath: null,
      post: { communityAddress: 'music-posting.bso', content: 'uploading body' },
      publishOptions: { communityAddress: 'music-posting.bso', content: 'uploading body' },
    });

    await renderPendingPost();

    const postView = container.querySelector('[data-testid="post-view"]');
    expect(postView?.textContent).toBe('uploading body');
    expect(postView?.getAttribute('data-pending-upload-id')).toBe(String(id));
    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it('shows the uploading thread its navigation named when another one is uploading too', async () => {
    testState.accountCommentIndex = 'upload';
    const startUpload = (content: string) =>
      usePendingUploadPostStore.getState().startPendingUploadPost({
        attachment: { kind: 'file', file: new File(['png'], 'chosen.png', { type: 'image/png' }), name: 'chosen.png', mimeType: 'image/png' },
        boardChallenges: undefined,
        boardPath: 'mu',
        draftKey: '/mu',
        nonokoRedirectPath: null,
        post: { communityAddress: 'music-posting.bso', content },
        publishOptions: { communityAddress: 'music-posting.bso', content },
      });
    const first = startUpload('first body');
    startUpload('second body');
    testState.locationState = { boardPath: 'mu', pendingUploadId: first.id };

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')?.textContent).toBe('first body');
  });

  it('leaves the navigation to whatever clears the post it shows, instead of sending the author to the board', async () => {
    testState.accountCommentIndex = 'upload';
    testState.locationState = { boardPath: 'mu' };
    const { id } = usePendingUploadPostStore.getState().startPendingUploadPost({
      attachment: { kind: 'file', file: new File(['png'], 'chosen.png', { type: 'image/png' }), name: 'chosen.png', mimeType: 'image/png' },
      boardChallenges: undefined,
      boardPath: 'mu',
      draftKey: '/mu/catalog',
      nonokoRedirectPath: null,
      post: { communityAddress: 'music-posting.bso', content: 'uploading body' },
      publishOptions: { communityAddress: 'music-posting.bso', content: 'uploading body' },
    });
    await renderPendingPost();

    // The publisher returns to the catalog form and clears the upload; its navigation may commit after the clear.
    await act(async () => {
      usePendingUploadPostStore.getState().clearPendingUploadPost(id);
    });

    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it('returns to the board from the upload page when no post is uploading', async () => {
    testState.accountCommentIndex = 'upload';
    testState.locationState = { boardPath: 'mu' };

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).toBeNull();
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
  });

  it('renders the pending post and scrolls to the top for valid indices', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [{}];
    testState.post = {
      communityAddress: 'music-posting.bso',
    };

    await renderPendingPost();

    expect(scrollToMock).toHaveBeenCalledWith(0, 0);
    expect(container.querySelector('[data-testid="post-view"]')?.textContent).toBe('no-post');
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('marks its pending post as on screen until the page closes', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [{}];
    testState.post = { communityAddress: 'music-posting.bso' };

    await renderPendingPost();
    expect(usePendingPostNavigationStore.getState().visiblePendingPostIndex).toBe(0);

    act(() => root.unmount());
    expect(usePendingPostNavigationStore.getState().visiblePendingPostIndex).toBeNull();
    root = createRoot(container);
  });

  it('does not register the scroll helper return value as an effect cleanup', async () => {
    scrollToMock.mockReturnValueOnce({});
    testState.accountCommentIndex = '0';
    testState.accountComments = [{}];
    testState.post = {
      communityAddress: 'music-posting.bso',
    };

    await renderPendingPost();

    expect(() => {
      act(() => root.unmount());
    }).not.toThrow();
    root = createRoot(container);
  });

  it('passes normalized numeric-string pending indices to the account comment lookup', async () => {
    testState.accountCommentIndex = '01';
    testState.accountComments = [{}, {}];

    await renderPendingPost();

    expect(testState.accountCommentLookupOptions).toEqual({ commentIndex: 1 });
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('redirects invalid pending indices to not found', async () => {
    testState.accountCommentIndex = '-1';
    testState.accountComments = [{}, {}];

    await renderPendingPost();

    expect(testState.navigateMock).toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('redirects malformed pending indices to not found', async () => {
    testState.accountCommentIndex = '1abc';
    testState.accountComments = [{}, {}];
    testState.locationState = { boardPath: 'mu' };

    await renderPendingPost();

    expect(testState.navigateMock).toHaveBeenCalledWith('/not-found', { replace: true });
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/mu', { replace: true });
  });

  it('redirects out-of-range pending indices to not found', async () => {
    testState.accountCommentIndex = '2';
    testState.accountComments = [{}, {}];

    await renderPendingPost();

    expect(testState.navigateMock).toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('keeps sparse pending account comment indices addressable', async () => {
    testState.accountCommentIndex = '1';
    testState.accountComments = [{ index: 1 }];
    testState.post = {
      communityAddress: 'music-posting.bso',
      index: 1,
    };

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')?.textContent).toBe('no-post');
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('renders the route pending post before the account store update arrives', async () => {
    testState.accountCommentIndex = '2';
    testState.accountComments = [{ index: 0 }, { index: 1 }];
    testState.locationState = {
      boardPath: 'mu',
      pendingPost: {
        communityAddress: 'music-posting.bso',
        index: 2,
      },
    };
    testState.post = { index: 2 };
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(2);

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).not.toBeNull();
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('does not revive the route fallback after the stored post is abandoned', async () => {
    testState.accountCommentIndex = '2';
    testState.locationState = {
      boardPath: 'mu',
      pendingPost: { communityAddress: 'music-posting.bso', index: 2 },
    };
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(2);

    await renderPendingPost();
    expect(container.querySelector('[data-testid="post-view"]')).not.toBeNull();

    testState.post = { communityAddress: 'music-posting.bso', index: 2 };
    await renderPendingPost();

    testState.post = undefined;
    testState.navigateMock.mockClear();
    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).toBeNull();
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
  });

  it('uses a fresh optimistic handoff when the pending route index changes without remounting', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [{ index: 0 }];
    testState.locationState = {
      boardPath: 'mu',
      pendingPost: { communityAddress: 'music-posting.bso', index: 0 },
    };
    testState.post = { communityAddress: 'music-posting.bso', index: 0 };
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(0);

    await renderPendingPost();

    testState.accountCommentIndex = '1';
    testState.locationState = {
      boardPath: 'mu',
      pendingPost: { communityAddress: 'music-posting.bso', index: 1 },
    };
    testState.post = undefined;
    testState.navigateMock.mockClear();
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(1);

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).not.toBeNull();
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('does not keep stale optimistic route state after a reload clears the live handoff', async () => {
    testState.accountCommentIndex = '2';
    testState.accountComments = [{ index: 0 }, { index: 1 }];
    testState.locationState = {
      boardPath: 'mu',
      pendingPost: { communityAddress: 'music-posting.bso', index: 2 },
    };
    testState.post = undefined;

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).toBeNull();
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
  });

  it('keeps a persisted failed post visible after its optimistic handoff is cleared', async () => {
    testState.accountCommentIndex = '2';
    testState.accountComments = [{ index: 0 }, { index: 1 }, { index: 2 }];
    testState.locationState = {
      boardPath: 'mu',
      pendingPost: { communityAddress: 'music-posting.bso', index: 2 },
    };
    testState.post = { communityAddress: 'music-posting.bso', index: 2 };

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).not.toBeNull();
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/mu', { replace: true });
    expect(testState.navigateMock).not.toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('restores cached feed rendering only after the pending post has painted', async () => {
    const frameCallbacks: FrameRequestCallback[] = [];
    const requestAnimationFrameSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frameCallbacks.push(callback);
      return frameCallbacks.length;
    });
    const cancelAnimationFrameSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    testState.accountCommentIndex = '0';
    testState.accountComments = [{}];
    testState.post = { communityAddress: 'music-posting.bso', index: 0 };
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(0);

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')).not.toBeNull();
    expect(usePendingPostNavigationStore.getState().isNavigatingToPendingPost).toBe(true);
    expect(frameCallbacks).toHaveLength(1);

    act(() => frameCallbacks.shift()?.(0));
    expect(usePendingPostNavigationStore.getState().isNavigatingToPendingPost).toBe(true);
    expect(frameCallbacks).toHaveLength(1);

    await act(async () => frameCallbacks.shift()?.(0));
    expect(usePendingPostNavigationStore.getState().isNavigatingToPendingPost).toBe(false);

    requestAnimationFrameSpy.mockRestore();
    cancelAnimationFrameSpy.mockRestore();
  });

  it('does not complete a newer pending handoff when the previous route cleans up', async () => {
    let frameId = 0;
    const requestAnimationFrameSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => ++frameId);
    const cancelAnimationFrameSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);

    try {
      testState.accountCommentIndex = '0';
      testState.accountComments = [{ index: 0 }];
      testState.locationState = { boardPath: 'mu', pendingPost: { communityAddress: 'music-posting.bso', index: 0 } };
      usePendingPostNavigationStore.getState().beginPendingPostNavigation(0);

      await renderPendingPost();

      testState.accountCommentIndex = '1';
      testState.accountComments = [{ index: 0 }, { index: 1 }];
      testState.locationState = { boardPath: 'mu', pendingPost: { communityAddress: 'music-posting.bso', index: 1 } };
      act(() => usePendingPostNavigationStore.getState().beginPendingPostNavigation(1));

      await renderPendingPost();

      expect(usePendingPostNavigationStore.getState()).toMatchObject({
        isNavigatingToPendingPost: true,
        pendingPostNavigationIndex: 1,
      });
    } finally {
      requestAnimationFrameSpy.mockRestore();
      cancelAnimationFrameSpy.mockRestore();
    }
  });

  it('renders a new addressless pending post when the route index changes', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [{ index: 0 }];
    testState.locationState = { boardPath: 'mu', pendingPost: { communityAddress: 'music-posting.bso', index: 0 } };
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(0);

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')?.getAttribute('data-post-index')).toBe('0');

    testState.accountCommentIndex = '1';
    testState.accountComments = [{ index: 0 }, { index: 1 }];
    testState.locationState = { boardPath: 'mu', pendingPost: { communityAddress: 'music-posting.bso', index: 1 } };
    act(() => usePendingPostNavigationStore.getState().beginPendingPostNavigation(1));

    await renderPendingPost();

    expect(container.querySelector('[data-testid="post-view"]')?.getAttribute('data-post-index')).toBe('1');
  });

  it('redirects abandoned pending posts back to their board after the challenge closes', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [];
    testState.challengeCount = 1;
    testState.locationState = { boardPath: 'mu' };
    testState.post = { index: 0 };

    await renderPendingPost();

    expect(testState.navigateMock).not.toHaveBeenCalled();

    testState.challengeCount = 0;
    testState.navigateMock.mockClear();

    await renderPendingPost();

    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
    expect(container.querySelector('[data-testid="post-view"]')).toBeNull();
  });

  it('redirects addressless pending placeholders after their live handoff is cleared', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [{ index: 0 }];
    testState.locationState = { boardPath: 'mu' };
    testState.post = { index: 0 };
    usePendingPostNavigationStore.getState().beginPendingPostNavigation(0);

    await renderPendingPost();

    expect(testState.navigateMock).not.toHaveBeenCalled();

    usePendingPostNavigationStore.getState().clearPendingPostNavigation(0);
    testState.navigateMock.mockClear();

    await renderPendingPost();

    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
    expect(container.querySelector('[data-testid="post-view"]')).toBeNull();
  });

  const retry = useFailedPostRetryStore.getState();
  const failedThread = { accountId: 'author', publishAttemptId: 'failed', communityAddress: 'music-posting.bso', content: 'retry me', index: 1 };
  const page = { index: 1, boardPath: '/mu' };
  const startRetry = async () => {
    testState.accountCommentIndex = '1';
    testState.getBoardPathMock.mockReturnValue('mu');
    testState.post = failedThread;
    testState.accountComments = [{ index: 0 }, failedThread];
    await renderPendingPost();
    const original = container.querySelector('[data-testid="post-view"]');
    act(() => {
      expect(retry.startRetry('author', 'failed', page)).toBe(true);
      expect(retry.startRetry('author', 'failed', page)).toBe(false);
    });
    expect(container.querySelector('[data-testid="post-view"]')).toBe(original);
  };

  it.each([true, false])('follows the selected attempt when an earlier row is removed (claim succeeded: %s)', async (claimed) => {
    await startRetry();
    const moved = { ...failedThread, index: 0, publishAttemptId: claimed ? 'replacement' : 'failed' };
    testState.post = { accountId: 'author', index: 1, cid: 'neighbor', communityAddress: 'music-posting.bso' };
    testState.accountComments = [moved, testState.post];
    act(() => {
      if (claimed) retry.claimed('author', 'failed', 'replacement');
      retry.finishRetry('author', 'failed');
    });
    await renderPendingPost();
    expect(testState.navigateMock).toHaveBeenCalledTimes(1);
    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/0', expect.objectContaining({ replace: true }));
    expect(container.textContent).not.toContain('neighbor');

    testState.locationState = testState.navigateMock.mock.calls[0][1].state;
    testState.accountCommentIndex = '0';
    testState.post = moved;
    await renderPendingPost();
    expect(container.textContent).toBe('retry me');
    expect(useFailedPostRetryStore.getState().pending?.index).toBe(0);
  });

  it('keeps the original post after a rejected claim and ignores late callbacks until leaving', async () => {
    await startRetry();
    act(() => {
      retry.finishRetry('author', 'failed');
      retry.claimed('author', 'failed', 'late');
      retry.confirmed('author', 'failed', 'late-cid');
    });
    expect(isRetrying(useFailedPostRetryStore.getState(), 'author', 'failed')).toBe(false);
    expect(container.textContent).toBe('retry me');
    expect(testState.navigateMock).not.toHaveBeenCalled();

    testState.post = { ...failedThread, accountId: 'other', cid: 'other-thread' };
    testState.accountComments = [{ index: 0 }, testState.post];
    await renderPendingPost();
    expect(testState.navigateMock.mock.calls).toEqual([['/mu', { replace: true }]]);
    act(() => root.render(null));
    expect(useFailedPostRetryStore.getState().pending).toBeUndefined();
  });

  it('keeps a replacement after dispatch and follows only its confirmed CID', async () => {
    await startRetry();
    testState.post = { ...failedThread, publishAttemptId: 'replacement' };
    testState.accountComments = [{ index: 0 }, testState.post];
    act(() => {
      retry.claimed('author', 'failed', 'replacement');
      retry.finishRetry('author', 'failed');
      retry.confirmed('author', 'failed', 'accepted');
    });
    expect(testState.navigateMock).not.toHaveBeenCalled();
    testState.post = { ...failedThread, publishAttemptId: undefined, cid: 'accepted' };
    testState.accountComments = [{ index: 0 }, testState.post];
    await renderPendingPost();
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu/thread/accepted', { replace: true });
  });

  it('returns to the board when switching accounts after the retry was dispatched', async () => {
    await startRetry();
    testState.post = { ...failedThread, publishAttemptId: 'replacement' };
    testState.accountComments = [{ index: 0 }, testState.post];
    act(() => {
      retry.claimed('author', 'failed', 'replacement');
      retry.finishRetry('author', 'failed');
    });
    testState.post = { ...failedThread, accountId: 'other', cid: 'other-thread' };
    testState.accountComments = [{ index: 0 }, testState.post];
    await renderPendingPost();
    expect(container.textContent).not.toContain('other-thread');
    expect(testState.navigateMock.mock.calls).toEqual([['/mu', { replace: true }]]);
  });

  it('stops following a retry on leaving the page without making the original button actionable on remount', async () => {
    await startRetry();
    act(() => root.render(null));
    expect(isRetrying(useFailedPostRetryStore.getState(), 'author', 'failed')).toBe(true);
    expect(isRetrying(useFailedPostRetryStore.getState(), 'other', 'failed')).toBe(false);
    testState.post = { ...failedThread, accountId: 'other', content: 'different thread' };
    testState.accountComments = [{ index: 0 }, testState.post];
    await renderPendingPost();
    act(() => {
      retry.startRetry('other', 'failed', page);
      retry.claimed('author', 'failed', 'late');
      retry.confirmed('author', 'failed', 'late-cid');
      retry.finishRetry('author', 'failed');
    });
    expect(container.textContent).toBe('different thread');
    expect(isRetrying(useFailedPostRetryStore.getState(), 'other', 'failed')).toBe(true);
    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it('redirects missing sparse pending account comment indices to not found', async () => {
    testState.accountCommentIndex = '0';
    testState.accountComments = [{ index: 1 }];

    await renderPendingPost();

    expect(testState.navigateMock).toHaveBeenCalledWith('/not-found', { replace: true });
  });

  it('redirects resolved pending posts to the canonical thread route', async () => {
    testState.accountCommentIndex = '1';
    testState.accountComments = [{}, {}];
    testState.directories = [{ address: 'music-posting.bso', title: '/mu/ - Music' }];
    testState.getBoardPathMock.mockReturnValue('mu');
    testState.post = {
      cid: 'post-cid',
      communityAddress: 'music-posting.bso',
    };

    await renderPendingPost();

    expect(testState.getBoardPathMock).toHaveBeenCalledWith('music-posting.bso');
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu/thread/post-cid', { replace: true });
  });
});
