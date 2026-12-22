import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import FailedPublishNotice from '../../components/failed-publish-notice';
import FailedPostRetryPublisher from '../../components/failed-post-retry-publisher';
import useDeleteFailedPost, { getFailedPostRetryPublishOptions } from '../use-delete-failed-post';
import useChallengesStore from '../../stores/use-challenges-store';
import useFailedPostRetryStore from '../../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../../stores/use-pending-post-navigation-store';
import useTripcodeStore from '../../stores/use-tripcode-store';

const testState = vi.hoisted(() => ({
  accounts: {
    activeAccountId: 'account-1',
    accountsComments: { 'account-1': [] as Record<string, unknown>[] },
    accounts: { 'account-1': { name: 'first', author: { publicKey: '0x123' } }, 'account-2': { name: 'second' } },
    accountNamesToAccountIds: { first: 'account-1', second: 'account-2' },
  },
  abandonPublishMock: vi.fn(async () => undefined),
  alertChallengeVerificationFailedMock: vi.fn(),
  alertMock: vi.fn(),
  deleteCommentMock: vi.fn(async (_targetComment: string | number, _accountName?: string) => undefined),
  lastPublishOptions: undefined as Record<string, any> | undefined,
  navigateMock: vi.fn(),
  retryMock: vi.fn(async (_failed: unknown): Promise<void> => {}),
  publishCommentMock: vi.fn(),
  signTripcodeMock: vi.fn(),
}));

vi.mock('../../lib/bitsocial-internals/stores', () => ({
  accountsStore: Object.assign((selector: (state: typeof testState.accounts) => unknown) => selector(testState.accounts), { getState: () => testState.accounts }),
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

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
      retryFailedComment: testState.retryMock,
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
  publishAttemptId: 'attempt-1',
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

const failedThread = { ...failedPost, parentCid: undefined, postCid: undefined, depth: 0 };
const history = testState.accounts.accountsComments['account-1'];
type TestPost = Partial<typeof failedPost> & { cid?: string; signer?: object; flairs?: object[]; gallery?: object[] };

const HookHarness = ({ deleteRedirectPath, post }: { deleteRedirectPath?: string; post: TestPost }) => {
  latestValue = useDeleteFailedPost(post, deleteRedirectPath);
  return null;
};

const renderHook = (post: TestPost = failedPost, deleteRedirectPath?: string, stored: TestPost = post) => {
  if (post.index !== undefined) history[post.index] = { ...stored, state: stored.state === 'failed' ? 'stopped' : stored.state };
  act(() => {
    root.render(
      <StrictMode>
        <FailedPostRetryPublisher />
        <HookHarness post={post} deleteRedirectPath={deleteRedirectPath} />
      </StrictMode>,
    );
  });
};

const retry = () =>
  act(async () => {
    await latestValue.onRetryFailedPost();
  });

describe('useDeleteFailedPost', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('navigator', { locks: { request: vi.fn() } });
    testState.accounts.activeAccountId = 'account-1';
    testState.accounts.accounts['account-1'].name = 'first';
    usePendingPostNavigationStore.setState({ visiblePendingPostIndex: null });
    testState.accounts.accountNamesToAccountIds.first = 'account-1';
    testState.lastPublishOptions = undefined;
    vi.stubGlobal('alert', testState.alertMock);
    useChallengesStore.setState({ challenges: [] });
    useFailedPostRetryStore.setState({ busy: [], requests: [], pending: undefined });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    renderHook();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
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

  it('retries the selected reply in place with its parent, labels, gallery, quotes and supplied signer', async () => {
    const reply = {
      ...failedPost,
      flairs: [{ text: 'music' }],
      gallery: [{ url: 'https://example.com/photo.jpg' }],
      author: { ...failedPost.author, address: 'alternate' },
      signer: { address: 'alternate' },
    };
    renderHook(reply);
    await retry();
    expect(testState.retryMock).toHaveBeenCalledExactlyOnceWith(reply);
    expect(testState.lastPublishOptions).toMatchObject({
      ...getFailedPostRetryPublishOptions(reply),
      accountName: 'first',
      signer: reply.signer,
      flairs: reply.flairs,
      gallery: reply.gallery,
    });
    expect(testState.lastPublishOptions).not.toHaveProperty('publishAttemptId');
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
    expect(testState.navigateMock).not.toHaveBeenCalled();
    expect(useFailedPostRetryStore.getState().pending).toBeUndefined();
  });

  it('follows the claimed attempt and its verified CID only on the original pending page', async () => {
    usePendingPostNavigationStore.getState().showPendingPost(failedThread.index);
    renderHook(failedThread, '/mu');
    testState.retryMock.mockImplementationOnce(async () => {
      testState.lastPublishOptions!.onPendingComment(6, { publishAttemptId: 'replacement' });
    });
    await retry();
    testState.lastPublishOptions!.onChallengeVerification({ challengeSuccess: true, commentUpdate: { cid: 'published' } }, {});
    expect(useFailedPostRetryStore.getState().pending).toMatchObject({
      accountId: failedThread.accountId,
      attemptId: failedThread.publishAttemptId,
      boardPath: '/mu',
      replacementId: 'replacement',
      cid: 'published',
    });
    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it.each([
    ['has a CID', { cid: 'published' }],
    ['is unconfirmed', { state: 'unconfirmed', publishingState: 'unconfirmed' }],
    ['was accepted', { state: 'succeeded', publishingState: 'already-published' }],
    ['has no attempt ID', { publishAttemptId: undefined }],
    ['has no owner', { accountId: undefined }],
    ['has no stored author', { author: undefined }],
    ['has only a domain', { author: { ...failedPost.author, address: 'old.bso' } }],
    ['has a different legacy signer', { author: { ...failedPost.author, address: 'another' } }],
    ['has no address', { communityAddress: undefined }],
  ])('does not retry a row that %s', async (_description, change) => {
    renderHook({ ...failedPost, ...change });
    expect(latestValue.canRetryFailedPost).toBe(false);
    await retry();
    expect(testState.retryMock).not.toHaveBeenCalled();
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
  });

  it('does not treat expiry with a recoverable error as a stopped failure', async () => {
    renderHook(failedPost, undefined, { ...failedPost, state: 'publishing' });
    expect(latestValue.retryUnavailableReason).toBe('post_delivery_unknown');
    await retry();
    expect(testState.retryMock).not.toHaveBeenCalled();
  });

  it.each(['legacy', 'no locks'])('keeps standalone Delete available when safe retry is unsupported (%s)', async (scenario) => {
    if (scenario === 'no locks') vi.stubGlobal('navigator', {});
    renderHook({ ...failedThread, publishAttemptId: scenario === 'legacy' ? undefined : 'attempt-1' }, '/mu');
    usePendingPostNavigationStore.getState().showPendingPost(failedThread.index);
    expect(latestValue.retryUnavailableReason).toBe(scenario === 'no locks' ? 'post_retry_browser' : 'post_retry_unavailable');
    await retry();
    expect(testState.retryMock).not.toHaveBeenCalled();
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).toHaveBeenCalledExactlyOnceWith(failedThread.index, 'first');
    expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
  });

  it('will not delete the occupant of a stale slot, and can delete the original row after compaction', async () => {
    const moved = { ...failedPost, index: 6 };
    history[6] = { ...moved, state: 'stopped' };
    const staleDelete = latestValue.onDeleteFailedPost;
    renderHook(failedPost, undefined, { ...failedPost, publishAttemptId: 'neighbor' });
    await act(staleDelete);
    await act(latestValue.onDeleteFailedPost);
    await retry();
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.retryMock).not.toHaveBeenCalled();
    renderHook(moved);
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).toHaveBeenCalledExactlyOnceWith(6, 'first');
  });

  it('does not delete a different legacy draft when both rows lack an attempt ID', async () => {
    const legacy = { ...failedPost, publishAttemptId: undefined };
    renderHook(legacy, undefined, { ...legacy, content: 'neighbor' });
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    renderHook({ ...legacy, index: 6 });
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).toHaveBeenCalledExactlyOnceWith(6, 'first');
  });

  it('keeps Delete bound to the displayed legacy row when an equal twin replaces it', async () => {
    const first = { ...failedPost, publishAttemptId: undefined };
    const twin = { ...first };
    renderHook(first);
    renderHook(first, undefined, twin);
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    renderHook(twin);
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).toHaveBeenCalledExactlyOnceWith(twin.index, 'first');
  });

  it.each(['publishing', 'stopped'])('only offers local removal for a stopped unconfirmed thread (%s)', async (state) => {
    const post = { ...failedThread, state: 'unconfirmed', publishingState: 'unconfirmed' };
    history[post.index] = { ...post, state };
    usePendingPostNavigationStore.getState().showPendingPost(post.index);
    act(() => root.render(<FailedPublishNotice post={post} deleteRedirectPath='/mu' />));
    expect(container.textContent).toContain('post_delivery_unknown');
    const buttons = Array.from(container.querySelectorAll('button'));
    expect(buttons.map((button) => button.textContent)).toEqual(state === 'stopped' ? ['remove_local_copy'] : []);
    if (state === 'stopped') {
      await act(async () => buttons[0].click());
      expect(testState.deleteCommentMock).toHaveBeenCalledExactlyOnceWith(post.index, 'first');
      expect(testState.navigateMock).toHaveBeenCalledWith('/mu', { replace: true });
    }
    expect(testState.retryMock).not.toHaveBeenCalled();
    expect(testState.publishCommentMock).not.toHaveBeenCalled();
  });

  it('does not delete under a reassigned account name', async () => {
    testState.accounts.accountNamesToAccountIds.first = 'account-2';
    await act(latestValue.onDeleteFailedPost);
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
  });

  it('releases the request after a rejected retry and keeps the failed row available', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    testState.retryMock.mockRejectedValueOnce(new Error('creation failed'));
    await retry();
    expect(latestValue.isRetryingFailedPost).toBe(false);
    expect(testState.alertMock).toHaveBeenCalledWith(expect.stringContaining('creation failed'));
    await retry();
    expect(testState.retryMock).toHaveBeenCalledTimes(2);
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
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
    useTripcodeStore.setState({ inputs: {} });
  };

  it('releases the retry without claiming the draft if the rules change after signing', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    testState.signTripcodeMock.mockImplementationOnce(async ({ readOptions, writeOptions }) => {
      writeOptions({ ...readOptions(), displayName: getProofName('A', 'C'), timestamp: 1 }, () => 'tripcode_sign_failed');
      return true;
    });
    await retryTripcodePost('#hunter2');
    expect(testState.retryMock).not.toHaveBeenCalled();
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.alertMock).toHaveBeenCalledWith(expect.stringContaining('tripcode_sign_failed'));
    expect(latestValue.isRetryingFailedPost).toBe(false);
  });

  it('signs a tripcode post again for its retry, which publishes with a new timestamp', async () => {
    expect(getFailedPostRetryPublishOptions(tripcodePost)?.author).toEqual({ address: '0x123', displayName: 'Alice' });
    const getSignedFrom = signRetryAs(getProofName('A', 'C'));

    await retryTripcodePost('#hunter2');

    expect(testState.signTripcodeMock).toHaveBeenCalledWith(expect.objectContaining({ secret: { normal: 'hunter2' } }));
    expect(getSignedFrom()).toMatchObject({ author: { address: '0x123', displayName: 'Alice' } });
    expect(testState.retryMock).toHaveBeenCalledTimes(1);
    expect(testState.lastPublishOptions).toMatchObject({ author: { displayName: getProofName('A', 'C') }, timestamp: 1_800_000_000 });
  });

  it('signs a retried tripcode post again before its republish after a wrong challenge answer', async () => {
    signRetryAs(getProofName('A', 'C'));
    await retryTripcodePost('#hunter2');
    const callbacks = testState.lastPublishOptions as Record<string, any>;

    const getSignedFrom = signRetryAs(getProofName('A', 'D'));
    const published = { communityAddress: 'music.bso', content: 'retry me', author: { address: '0x123', displayName: getProofName('A', 'C') }, timestamp: 1_800_000_060 };
    expect(callbacks.validatePreparedComment).toBeTypeOf('function');
    const republished = await callbacks.onBeforeRepublish(published);

    expect(testState.signTripcodeMock).toHaveBeenCalledTimes(2);
    expect(testState.signTripcodeMock).toHaveBeenLastCalledWith(expect.objectContaining({ secret: { normal: 'hunter2' } }));
    expect(getSignedFrom()).toEqual({ ...published, author: { address: '0x123', displayName: 'Alice' } });
    expect(republished).toEqual({
      ...published,
      validatePreparedComment: expect.any(Function),
      author: { address: '0x123', displayName: getProofName('A', 'D') },
      timestamp: 1_800_000_000,
    });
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
  });

  it('keeps the next reply ready for republish after a late cancel on a reused row', async () => {
    signRetryAs(getProofName('A', 'C'));
    await retryTripcodePost('#hunter2');
    const first = testState.lastPublishOptions!;
    useTripcodeStore.setState({ inputs: { 'account-1': '#hunter2' } });
    renderHook({ ...tripcodePost, content: 'second', publishAttemptId: 'attempt-2' });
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
    useFailedPostRetryStore.getState().startRetry('account-1', 'attempt-2');

    const recoverableError = new Error('could not decrypt the challenge');
    act(() => callbacks.onError(recoverableError, { cid: undefined }, { final: false }));
    expect(testState.alertMock).not.toHaveBeenCalled();
    expect(useFailedPostRetryStore.getState().busy).toEqual([{ accountId: 'account-1', attemptId: 'attempt-2' }]);
    expect(consoleWarnSpy).toHaveBeenCalledWith(expect.any(String), recoverableError);
    await expect(callbacks.onBeforeRepublish(published)).resolves.not.toBe(published);

    act(() => callbacks.onError(new Error('the board never answered'), { cid: undefined }, { final: true }));
    expect(testState.alertMock).toHaveBeenCalledWith('Failed to retry post: the board never answered');
    expect(useFailedPostRetryStore.getState().busy).toEqual([{ accountId: 'account-1', attemptId: 'attempt-2' }]);
    await expect(callbacks.onBeforeRepublish(published)).resolves.toBe(published);
  });

  it("does not retry a tripcode post once the name field no longer holds the post's tripcode", async () => {
    // The field was cleared: the post would be republished without the trip it showed.
    await retryTripcodePost(undefined);

    expect(testState.signTripcodeMock).not.toHaveBeenCalled();
    expect(testState.retryMock).not.toHaveBeenCalled();
    expect(testState.alertMock).toHaveBeenCalledTimes(1);

    // The field holds another tripcode: the post would be republished under a different trip.
    signRetryAs(getProofName('D', 'C'));
    await retryTripcodePost('#other');

    expect(testState.signTripcodeMock).toHaveBeenCalledTimes(1);
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(testState.retryMock).not.toHaveBeenCalled();
    expect(testState.alertMock).toHaveBeenCalledTimes(2);
    expect(latestValue.isRetryingFailedPost).toBe(false);
  });

  it('reserves the attempt before signing and publishes it once even if the button remounts at a new index', async () => {
    const gate = Promise.withResolvers<void>();
    useTripcodeStore.setState({ inputs: { 'account-1': '#hunter2' } });
    renderHook(tripcodePost);
    testState.signTripcodeMock.mockImplementationOnce(async ({ writeOptions }) => {
      await gate.promise;
      writeOptions({ displayName: getProofName('A', 'D'), timestamp: 1_800_000_000 });
      return true;
    });
    act(() => {
      void latestValue.onRetryFailedPost();
      void latestValue.onRetryFailedPost();
      void latestValue.onDeleteFailedPost();
    });
    act(() =>
      root.render(
        <StrictMode>
          <FailedPostRetryPublisher />
        </StrictMode>,
      ),
    );
    renderHook({ ...tripcodePost, index: 6 });
    expect(latestValue.isRetryingFailedPost).toBe(true);
    await retry();
    testState.accounts.activeAccountId = 'account-2';
    await act(async () => gate.resolve());
    expect(testState.signTripcodeMock).toHaveBeenCalledOnce();
    expect(testState.retryMock).toHaveBeenCalledExactlyOnceWith(tripcodePost);
    expect(testState.lastPublishOptions).toMatchObject({ accountName: 'first', author: { displayName: getProofName('A', 'D') } });
    expect(testState.deleteCommentMock).not.toHaveBeenCalled();
    expect(latestValue.isRetryingFailedPost).toBe(false);
  });
});
