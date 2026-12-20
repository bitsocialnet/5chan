import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useThreadLiveUpdatesStore, { THREAD_REPLIES_SETTLE_MS, THREAD_UPDATE_TIMEOUT_MS } from '../use-thread-live-updates-store';

const getState = () => useThreadLiveUpdatesStore.getState();

const setPageScrollable = (scrollable: boolean) => {
  Object.defineProperty(document.documentElement, 'scrollHeight', { configurable: true, value: scrollable ? 3000 : 500 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 800, writable: true });
};

const setDocumentHidden = (hidden: boolean) => {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
};

// Lets the refresh promise chain settle without advancing fake timers.
const flushPromises = async () => {
  for (let index = 0; index < 5; index += 1) await Promise.resolve();
};

const openThreadWithRefresh = (refresh = vi.fn(async () => true)) => {
  getState().openThread('thread-1');
  getState().setRefreshThread(refresh);
  return refresh;
};

// Runs a countdown to zero and resolves its refresh, leaving the update collecting replies.
const runCountdownToUpdate = async (seconds: number) => {
  await vi.advanceTimersByTimeAsync(seconds * 1000);
  await flushPromises();
};

const settleUpdate = async () => {
  await vi.advanceTimersByTimeAsync(THREAD_REPLIES_SETTLE_MS);
};

describe('useThreadLiveUpdatesStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    sessionStorage.clear();
    setPageScrollable(true);
    setDocumentHidden(false);
    getState().resetState();
  });

  afterEach(() => {
    getState().resetState();
    vi.useRealTimers();
  });

  it('counts down from 10 when Auto is checked, then updates', async () => {
    const refresh = openThreadWithRefresh();

    getState().setEnabled(true);
    expect(getState().status).toEqual({ type: 'countdown', seconds: 10 });

    await vi.advanceTimersByTimeAsync(1000);
    expect(getState().status).toEqual({ type: 'countdown', seconds: 9 });

    await vi.advanceTimersByTimeAsync(8000);
    expect(getState().status).toEqual({ type: 'countdown', seconds: 1 });
    expect(refresh).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1000);
    expect(getState().status).toEqual({ type: 'updating' });
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(refresh).toHaveBeenCalledWith({ force: false, signal: expect.any(AbortSignal) });
  });

  it('updates on time after a hidden tab throttles the countdown timers', async () => {
    const refresh = openThreadWithRefresh();
    getState().setEnabled(true);

    // A throttled tab can sleep through many one-second ticks and wake once a minute.
    vi.setSystemTime(Date.now() + 60_000);
    await vi.advanceTimersByTimeAsync(1000);

    expect(getState().status).toEqual({ type: 'updating' });
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('ignores Auto until a thread is open, then retries while the thread cannot refresh yet', async () => {
    getState().setEnabled(true);
    expect(getState()).toMatchObject({ enabled: false, status: { type: 'idle' } });

    getState().openThread('thread-1');
    getState().setEnabled(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getState()).toMatchObject({ status: { type: 'countdown', seconds: 10 }, updatesStarted: 0 });

    const refresh = vi.fn(async () => true);
    getState().setRefreshThread(refresh);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('waits one step longer after each empty update and returns to 10 after new posts', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);

    await runCountdownToUpdate(10);
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 15 });

    await runCountdownToUpdate(15);
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 20 });

    await runCountdownToUpdate(20);
    getState().recordNewReplies({ count: 2, lastReadReplyCid: 'reply-4', quotesOwnPost: false });
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 10 });
  });

  it('counts each finished update that brought new posts once, when 4chan dispatches 4chanThreadUpdated', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);

    await runCountdownToUpdate(10);
    await settleUpdate();
    expect(getState().updatesWithNewPosts).toBe(0);

    await runCountdownToUpdate(15);
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-1', quotesOwnPost: false });
    getState().recordNewReplies({ count: 2, lastReadReplyCid: 'reply-2', quotesOwnPost: false });
    expect(getState().updatesWithNewPosts).toBe(0);
    await settleUpdate();
    expect(getState().updatesWithNewPosts).toBe(1);
  });

  it('stops escalating at five minutes', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);

    for (const seconds of [10, 15, 20, 30, 60, 90, 120, 180, 240, 300]) {
      await runCountdownToUpdate(seconds);
      await settleUpdate();
    }

    expect(getState().status).toEqual({ type: 'countdown', seconds: 300 });
  });

  it('reports a manual update result without marking replies unread', async () => {
    const refresh = openThreadWithRefresh();

    getState().forceUpdate();
    expect(getState().status).toEqual({ type: 'updating' });
    expect(refresh).toHaveBeenCalledWith({ force: true, signal: expect.any(AbortSignal) });
    await flushPromises();
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-2', quotesOwnPost: true });
    getState().recordNewReplies({ count: 2, lastReadReplyCid: 'reply-3', quotesOwnPost: false });
    await settleUpdate();

    expect(getState()).toMatchObject({
      faviconAlert: undefined,
      isUpdating: false,
      status: { type: 'new-posts', count: 3 },
      unreadCount: 0,
      unreadMarkerCid: undefined,
    });

    getState().forceUpdate();
    await flushPromises();
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'no-new-posts' });
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it('ignores Update while an update is already running', async () => {
    let resolveRefresh: (value: boolean) => void = () => undefined;
    const refresh = openThreadWithRefresh(vi.fn(() => new Promise<boolean>((resolve) => (resolveRefresh = resolve))));

    getState().forceUpdate();
    getState().forceUpdate();
    expect(refresh).toHaveBeenCalledTimes(1);

    resolveRefresh(true);
    await flushPromises();
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'no-new-posts' });
  });

  it('marks automatic updates unread and clears them at the bottom of the thread', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);

    await runCountdownToUpdate(10);
    getState().recordNewReplies({ count: 3, lastReadReplyCid: 'reply-5', quotesOwnPost: false });
    await settleUpdate();
    expect(getState()).toMatchObject({ faviconAlert: 'new-posts', unreadCount: 3, unreadMarkerCid: 'reply-5' });

    await runCountdownToUpdate(10);
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-8', quotesOwnPost: true });
    await settleUpdate();
    expect(getState()).toMatchObject({ faviconAlert: 'new-replies', unreadCount: 4, unreadMarkerCid: 'reply-5' });

    await runCountdownToUpdate(10);
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-9', quotesOwnPost: false });
    await settleUpdate();
    expect(getState()).toMatchObject({ faviconAlert: 'new-replies', unreadCount: 5 });

    getState().clearUnread();
    expect(getState()).toMatchObject({ faviconAlert: undefined, unreadCount: 0, unreadMarkerCid: undefined });
  });

  it('never puts the divider under an unread reply on a previously empty thread', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);
    await runCountdownToUpdate(10);
    getState().recordNewReplies({ count: 1, quotesOwnPost: false });
    await settleUpdate();
    await runCountdownToUpdate(10);
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-1', quotesOwnPost: false });
    expect(getState()).toMatchObject({ unreadCount: 2, unreadMarkerCid: undefined });

    getState().clearUnread();
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-2', quotesOwnPost: false });
    expect(getState()).toMatchObject({ unreadCount: 1, unreadMarkerCid: 'reply-2' });
  });

  it('shows the new post count as status when the thread does not scroll', async () => {
    setPageScrollable(false);
    openThreadWithRefresh();
    getState().setEnabled(true);

    await runCountdownToUpdate(10);
    getState().recordNewReplies({ count: 2, lastReadReplyCid: 'reply-1', quotesOwnPost: false });
    expect(getState().status).toEqual({ type: 'new-posts', count: 2 });
    expect(getState().unreadCount).toBe(0);

    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 10 });
  });

  it('shows a connection error that keeps why the refresh failed or never settled', async () => {
    openThreadWithRefresh(vi.fn(async () => false));
    getState().forceUpdate();
    await flushPromises();
    expect(getState()).toMatchObject({
      isUpdating: false,
      status: { type: 'error', reason: 'connection', error: expect.objectContaining({ message: 'Thread refresh failed' }) },
    });

    const refreshError = new Error('All gateways failed');
    getState().setRefreshThread(vi.fn(async () => Promise.reject(refreshError)));
    getState().forceUpdate();
    await flushPromises();
    expect(getState().status).toEqual({ type: 'error', reason: 'connection', error: refreshError });

    getState().setThreadPost({ cid: 'thread-1', communityAddress: 'board.bso', updatingState: 'fetching-ipfs' });
    getState().setRefreshThread(vi.fn(() => new Promise<boolean>(() => undefined)));
    getState().forceUpdate();
    await vi.advanceTimersByTimeAsync(THREAD_UPDATE_TIMEOUT_MS - 1);
    expect(getState().status).toEqual({ type: 'updating' });
    await vi.advanceTimersByTimeAsync(1);
    expect(getState()).toMatchObject({
      isUpdating: false,
      status: {
        type: 'error',
        reason: 'connection',
        error: expect.objectContaining({
          message: 'Thread update timed out after 60 seconds',
          // Unknown fields such as the post's state are left out rather than copied as "[undefined]"
          details: { threadCid: 'thread-1', communityAddress: 'board.bso', updatingState: 'fetching-ipfs' },
        }),
      },
    });
  });

  it('tells a refresh when its update stops waiting for it', async () => {
    const signals: AbortSignal[] = [];
    getState().openThread('thread-1');
    getState().setRefreshThread(({ signal }) => {
      signals.push(signal);
      return new Promise<boolean>(() => undefined);
    });

    getState().forceUpdate();
    await vi.advanceTimersByTimeAsync(THREAD_UPDATE_TIMEOUT_MS - 1);
    expect(signals[0].aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signals[0].aborted).toBe(true);

    getState().forceUpdate();
    expect(signals[1].aborted).toBe(false);
    getState().openThread('thread-2');
    expect(signals[1].aborted).toBe(true);
  });

  it('leaves the signal of a refresh that settled in time alone', async () => {
    const signals: AbortSignal[] = [];
    getState().openThread('thread-1');
    getState().setRefreshThread(async ({ signal }) => {
      signals.push(signal);
      return true;
    });

    getState().forceUpdate();
    await flushPromises();
    await settleUpdate();
    getState().resetState();
    await vi.advanceTimersByTimeAsync(THREAD_UPDATE_TIMEOUT_MS);

    expect(signals[0].aborted).toBe(false);
  });

  it('checks a hidden tab 10 seconds after it hides, then backs off from the one-minute step like 4chan', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);

    setDocumentHidden(true);
    getState().handleVisibilityChange();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 10 });

    await runCountdownToUpdate(10);
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 90 });

    await runCountdownToUpdate(90);
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-1', quotesOwnPost: false });
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 60 });

    setDocumentHidden(false);
    getState().handleVisibilityChange();
    await runCountdownToUpdate(10);
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 15 });
  });

  it('returns a late reply batch to the first delay', async () => {
    openThreadWithRefresh();
    getState().setEnabled(true);

    await runCountdownToUpdate(10);
    await settleUpdate();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 15 });

    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-1', quotesOwnPost: false });
    expect(getState().status).toEqual({ type: 'countdown', seconds: 10 });
    await vi.advanceTimersByTimeAsync(1000);
    expect(getState().status).toEqual({ type: 'countdown', seconds: 9 });
  });

  it('keeps Auto per thread for the browser session', () => {
    openThreadWithRefresh();
    getState().setEnabled(true);
    expect(sessionStorage.getItem('5chan-thread-auto-update:thread-1')).toBe('1');

    getState().openThread('thread-2');
    expect(getState()).toMatchObject({ enabled: false, status: { type: 'idle' }, threadCid: 'thread-2' });

    getState().openThread('thread-1');
    expect(getState()).toMatchObject({ enabled: true, status: { type: 'countdown', seconds: 10 } });

    getState().setEnabled(false);
    expect(sessionStorage.getItem('5chan-thread-auto-update:thread-1')).toBeNull();
    expect(getState().status).toEqual({ type: 'idle' });
  });

  it('keeps showing the running update when Auto is unchecked mid-update', async () => {
    let resolveRefresh: (value: boolean) => void = () => undefined;
    openThreadWithRefresh(vi.fn(() => new Promise<boolean>((resolve) => (resolveRefresh = resolve))));
    getState().setEnabled(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(getState().status).toEqual({ type: 'updating' });

    getState().setEnabled(false);
    expect(getState().status).toEqual({ type: 'updating' });

    resolveRefresh(true);
    await flushPromises();
    await settleUpdate();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(getState().status).toEqual({ type: 'no-new-posts' });
  });

  it('ignores an update result that lands after the thread changed', async () => {
    let resolveRefresh: (value: boolean) => void = () => undefined;
    openThreadWithRefresh(vi.fn(() => new Promise<boolean>((resolve) => (resolveRefresh = resolve))));
    getState().forceUpdate();

    getState().openThread('thread-2');
    resolveRefresh(false);
    await flushPromises();
    await settleUpdate();

    expect(getState()).toMatchObject({ isUpdating: false, status: { type: 'idle' }, threadCid: 'thread-2' });
  });

  it('stops for good when the open thread dies, and explains itself when asked', async () => {
    const refresh = openThreadWithRefresh();
    getState().setEnabled(true);

    getState().markThreadDead('archived', true);
    expect(getState()).toMatchObject({
      deadReason: 'archived',
      enabled: false,
      faviconAlert: 'dead',
      status: { type: 'error', reason: 'archived' },
    });
    expect(sessionStorage.getItem('5chan-thread-auto-update:thread-1')).toBeNull();

    await vi.advanceTimersByTimeAsync(30_000);
    getState().setEnabled(true);
    getState().clearUnread();
    expect(getState()).toMatchObject({ enabled: false, faviconAlert: 'dead' });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('preserves the archived status when replies arrive after the thread dies', () => {
    openThreadWithRefresh();
    getState().forceUpdate();
    getState().markThreadDead('archived', true);
    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-1', quotesOwnPost: true });

    expect(getState()).toMatchObject({ status: { type: 'error', reason: 'archived' }, faviconAlert: 'dead' });
  });

  it.each([true, false])('keeps late Auto replies unread for the catalog pin without changing the archive alert (announced: %s)', async (announce) => {
    openThreadWithRefresh();
    getState().setEnabled(true);
    await runCountdownToUpdate(10);
    getState().markThreadDead('archived', announce);
    const { status, faviconAlert } = getState();

    getState().recordNewReplies({ count: 1, lastReadReplyCid: 'reply-2', quotesOwnPost: true });
    await settleUpdate();
    expect(getState()).toMatchObject({ enabled: false, status, faviconAlert, unreadCount: 1, unreadMarkerCid: 'reply-2' });

    getState().clearUnread();
    expect(getState()).toMatchObject({ status, faviconAlert, unreadCount: 0, unreadMarkerCid: undefined });
  });

  it('keeps an already archived thread quiet until Update is clicked', () => {
    const refresh = openThreadWithRefresh();

    getState().markThreadDead('deleted', false);
    expect(getState()).toMatchObject({ faviconAlert: undefined, status: { type: 'idle' } });

    getState().forceUpdate();
    expect(getState().status).toEqual({ type: 'error', reason: 'deleted' });
    expect(refresh).not.toHaveBeenCalled();
  });

  it('clears an update or restored countdown that started before the thread loaded as archived', async () => {
    openThreadWithRefresh(vi.fn(() => new Promise<boolean>(() => undefined)));
    getState().forceUpdate();
    expect(getState().status).toEqual({ type: 'updating' });
    getState().markThreadDead('archived', false);
    expect(getState()).toMatchObject({ isUpdating: false, status: { type: 'idle' } });

    getState().resetState();
    sessionStorage.setItem('5chan-thread-auto-update:thread-1', '1');
    openThreadWithRefresh();
    expect(getState().status).toEqual({ type: 'countdown', seconds: 10 });
    getState().markThreadDead('archived', false);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(getState()).toMatchObject({ enabled: false, status: { type: 'idle' } });
  });
});
