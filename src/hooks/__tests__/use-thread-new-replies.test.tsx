import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { isAccountComment, type Comment } from '@bitsocial/bitsocial-react-hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import useThreadNewReplies from '../use-thread-new-replies';
import useThreadLiveUpdatesStore from '../../stores/use-thread-live-updates-store';
import { accountsStore, signerKeyStore } from '../../lib/bitsocial-internals/stores';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

vi.mock('@bitsocial/bitsocial-react-hooks', async (importOriginal) => {
  const { isAccountComment } = await importOriginal<typeof import('@bitsocial/bitsocial-react-hooks')>();
  return { isAccountComment: vi.fn(isAccountComment) };
});

// Synthetic signer from the hooks' cross-device account tests. Only the hooks handle key recovery.
const publicKey = 'C7w0aldmfDgBIL2cf9flHSxf3+o3zS9b9AWyxr9vLXg';
const oldBackup = { privateKey: 'ZGVmZ2hpamtsbW5vcHFyc3R1dnd4eXp7fH1+f4CBgoM' };
const setSigner = (signer: { publicKey?: string; privateKey?: string }) =>
  accountsStore.setState({ accounts: { local: { id: 'local', signer } }, activeAccountId: 'local' });

type HarnessProps = { enabled?: boolean; hasMore?: boolean; post: Comment; replies: Comment[] };

let container: HTMLDivElement;
let root: Root;
let markerCid: string | undefined;
const recordNewRepliesMock = vi.fn();

const Harness = ({ enabled = true, hasMore = false, post, replies }: HarnessProps) => {
  markerCid = useThreadNewReplies({ enabled, hasMore, post, replies });
  return null;
};

const render = async (props: HarnessProps) => {
  await act(async () => {
    root.render(createElement(Harness, props));
  });
};

const reply = (cid: string, fields: Partial<Comment> = {}) => ({ cid, parentCid: 'op', postCid: 'op', ...fields }) as Comment;
const post = { cid: 'op', number: 1, replyCount: 2, updatedAt: 100 } as Comment;
const startUpdate = () => useThreadLiveUpdatesStore.setState({ updatesStarted: 1 });
const tagged = (cid: string, fields: Partial<Comment> = {}) => reply(cid, { raw: { commentUpdate: { cid, pseudonymityAuthorTag: 'tag' } }, ...fields });

describe('useThreadNewReplies', () => {
  let previousAccounts: ReturnType<typeof accountsStore.getState>;
  let previousSignerKey: ReturnType<typeof signerKeyStore.getState>;

  beforeEach(() => {
    recordNewRepliesMock.mockReset();
    useThreadLiveUpdatesStore.getState().resetState();
    useThreadLiveUpdatesStore.setState({ recordNewReplies: recordNewRepliesMock });
    markerCid = undefined;
    previousAccounts = accountsStore.getState();
    previousSignerKey = signerKeyStore.getState();
    setSigner({ publicKey });
    accountsStore.setState({
      accountsComments: { local: [{ accountId: 'local', index: 0 }] },
      commentCidsToAccountsComments: { mine: { accountId: 'local', accountCommentIndex: 0 } },
    });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    vi.useRealTimers();
    act(() => root.unmount());
    container.remove();
    vi.mocked(isAccountComment).mockReset();
    accountsStore.setState(previousAccounts, true);
    signerKeyStore.setState(previousSignerKey, true);
    useThreadLiveUpdatesStore.getState().resetState();
  });

  it('treats replies shown before the first update as read', async () => {
    await render({ post, replies: [reply('a'), reply('b')] });
    await render({ post, replies: [reply('a'), reply('b'), reply('c')] });

    expect(recordNewRepliesMock).not.toHaveBeenCalled();
  });

  it('ignores community tags and immediately recognizes a reply signed on another device', async () => {
    await render({ post, replies: [reply('a')] });
    startUpdate();
    const own = reply('another-device', { number: 5, signature: { publicKey } });
    const other = tagged('c', { content: '>>5', signature: { publicKey: 'other' } });
    await render({ post, replies: [reply('a'), own, other] });
    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'a', quotesOwnPost: true });
  });

  it('waits for an older backup to recognize an own reply and its quote, even without a tag', async () => {
    setSigner(oldBackup);
    await render({ post, replies: [reply('a')] });
    startUpdate();
    const own = reply('another-device', { number: 5, signature: { publicKey } });
    await render({ post, replies: [reply('a'), own, reply('c', { content: '>>5' })] });
    await act(async () => {
      await vi.waitFor(() => expect(signerKeyStore.getState().derivePublicKey).toBeDefined());
    });
    expect(isAccountComment(own)).toBe(true);
    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'a', quotesOwnPost: true });
  });

  it('uses history immediately for an aliased post and a pending comment without trusting a tag', async () => {
    setSigner(oldBackup);
    const pending = { accountId: 'local', index: 0, number: 7 } as Comment;
    const own = tagged('mine', { number: 5, signature: { publicKey: 'alias' } });
    await render({ post, replies: [reply('a'), pending, own] });
    startUpdate();
    const replies = [reply('a'), pending, own, tagged('quote', { content: '>>7' })];
    await render({ post, replies });
    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'mine', quotesOwnPost: true });
    await render({ post, replies: [...replies, reply('answer', { parentCid: 'mine' })] });
    expect(recordNewRepliesMock).toHaveBeenLastCalledWith({ count: 1, lastReadReplyCid: 'quote', quotesOwnPost: true });
  });

  it('does not treat an index from a different account as pending history', async () => {
    const pending = { accountId: 'other', index: 0, number: 7 } as Comment;
    await render({ post, replies: [reply('a'), pending] });
    startUpdate();
    await render({ post, replies: [reply('a'), pending, reply('quote', { content: '>>7' })] });
    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'a', quotesOwnPost: false });
  });

  it('falls back once after 10 seconds if the signer lookup never loads', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    setSigner(oldBackup);
    vi.mocked(isAccountComment).mockReturnValue(false);
    await render({ post, replies: [reply('a')] });
    startUpdate();
    const replies = [reply('a'), reply('unknown', { signature: { publicKey } })];
    await render({ post, replies });
    await act(async () => {
      vi.advanceTimersByTime(9_999);
    });
    expect(recordNewRepliesMock).not.toHaveBeenCalled();
    await render({ post, replies: [...replies] });
    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'a', quotesOwnPost: false });
  });

  it('reports replies that appear after an update, below the last reply read', async () => {
    await render({ post, replies: [reply('a'), reply('b')] });
    startUpdate();
    await render({ post, replies: [reply('a'), reply('b'), reply('c'), reply('mine'), reply('d', { content: 'hi' })] });

    expect(recordNewRepliesMock).toHaveBeenCalledTimes(1);
    expect(recordNewRepliesMock).toHaveBeenCalledWith({ count: 2, lastReadReplyCid: 'b', quotesOwnPost: false });

    await render({ post, replies: [reply('a'), reply('b'), reply('c'), reply('mine', { number: 5 }), reply('d'), reply('e', { content: '>>5' })] });
    expect(recordNewRepliesMock).toHaveBeenLastCalledWith({ count: 1, lastReadReplyCid: 'd', quotesOwnPost: true });
  });

  it('waits for the loaded replies before taking the read baseline', async () => {
    startUpdate();
    await render({ post, replies: [] });
    await render({ post, replies: [reply('a'), reply('b')] });
    expect(recordNewRepliesMock).not.toHaveBeenCalled();

    await render({ post, replies: [reply('a'), reply('b'), reply('c')] });
    expect(recordNewRepliesMock).toHaveBeenCalledWith({ count: 1, lastReadReplyCid: 'b', quotesOwnPost: false });
  });

  it('reports the first reply to an empty thread without a marker position', async () => {
    const emptyPost = { ...post, replyCount: 0 } as Comment;
    await render({ post: emptyPost, replies: [] });
    startUpdate();
    await render({ post: emptyPost, replies: [reply('a')] });

    expect(recordNewRepliesMock).toHaveBeenCalledWith({ count: 1, lastReadReplyCid: undefined, quotesOwnPost: false });
  });

  it('ignores replies loaded by pagination, including the last page', async () => {
    await render({ hasMore: true, post, replies: [reply('a'), reply('b')] });
    startUpdate();
    await render({ hasMore: true, post, replies: [reply('a'), reply('b'), reply('c')] });
    await render({ hasMore: false, post, replies: [reply('a'), reply('b'), reply('c'), reply('d')] });
    expect(recordNewRepliesMock).not.toHaveBeenCalled();

    await render({ hasMore: false, post, replies: [reply('a'), reply('b'), reply('c'), reply('d'), reply('e')] });
    expect(recordNewRepliesMock).toHaveBeenCalledWith({ count: 1, lastReadReplyCid: 'd', quotesOwnPost: false });
  });

  it('ignores the last page when an update starts during pagination', async () => {
    await render({ hasMore: true, post, replies: [reply('a')] });
    useThreadLiveUpdatesStore.setState({ isUpdating: true, updatesStarted: 1 });
    const refreshedPost = { ...post, updatedAt: 101 };
    await render({ hasMore: true, post: refreshedPost, replies: [reply('a')] });
    await render({ post: refreshedPost, replies: [reply('a'), reply('b')] });
    expect(recordNewRepliesMock).not.toHaveBeenCalled();

    await render({ post: { ...refreshedPost, replyCount: 3 }, replies: [reply('a'), reply('b'), reply('c')] });
    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'b', quotesOwnPost: false });
  });

  it('still reports replies after an update briefly reloads the reply pages', async () => {
    await render({ post, replies: [reply('a'), reply('b')] });
    useThreadLiveUpdatesStore.setState({ isUpdating: true, updatesStarted: 1 });
    await render({ hasMore: true, post, replies: [reply('a')] });
    useThreadLiveUpdatesStore.setState({ isUpdating: false });
    await render({ hasMore: false, post, replies: [reply('a'), reply('b'), reply('c')] });

    expect(recordNewRepliesMock).toHaveBeenCalledWith({ count: 1, lastReadReplyCid: 'b', quotesOwnPost: false });
  });

  it('keeps waiting for reloaded pages across a re-render after the update settles', async () => {
    const replies = [reply('a'), reply('b')];
    await render({ post, replies });
    useThreadLiveUpdatesStore.setState({ isUpdating: true, updatesStarted: 1 });
    await render({ hasMore: true, post, replies });
    useThreadLiveUpdatesStore.setState({ isUpdating: false });
    await render({ hasMore: true, post, replies: [...replies] });
    await render({ post, replies: [...replies, reply('c')] });

    expect(recordNewRepliesMock).toHaveBeenCalledExactlyOnceWith({ count: 1, lastReadReplyCid: 'b', quotesOwnPost: false });
  });

  it('treats an incomplete feed from another account as pagination even during a refresh', async () => {
    await render({ post, replies: [reply('a')] });
    useThreadLiveUpdatesStore.setState({ isUpdating: true, updatesStarted: 1 });
    await act(async () => {
      accountsStore.setState({ accounts: { other: { id: 'other', signer: { publicKey: 'other' } } }, activeAccountId: 'other' });
      root.render(createElement(Harness, { post, hasMore: true, replies: [reply('a')] }));
    });
    await render({ post, replies: [reply('a'), reply('b')] });

    expect(recordNewRepliesMock).not.toHaveBeenCalled();
  });

  it('returns the unread marker only on the thread page', async () => {
    useThreadLiveUpdatesStore.setState({ unreadMarkerCid: 'b' });

    await render({ post, replies: [reply('a'), reply('b')] });
    expect(markerCid).toBe('b');

    await render({ enabled: false, post, replies: [reply('a'), reply('b')] });
    expect(markerCid).toBeUndefined();
  });
});
