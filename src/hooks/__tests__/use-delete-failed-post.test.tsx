import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useDeleteFailedPost, { getFailedPostRetryPublishOptions } from '../use-delete-failed-post';
import useChallengesStore from '../../stores/use-challenges-store';
import useFailedPostRetryStore from '../../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../../stores/use-pending-post-navigation-store';
import useTripcodeStore from '../../stores/use-tripcode-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  accounts: {
    activeAccountId: 'account-1',
    accountsComments: { 'account-1': { 12: { accountId: 'account-1' } } },
    accounts: { 'account-1': { name: 'first' }, 'account-2': { name: 'second' } },
    accountNamesToAccountIds: { first: 'account-1', second: 'account-2' },
  },
  abandonPublishMock: vi.fn(async () => undefined),
  alertChallengeVerificationFailedMock: vi.fn(),
  alertMock: vi.fn(),
  deleteCommentMock: vi.fn(async (_targetComment: string | number, _accountName?: string) => undefined),
  lastPublishOptions: undefined as Record<string, any> | undefined,
  navigateMock: vi.fn(),
  publishCommentMock: vi.fn(async () => undefined),
  signTripcodeMock: vi.fn(),
}));

vi.mock('../../lib/bitsocial-internals/stores', () => ({
  accountsStore: Object.assign((selector: (state: typeof testState.accounts) => unknown) => selector(testState.accounts), { getState: () => testState.accounts }),
}));

vi.mock('../use-sign-tripcode', () => ({ default: () => testState.signTripcodeMock }));

vi.mock('react-router-dom', () => ({
  useNavigate: () => testState.navigateMock,
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  deleteComment: (targetComment: string | number, accountName?: string) => testState.deleteCommentMock(targetComment, accountName),
  usePublishComment: (options: Record<string, any> | undefined) => {
    testState.lastPublishOptions = options;
    return {
      abandonPublish: testState.abandonPublishMock,
      publishComment: testState.publishCommentMock,
    };
  },
}));

vi.mock('../../lib/utils/challenge-utils', () => ({
  alertChallengeVerificationFailed: (...args: any[]) => testState.alertChallengeVerificationFailedMock(...args),
}));

let container: HTMLDivElement;
let latestValue: ReturnType<typeof useDeleteFailedPost>;
let root: Root;

const failedPost = {
  accountId: 'account-1',
  author: {
    address: '0x123',
    displayName: 'Alice',
    shortAddress: '0x1234',
  },
  cid: 'failed-cid',
  clients: { ipfs: { gateway: { state: 'failed' } } },
  communityAddress: 'music.bso',
  content: 'retry me',
  depth: 1,
  error: new Error('boom'),
  errors: [new Error('boom')],
  index: 7,
  link: 'https://example.com/file.png',
  parentCid: 'parent-1',
  postCid: 'post-1',
  publishingState: 'failed',
  quotedCids: ['quoted-1'],
  shortCommunityAddress: 'music…eth',
  spoiler: true,
  state: 'failed',
  timestamp: 1_735_689_600,
  title: 'Hello',
};

const { depth: _depth, parentCid: _parentCid, postCid: _postCid, ...failedThread } = failedPost;

const HookHarness = ({ deleteRedirectPath, post }: { deleteRedirectPath?: string; post: Partial<typeof failedPost> }) => {
  latestValue = useDeleteFailedPost(post, deleteRedirectPath);
  return null;
};

const renderHook = (post: Partial<typeof failedPost> = failedPost, deleteRedirectPath?: string) => {
  act(() => {
    root.render(createElement(HookHarness, { deleteRedirectPath, post }));
  });
};

const flushEffects = async (count = 4) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
};

describe('useDeleteFailedPost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.accounts.activeAccountId = 'account-1';
    testState.accounts.accounts['account-1'].name = 'first';
    usePendingPostNavigationStore.setState({ visiblePendingPostIndex: null });
    testState.accounts.accountNamesToAccountIds.first = 'account-1';
    testState.lastPublishOptions = undefined;
    vi.stubGlobal('alert', testState.alertMock);
    useChallengesStore.setState({ challenges: [] });
    useFailedPostRetryStore.setState({ retryingAccountCommentIndex: null });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    renderHook();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it('extracts retry-safe publish options from a failed comment', () => {
    expect(getFailedPostRetryPublishOptions(failedPost)).toEqual({
      author: {
        address: '0x123',
        displayName: 'Alice',
      },
      communityAddress: 'music.bso',
      content: 'retry me',
      link: 'https://example.com/file.png',
      parentCid: 'parent-1',
      postCid: 'post-1',
      quotedCids: ['quoted-1'],
      spoiler: true,
      title: 'Hello',
    });
  });

  it('keeps pre-answers keyed by challenge index for a retry', () => {
    const challengeRequest = { challengeAnswers: { 2: 'bitsocial-flags:5chan:flag:country:auto' } };
    expect(getFailedPostRetryPublishOptions({ ...failedPost, challengeRequest })?.challengeRequest).toEqual(challengeRequest);
  });

  it('drops the positional pre-answers of a post that failed before they were keyed by challenge index', () => {
    const retryOptions = getFailedPostRetryPublishOptions({ ...failedPost, challengeRequest: { challengeAnswers: ['', 'precheck-session'] } });
    expect(retryOptions).toBeDefined();
    expect(retryOptions).not.toHaveProperty('challengeRequest');
  });

  it('deletes the failed row and republishes with the stored publish payload', async () => {
    expect(testState.lastPublishOptions).toMatchObject({
      author: {
        address: '0x123',
        displayName: 'Alice',
      },
      communityAddress: 'music.bso',
      content: 'retry me',
      link: 'https://example.com/file.png',
      parentCid: 'parent-1',
      postCid: 'post-1',
      quotedCids: ['quoted-1'],
      spoiler: true,
      title: 'Hello',
    });
    expect(typeof testState.lastPublishOptions?.onChallenge).toBe('function');
    expect(typeof testState.lastPublishOptions?.onChallengeVerification).toBe('function');
    expect(typeof testState.lastPublishOptions?.onError).toBe('function');

    await act(async () => {
      await latestValue.onRetryFailedPost();
    });

    expect(testState.deleteCommentMock).toHaveBeenCalledWith('failed-cid', 'first');
    expect(testState.publishCommentMock).toHaveBeenCalledTimes(1);
  });

  it('deletes and republishes a failed reply under its original account across a switch and unmount', async () => {
    renderHook({ ...failedPost, cid: undefined });
    const options = testState.lastPublishOptions;
    testState.deleteCommentMock.mockImplementationOnce(async () => {
      testState.accounts.activeAccountId = 'account-2';
      root.render(null);
      return undefined;
    });
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.deleteCommentMock).toHaveBeenCalledWith(failedPost.index, 'first');
    expect(options?.accountName).toBe('first');
    expect(testState.publishCommentMock).toHaveBeenCalledOnce();
    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it('does not delete a different account’s row when the owner is missing before a retry', async () => {
    renderHook({ ...failedPost, cid: undefined });
    testState.accounts.activeAccountId = 'account-2';
    testState.accounts.accountNamesToAccountIds.first = 'account-2';
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
  });

  it('leaves a row untouched if the account was renamed before deletion', async () => {
    renderHook({ ...failedPost, cid: undefined });
    testState.accounts.accounts['account-1'].name = 'renamed';
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
  });

  it('does not send the retry under a reassigned account name', async () => {
    testState.deleteCommentMock.mockImplementationOnce(async () => {
      testState.accounts.accountNamesToAccountIds.first = 'account-2';
      return undefined;
    });
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
    expect(testState.alertMock).toHaveBeenCalledOnce();
  });

  it('does not open a thread index in the account switched to during deletion', async () => {
    renderHook(failedThread);
    testState.deleteCommentMock.mockImplementationOnce(async () => {
      testState.accounts.activeAccountId = 'account-2';
      return undefined;
    });
    testState.publishCommentMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions?.onPendingComment(12);
    });
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.publishCommentMock).toHaveBeenCalledOnce();
    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it.each([true, false])('keeps a switched account off the old pending row when the page is still visible: %s', async (visible) => {
    renderHook(failedThread, '/mu');
    usePendingPostNavigationStore.getState().showPendingPost(failedThread.index);
    testState.deleteCommentMock.mockImplementationOnce(async () => {
      testState.accounts.activeAccountId = 'account-2';
      if (!visible) usePendingPostNavigationStore.getState().hidePendingPost(failedThread.index);
      return undefined;
    });
    testState.publishCommentMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions?.onPendingComment(12);
    });
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.publishCommentMock).toHaveBeenCalledOnce();
    expect(testState.navigateMock.mock.calls).toEqual(visible ? [['/mu', { replace: true }]] : []);
  });

  // A proof-shaped name: a normal tripcode's 43-character key and 86-character signature.
  const getProofName = (publicKey: string, signature: string) => `Alice#tc1:n${publicKey.repeat(43)}${signature.repeat(86)}`;
  const tripcodePost = { ...failedPost, author: { ...failedPost.author, displayName: getProofName('A', 'B') } };

  const signRetryAs = (displayName: string) => {
    let signedFrom: Record<string, unknown> | undefined;
    testState.signTripcodeMock.mockImplementation(async ({ readOptions, writeOptions }) => {
      signedFrom = readOptions();
      writeOptions({ ...signedFrom, displayName, timestamp: 1_800_000_000 });
      return true;
    });
    return () => signedFrom;
  };

  const retryTripcodePost = async (tripcodeInput: string | undefined) => {
    useTripcodeStore.setState({ inputs: tripcodeInput ? { 'account-1': tripcodeInput } : {} });
    renderHook(tripcodePost);
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    await flushEffects();
    useTripcodeStore.setState({ inputs: {} });
  };

  it('signs a tripcode post again for its retry, which publishes with a new timestamp', async () => {
    expect(getFailedPostRetryPublishOptions(tripcodePost)?.author).toEqual({ address: '0x123', displayName: 'Alice' });
    const getSignedFrom = signRetryAs(getProofName('A', 'C'));

    await retryTripcodePost('#hunter2');

    expect(testState.signTripcodeMock).toHaveBeenCalledWith(expect.objectContaining({ secret: { normal: 'hunter2' } }));
    expect(getSignedFrom()).toMatchObject({ author: { address: '0x123', displayName: 'Alice' } });
    expect(testState.publishCommentMock).toHaveBeenCalledTimes(1);
    expect(testState.lastPublishOptions).toMatchObject({ author: { displayName: getProofName('A', 'C') }, timestamp: 1_800_000_000 });
  });

  it('signs a retried tripcode post again before its republish after a wrong challenge answer', async () => {
    signRetryAs(getProofName('A', 'C'));
    await retryTripcodePost('#hunter2');
    const callbacks = testState.lastPublishOptions as Record<string, any>;

    const getSignedFrom = signRetryAs(getProofName('A', 'D'));
    const published = { communityAddress: 'music.bso', content: 'retry me', author: { address: '0x123', displayName: getProofName('A', 'C') }, timestamp: 1_800_000_060 };
    const republished = await callbacks.onBeforeRepublish(published);

    expect(testState.signTripcodeMock).toHaveBeenCalledTimes(2);
    expect(testState.signTripcodeMock).toHaveBeenLastCalledWith(expect.objectContaining({ secret: { normal: 'hunter2' } }));
    expect(getSignedFrom()).toEqual({ ...published, author: { address: '0x123', displayName: 'Alice' } });
    expect(republished).toEqual({ ...published, author: { address: '0x123', displayName: getProofName('A', 'D') }, timestamp: 1_800_000_000 });
  });

  it("drops a retried tripcode post's password when its retry fails or is abandoned", async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    signRetryAs(getProofName('A', 'C'));
    const published = { communityAddress: 'music.bso', content: 'retry me', author: { address: '0x123', displayName: getProofName('A', 'C') }, timestamp: 1_800_000_060 };

    await retryTripcodePost('#hunter2');
    const failed = testState.lastPublishOptions as Record<string, any>;
    failed.onError(new Error('publish failed'));
    await expect(failed.onBeforeRepublish(published)).resolves.toBe(published);

    await retryTripcodePost('#hunter2');
    const abandoned = testState.lastPublishOptions as Record<string, any>;
    await act(async () => {
      await abandoned.onChallenge('captcha', 'nonce', testState.abandonPublishMock);
      await useChallengesStore.getState().abandonCurrentChallenge();
    });
    await expect(abandoned.onBeforeRepublish(published)).resolves.toBe(published);
    vi.restoreAllMocks();
  });

  it('keeps the next reply ready for republish after a late cancel on a reused row', async () => {
    signRetryAs(getProofName('A', 'C'));
    await retryTripcodePost('#hunter2');
    const first = testState.lastPublishOptions!;
    useTripcodeStore.setState({ inputs: { 'account-1': '#hunter2' } });
    renderHook({ ...tripcodePost, content: 'second' });
    signRetryAs(getProofName('A', 'D'));
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    const second = testState.lastPublishOptions!;
    const abandonFirst = vi.fn();
    await first.onChallenge('captcha', 'first publication', abandonFirst);
    await useChallengesStore.getState().abandonCurrentChallenge();
    const published = { author: { displayName: getProofName('A', 'D') }, content: 'second' };
    signRetryAs(getProofName('A', 'E'));
    expect(await second.onBeforeRepublish(published)).not.toBe(published);
    expect(abandonFirst).toHaveBeenCalledOnce();
    expect(testState.abandonPublishMock).not.toHaveBeenCalled();
  });

  it("ignores recoverable errors and reports final ones without clearing a later retry's flag", async () => {
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    signRetryAs(getProofName('A', 'C'));
    const published = { communityAddress: 'music.bso', content: 'retry me', author: { address: '0x123', displayName: getProofName('A', 'C') }, timestamp: 1_800_000_060 };
    await retryTripcodePost('#hunter2');
    const callbacks = testState.lastPublishOptions as Record<string, any>;
    useFailedPostRetryStore.setState({ retryingAccountCommentIndex: failedPost.index });

    const recoverableError = new Error('could not decrypt the challenge');
    act(() => callbacks.onError(recoverableError, { cid: undefined }, { final: false }));
    expect(testState.alertMock).not.toHaveBeenCalled();
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBe(failedPost.index);
    expect(consoleWarnSpy).toHaveBeenCalledWith(expect.any(String), recoverableError);
    await expect(callbacks.onBeforeRepublish(published)).resolves.not.toBe(published);

    act(() => callbacks.onError(new Error('the board never answered'), { cid: undefined }, { final: true }));
    expect(testState.alertMock).toHaveBeenCalledWith('Failed to retry post: the board never answered');
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBe(failedPost.index);
    await expect(callbacks.onBeforeRepublish(published)).resolves.toBe(published);
    vi.restoreAllMocks();
  });

  it("does not retry a tripcode post once the name field no longer holds the post's tripcode", async () => {
    // The field was cleared: the post would be republished without the trip it showed.
    await retryTripcodePost(undefined);

    expect(testState.signTripcodeMock).not.toHaveBeenCalled();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
    expect(testState.alertMock).toHaveBeenCalledTimes(1);

    // The field holds another tripcode: the post would be republished under a different trip.
    signRetryAs(getProofName('D', 'C'));
    await retryTripcodePost('#other');

    expect(testState.signTripcodeMock).toHaveBeenCalledTimes(1);
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
    expect(testState.alertMock).toHaveBeenCalledTimes(2);
    expect(latestValue.isRetryingFailedPost).toBe(false);
  });

  it('redirects a retried thread to its new pending row', async () => {
    renderHook(failedThread);
    testState.publishCommentMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions?.onPendingComment?.(12, { index: 12 });
    });

    await act(async () => {
      await latestValue.onRetryFailedPost();
    });

    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/12', { replace: true });
  });

  it('keeps a retried reply in its thread instead of opening a pending page', async () => {
    testState.publishCommentMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions?.onPendingComment?.(12, { index: 12 });
    });

    await act(async () => {
      await latestValue.onRetryFailedPost();
    });

    expect(testState.publishCommentMock).toHaveBeenCalledTimes(1);
    expect(testState.navigateMock).not.toHaveBeenCalled();
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBeNull();
  });

  it('flags the failed row as mid-retry while republishing and clears it after the redirect', async () => {
    renderHook(failedThread);
    let flaggedIndexDuringPublish: number | null = null;
    testState.publishCommentMock.mockImplementationOnce(async () => {
      flaggedIndexDuringPublish = useFailedPostRetryStore.getState().retryingAccountCommentIndex;
      testState.lastPublishOptions?.onPendingComment?.(12, { index: 12 });
    });

    await act(async () => {
      await latestValue.onRetryFailedPost();
    });

    // The pending view reads this flag to avoid redirecting away during the delete/republish gap.
    expect(flaggedIndexDuringPublish).toBe(failedPost.index);
    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/12', { replace: true });
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBeNull();
  });

  it.each(['renamed', 'intact', 'shifted', 'switched'])('stays on the failed thread only if deletion left its row in place: %s', async (scenario) => {
    renderHook({ ...failedThread, cid: undefined, index: 12 }, '/mu');
    usePendingPostNavigationStore.getState().showPendingPost(12);
    if (scenario === 'renamed') {
      testState.accounts.accounts['account-1'].name = 'renamed';
    } else {
      testState.deleteCommentMock.mockImplementationOnce(async () => {
        if (scenario === 'shifted') testState.accounts.accountsComments['account-1'][12] = { accountId: 'account-1' };
        if (scenario === 'switched') testState.accounts.activeAccountId = 'account-2';
        throw new Error('delete failed');
      });
    }

    await act(async () => {
      await latestValue.onRetryFailedPost();
    });

    expect(testState.alertMock).toHaveBeenCalledOnce();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBeNull();
    expect(testState.navigateMock.mock.calls).toEqual(scenario === 'shifted' || scenario === 'switched' ? [['/mu', { replace: true }]] : []);
  });

  it.each([undefined, 13])('returns to the board when the replacement was never stored at index %s', async (pendingIndex) => {
    renderHook(failedThread, '/mu');
    usePendingPostNavigationStore.getState().showPendingPost(failedThread.index);
    testState.publishCommentMock.mockImplementationOnce(async () => {
      // usePublishComment resolves even on failure. It can announce a pending index before the store writes it.
      if (pendingIndex !== undefined) testState.lastPublishOptions?.onPendingComment(pendingIndex);
    });
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.navigateMock.mock.calls).toEqual([['/mu', { replace: true }]]);
  });

  it('does not redirect or end a newer retry at the same index', async () => {
    renderHook(failedThread);
    testState.publishCommentMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions?.onPendingComment(12);
      useFailedPostRetryStore.getState().startRetry(failedThread.index);
    });
    await act(async () => {
      await latestValue.onRetryFailedPost();
    });
    expect(testState.navigateMock).not.toHaveBeenCalled();
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBe(failedThread.index);
  });

  it('clears the mid-retry flag when republishing throws', async () => {
    renderHook(failedThread);
    testState.publishCommentMock.mockImplementationOnce(async () => {
      throw new Error('offline');
    });

    await act(async () => {
      await latestValue.onRetryFailedPost();
    });

    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBeNull();
  });

  it('redirects to the republished row and ends the retry after the post that started it unmounted', async () => {
    renderHook(failedThread);
    let finishDelete: () => void = () => {};
    testState.deleteCommentMock.mockImplementationOnce(() => new Promise<undefined>((resolve) => (finishDelete = () => resolve(undefined))));
    // Like the hooks' publish, the pending comment is reported, and stored, before publishComment resolves.
    testState.publishCommentMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions?.onPendingComment?.(12, { index: 12 });
    });

    let retry: Promise<void> | undefined;
    await act(async () => {
      retry = latestValue.onRetryFailedPost();
    });
    // Deleting the row leaves the pending page without its post, so the post and this hook unmount.
    await act(async () => {
      root.render(null);
    });
    await act(async () => {
      finishDelete();
      await retry;
    });
    await flushEffects();

    expect(testState.navigateMock).toHaveBeenCalledWith('/pending/12', { replace: true });
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBeNull();
  });

  it('redirects after deleting a failed post when a redirect path is provided', async () => {
    renderHook(failedPost, '/mu');

    await act(async () => {
      await latestValue.onDeleteFailedPost();
    });

    expect(testState.deleteCommentMock).toHaveBeenCalledWith('failed-cid', undefined);
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
  });

  it('routes retry challenges through the challenge store and preserves abandon behavior', async () => {
    await act(async () => {
      await testState.lastPublishOptions?.onChallenge('captcha', 'nonce', testState.abandonPublishMock);
    });

    const challenges = useChallengesStore.getState().challenges;
    expect(challenges).toHaveLength(1);
    expect(challenges[0]?.challenge).toEqual(['captcha', 'nonce']);

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    expect(testState.abandonPublishMock).toHaveBeenCalledTimes(1);
  });

  it("leaves a later retry's flag in place when a reply challenge is abandoned", async () => {
    useFailedPostRetryStore.setState({ retryingAccountCommentIndex: failedPost.index });

    await act(async () => {
      await testState.lastPublishOptions?.onChallenge('captcha', 'nonce', testState.abandonPublishMock);
    });

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    expect(testState.abandonPublishMock).toHaveBeenCalledTimes(1);
    expect(useFailedPostRetryStore.getState().retryingAccountCommentIndex).toBe(failedPost.index);
  });
});
