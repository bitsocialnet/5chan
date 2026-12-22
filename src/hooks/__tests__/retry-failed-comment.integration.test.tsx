import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type Author, createAccount, deleteComment, setActiveAccount, useAccountComment, usePublishComment } from '@bitsocial/bitsocial-react-hooks';
import { Comment, type PKC } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-js/pkc-js-mock.js';
import database from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js';
import { resetAccountsDatabaseAndStore, resetAccountsStore } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import FailedPublishNotice from '../../components/failed-publish-notice';
import { hasLocalPublishNotice } from '../../lib/utils/comment-utils';
import FailedPostRetryPublisher from '../../components/failed-post-retry-publisher';
import { accountsStore, communitiesStore } from '../../lib/bitsocial-internals/stores';
import * as tripcode from '../../lib/tripcode-crypto';
import { applyCommunityWordfilters } from '../../lib/bitsocial-internals/utils';
import { parseTripcodeProof } from '../../lib/utils/tripcode-utils';
import useCancellationSaveStore from '../../stores/use-cancellation-save-store';
import useChallengesStore from '../../stores/use-challenges-store';
import useTripcodeStore from '../../stores/use-tripcode-store';
import useDeleteFailedPost from '../use-delete-failed-post';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

const board = { address: 'music.bso', publicKey: 'board-key', updatedAt: 1, challenges: [] };

const draft = { communityAddress: 'music.bso', content: 'reply', parentCid: 'parent', postCid: 'thread' };
let root: Root;
let container: HTMLDivElement;
let actions: ReturnType<typeof useDeleteFailedPost>;
let accountId: string;

const FailedReply = ({ index }: { index: number }) => {
  const reply = useAccountComment({ commentIndex: index });
  actions = useDeleteFailedPost(reply);
  return hasLocalPublishNotice(reply) ? <FailedPublishNotice post={reply} /> : null;
};

const history = () => database.getAccountComments(accountId);
const retryReply = () =>
  act(async () => {
    await actions.onRetryFailedPost();
  });

const renderReply = (key = 0, index = 0) =>
  act(async () => {
    root.render(
      <MemoryRouter>
        <FailedPostRetryPublisher />
        <FailedReply key={key} index={index} />
      </MemoryRouter>,
    );
  });

const mountReply = async (original: Author = {}, publication: Partial<typeof draft> = draft) => {
  const publicKey = accountsStore.getState().accounts[accountId].author.publicKey;
  const author = { address: publicKey, publicKey, ...original };
  const failed = { ...publication, author, timestamp: 1000, state: 'stopped', publishingState: 'failed' };
  await database.addAccountComment(accountId, failed);
  await database.addAccountComment(accountId, { ...failed, content: 'neighbor' });
  await resetAccountsStore();
  const pkc = accountsStore.getState().accounts[accountId].pkc as PKC;
  const create = vi.spyOn(pkc, 'createComment');
  // Use the PKC mock from vitest.setup, with a deterministic challenge instead of a timer.
  const publish = vi.spyOn(Comment.prototype, 'publish').mockImplementation(async function (this: Comment) {
    this.state = 'publishing';
    this.emit('statechange', this.state);
    this.simulateChallengeEvent();
  });
  await renderReply();
  return { create, publish };
};

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('alert', vi.fn());
  // The hooks require Web Locks to claim a failed row in localStorage. Only one tab participates here.
  type Grant = () => Promise<unknown>;
  const request = (_name: string, ...args: [Grant] | [LockOptions, Grant]) => (args.length === 1 ? args[0]() : args[1]());
  vi.stubGlobal('navigator', { locks: { request } });
  await resetAccountsDatabaseAndStore();
  accountId = accountsStore.getState().activeAccountId!;
  communitiesStore.setState({ communities: { [draft.communityAddress]: board } });
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  if (vi.isFakeTimers()) {
    vi.advanceTimersByTime(500);
    vi.useRealTimers();
  }
  act(() => root.unmount());
  useTripcodeStore.setState({ inputs: {} });
  await useChallengesStore.getState().abandonCurrentChallenge();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps a failed reply on creation error and replaces only that attempt when the user retries', async () => {
  const { create, publish } = await mountReply();
  const original = await history();
  expect(original[0].publishAttemptId).toBeTypeOf('string');
  create.mockRejectedValueOnce(new Error('creation rejected'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await retryReply();
  expect(globalThis.alert).toHaveBeenCalledWith(expect.stringContaining('creation rejected'));
  expect(publish).not.toHaveBeenCalled();
  expect(await history()).toEqual(original);
  expect(actions.canRetryFailedPost).toBe(true);

  await retryReply();
  expect(publish).toHaveBeenCalledOnce();
  const options = create.mock.calls.at(-1)?.[0];
  expect(options).toMatchObject(draft);
  expect(options).not.toHaveProperty('publishAttemptId');
  const saved = await history();
  expect(saved).toHaveLength(2);
  const [retry, neighbor] = saved;
  expect(retry).toMatchObject({ ...draft, publishAttemptId: expect.any(String) });
  expect(retry.publishAttemptId).not.toBe(original[0].publishAttemptId);
  expect(neighbor).toEqual(original[1]);
});

it.each(['abandoned', 'rejected'])('can retry the replacement after its challenge is %s', async (outcome) => {
  const { publish } = await mountReply();
  await retryReply();
  const [pending] = await history();
  expect(actions.canRetryFailedPost).toBe(false);
  const queue = useChallengesStore.getState();
  expect(queue.challenges).toHaveLength(1);
  if (outcome === 'abandoned') {
    await act(queue.abandonCurrentChallenge);
  } else {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const publication: Comment = queue.challenges[0].challenge[1];
    await act(async () => {
      publication.state = 'stopped';
      publication.publishingState = 'failed';
      publication.emit('challengeverification', { challengeSuccess: false, reason: 'rejected' });
      publication.emit('publishingstatechange', 'failed');
      publication.emit('statechange', 'stopped');
    });
  }
  expect(useChallengesStore.getState().challenges).toHaveLength(0);
  expect((await history())[0]).toMatchObject({ ...draft, publishAttemptId: pending.publishAttemptId, publishingState: 'failed' });
  expect(actions.canRetryFailedPost).toBe(true);

  await retryReply();
  expect(publish).toHaveBeenCalledTimes(2);
  const saved = await history();
  expect(saved).toHaveLength(2);
  expect(saved[0].publishAttemptId).not.toBe(pending.publishAttemptId);
});

const saveButton = () => Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'try_saving_again');

const failCancellationWrites = (failures: number, gate?: Promise<void>) => {
  const write = database.addAccountComment.bind(database);
  let writes = 0;
  vi.spyOn(database, 'addAccountComment').mockImplementation(async (...args) => {
    if (typeof args[3] === 'object' && args[3].cancelRetry) {
      if (++writes > 2) await gate;
      if (writes <= failures) throw new Error('local storage full');
    }
    return write(...args);
  });
  return () => writes;
};

it('uses the SDK’s automatic save retry before offering any manual action', async () => {
  const { publish } = await mountReply();
  await retryReply();
  const writes = failCancellationWrites(1);
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  expect(writes()).toBe(2);
  expect(saveButton()).toBeUndefined();
  expect(globalThis.alert).not.toHaveBeenCalled();
  expect(actions.canRetryFailedPost).toBe(true);
  expect(publish).toHaveBeenCalledOnce();
});

it('saves a canceled retry from its own notice across remounts and repeat failures without resending', async () => {
  const { publish } = await mountReply();
  await retryReply();
  const [pending, neighbor] = await history();
  const gate = Promise.withResolvers<void>();
  const writes = failCancellationWrites(4, gate.promise);
  const staleCancel = useChallengesStore.getState().challenges[0].onAbandon;
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  expect(writes()).toBe(2);
  expect(await history()).toEqual([pending, neighbor]);
  await act(async () => staleCancel?.());
  expect(writes()).toBe(2);
  expect(actions.canRetryFailedPost).toBe(false);
  await renderReply(1);
  expect(container.textContent).toContain('post_cancel_save_failed');
  expect(container.textContent).not.toContain('retry_publish');
  const button = saveButton()!;
  expect(button.type).toBe('button');
  await act(async () => {
    button.click();
    button.click();
  });
  expect(button.disabled).toBe(true);
  expect(writes()).toBe(3);
  await act(async () => gate.resolve());
  expect(writes()).toBe(4);
  expect(saveButton()?.disabled).toBe(false);
  expect(actions.canRetryFailedPost).toBe(false);
  await act(async () => saveButton()!.click());
  expect(writes()).toBe(5);
  expect(saveButton()).toBeUndefined();
  expect(actions.canRetryFailedPost).toBe(true);
  expect((await history())[0]).toMatchObject({ ...draft, publishAttemptId: pending.publishAttemptId, publishingState: 'failed' });
  expect((await history())[1]).toEqual(neighbor);
  expect(publish).toHaveBeenCalledOnce();
  expect(useChallengesStore.getState().challenges).toHaveLength(0);
  expect(globalThis.alert).not.toHaveBeenCalled();
});

const tap = (button: HTMLButtonElement, detail = 1) =>
  act(async () => {
    button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail }));
  });

it.each([1, 2])('does not publish or delete on a second tap reporting click count %i after a quick save', async (detail) => {
  const { publish } = await mountReply();
  await retryReply();
  const writes = failCancellationWrites(2);
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  await tap(saveButton()!);
  await renderReply(1);
  const saved = await history();
  const [retry, remove] = container.querySelectorAll('button');
  for (const button of [retry, remove]) await tap(button, detail);
  expect(writes()).toBe(3);
  expect(publish).toHaveBeenCalledOnce();
  expect(await history()).toEqual(saved);
  // A separate keyboard activation is still available immediately.
  await act(async () => retry.click());
  expect(publish).toHaveBeenCalledTimes(2);
});

it('saves only the selected attempt when two retries queue challenges and a deletion shifts the second row', async () => {
  const { publish } = await mountReply();
  await retryReply();
  await renderReply(1, 1);
  await retryReply();
  const [first, second] = await history();
  const queue = useChallengesStore.getState();
  expect(queue.challenges).toHaveLength(2);
  const writes = failCancellationWrites(4);
  await act(queue.abandonCurrentChallenge);
  expect(saveButton()).toBeUndefined();
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  expect(writes()).toBe(4);
  expect(saveButton()).toBeDefined();
  await renderReply(2, 0);
  await act(async () => saveButton()!.click());
  expect((await history())[0]).toMatchObject({ publishAttemptId: first.publishAttemptId, publishingState: 'failed' });
  expect((await history())[1]).toEqual(second);
  await act(async () => deleteComment(0, accountsStore.getState().accounts[accountId].name));
  await act(async () => saveButton()!.click());
  expect(await history()).toEqual([expect.objectContaining({ publishAttemptId: second.publishAttemptId, content: 'neighbor', publishingState: 'failed' })]);
  expect(writes()).toBe(6);
  expect(publish).toHaveBeenCalledTimes(2);
});

it('keeps a cancellation with the original owner and invalidates stale actions on replacement', async () => {
  const { publish } = await mountReply({}, { communityAddress: draft.communityAddress, content: 'thread' });
  const owner = accountsStore.getState().accounts[accountId].name;
  await retryReply();
  const writes = failCancellationWrites(2);
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  const stale = useCancellationSaveStore.getState().saves[0].tryAgain;
  await act(async () => {
    await createAccount('other');
    await setActiveAccount('other');
    await stale();
  });
  expect(saveButton()).toBeUndefined();
  expect(writes()).toBe(2);
  await act(async () => setActiveAccount(owner));
  expect(saveButton()).toBeDefined();
  await act(async () => {
    const { accountsComments } = accountsStore.getState();
    const [row, neighbor] = accountsComments[accountId];
    accountsStore.setState({ accountsComments: { ...accountsComments, [accountId]: [{ ...row, publishAttemptId: 'replacement' }, neighbor] } });
    await stale();
  });
  expect(useCancellationSaveStore.getState().saves).toHaveLength(0);
  expect(saveButton()).toBeUndefined();
  expect(writes()).toBe(2);
  expect(publish).toHaveBeenCalledOnce();
});

it('does not offer another save or resend when another tab removed the draft', async () => {
  const { publish } = await mountReply();
  await retryReply();
  const [pending, neighbor] = await history();
  const writes = failCancellationWrites(2);
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  await database.deleteAccountComment(accountId, 0, pending);
  await act(async () => saveButton()!.click());
  expect(saveButton()).toBeUndefined();
  expect(container.textContent).toBe('pending');
  expect(actions.canRetryFailedPost).toBe(false);
  expect(writes()).toBe(3);
  expect(await history()).toEqual([{ ...neighbor, index: 0 }]);
  expect(publish).toHaveBeenCalledOnce();
});

it('preserves uncertain delivery and guards Remove local copy after a slow save', async () => {
  const { publish } = await mountReply();
  publish.mockImplementationOnce(async function (this: Comment) {
    this.state = 'publishing';
    this.emit('statechange', this.state);
    this.emit('challenge', { type: 'CHALLENGE', challenges: {} }, this);
  });
  await retryReply();
  const gate = Promise.withResolvers<void>();
  const writes = failCancellationWrites(2, gate.promise);
  await act(useChallengesStore.getState().abandonCurrentChallenge);
  expect(container.textContent).toContain('post_delivery_unknown');
  expect(saveButton()).toBeDefined();
  vi.useFakeTimers({ toFake: ['setTimeout'] });
  await tap(saveButton()!);
  expect(saveButton()?.disabled).toBe(true);
  vi.advanceTimersByTime(1000);
  await act(async () => gate.resolve());
  expect(writes()).toBe(3);
  expect(saveButton()).toBeUndefined();
  expect(container.textContent).toContain('post_delivery_unknown');
  expect(actions.canRetryFailedPost).toBe(false);
  const [saved, neighbor] = await history();
  expect(saved.publishingState).toBe('unconfirmed');
  const remove = container.querySelector('button')!;
  expect(remove.textContent).toBe('remove_local_copy');
  vi.advanceTimersByTime(499);
  await tap(remove);
  expect(await history()).toEqual([saved, neighbor]);
  vi.advanceTimersByTime(1);
  await tap(remove);
  expect(await history()).toEqual([{ ...neighbor, index: 0 }]);
  expect(publish).toHaveBeenCalledOnce();
});

it('keeps one retry with its owner across a row remount and account switch during creation', async () => {
  const { create, publish } = await mountReply();
  const [original] = await history();
  const gate = Promise.withResolvers<void>();
  create.mockImplementationOnce(async (options) => {
    await gate.promise;
    return new Comment(options);
  });
  try {
    await retryReply();
    expect(create).toHaveBeenCalledOnce();
    await renderReply(1);
    expect(actions.isRetryingFailedPost).toBe(true);
    await retryReply();
    expect(create).toHaveBeenCalledOnce();
    await act(async () => {
      await createAccount('other');
      await setActiveAccount('other');
    });
  } finally {
    await act(async () => gate.resolve());
  }
  const other = accountsStore.getState().activeAccountId!;
  expect(other).not.toBe(accountId);
  expect(await database.getAccountComments(other)).toEqual([]);
  expect(publish).toHaveBeenCalledOnce();
  expect(globalThis.alert).not.toHaveBeenCalled();
  expect((await history())[0].publishAttemptId).not.toBe(original.publishAttemptId);
});

it('leaves the draft intact when the account cannot reproduce the original signer', async () => {
  const { create, publish } = await mountReply({ address: 'different-signer', publicKey: 'different-signer' });
  const original = await history();
  expect(actions.canRetryFailedPost).toBe(false);
  await retryReply();
  expect(create).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(await history()).toEqual(original);
});

const profile = (name: string) => ({
  name: `${name}.bso`,
  displayName: name,
  avatar: { id: name },
  wallets: { eth: { address: name } },
  flair: { text: name },
});

const changeProfile = () =>
  act(() => {
    const { accounts } = accountsStore.getState();
    const owner = accounts[accountId];
    const author = { ...owner.author, ...profile('later'), address: 'later.bso' };
    accountsStore.setState({ accounts: { ...accounts, [accountId]: { ...owner, author } } });
  });

const expectRetriedAuthor = async (sent: Author, expected: Author) => {
  const publicKey = accountsStore.getState().accounts[accountId].author.publicKey;
  expect({ sent, saved: (await history())[0].author }).toEqual({
    sent: expected,
    saved: { ...expected, publicKey, address: expected.name ?? publicKey, shortAddress: expect.any(String) },
  });
};

it.each([
  { label: 'an unnamed reply', publication: draft, original: {}, expected: {} },
  { label: 'a post with no address', publication: { communityAddress: draft.communityAddress, content: 'thread' }, original: { address: undefined }, expected: {} },
  { label: 'a reply with a legacy domain', publication: draft, original: { address: 'original.bso' }, expected: { name: 'original.bso' } },
  { label: 'a named reply', publication: draft, original: { ...profile('original'), address: 'original.bso' }, expected: profile('original') },
])('preserves the original author of $label after a profile change', async ({ publication, original, expected }) => {
  const { create, publish } = await mountReply(original, publication);
  changeProfile();
  await retryReply();
  expect(publish).toHaveBeenCalledOnce();
  await expectRetriedAuthor(create.mock.calls.at(-1)?.[0].author, expected);
});

const mountTripcodeReply = async () => {
  const displayName = await tripcode.createTripcodeDisplayName({
    name: 'Alice',
    secret: { normal: 'example' },
    fields: { ...draft, communityPublicKey: board.publicKey, timestamp: 1000 },
    applyWordfilters: applyCommunityWordfilters,
  });
  useTripcodeStore.setState({ inputs: { [accountId]: '#example' } });
  return { ...(await mountReply({ displayName })), displayName };
};

it('refreshes only the tripcode proof when the account profile changes during signing', async () => {
  const { create, publish, displayName } = await mountTripcodeReply();
  const sign = tripcode.createTripcodePublishOptions;
  vi.spyOn(tripcode, 'createTripcodePublishOptions').mockImplementationOnce(async (options) => {
    const signed = await sign(options);
    changeProfile();
    return signed;
  });
  await retryReply();
  expect(publish).toHaveBeenCalledOnce();
  const author = create.mock.calls.at(-1)?.[0].author;
  expect(author.displayName).toMatch(/^Alice#tc1/);
  expect(author.displayName).not.toBe(displayName);
  await expectRetriedAuthor(author, { displayName: author.displayName });
});

it('keeps a signed retry unclaimed if the board key changes inside hooks, then accepts a fresh proof', async () => {
  // A legacy row makes hooks look up its author after 5chan has signed the retry.
  vi.spyOn(Comment.prototype, 'update').mockResolvedValue(undefined);
  await database.addAccountComment(accountId, { ...draft, cid: 'legacy', author: {}, timestamp: 100 });
  const { create, publish, displayName } = await mountTripcodeReply();
  await renderReply(0, 1);
  const original = await history();
  const account = accountsStore.getState().accounts[accountId];
  vi.spyOn(account.pkc as PKC, 'getComment').mockImplementation(async () => {
    communitiesStore.setState({ communities: { [board.address]: { ...board, publicKey: 'changed-key' } } });
    return new Comment({ cid: 'legacy', author: account.author });
  });
  vi.spyOn(console, 'error').mockImplementation(() => {});
  await retryReply();
  expect(window.alert).toHaveBeenCalledOnce();
  expect(create).not.toHaveBeenCalled();
  expect(publish).not.toHaveBeenCalled();
  expect(await history()).toEqual(original);
  expect(actions.canRetryFailedPost).toBe(true);

  await retryReply();
  expect(publish).toHaveBeenCalledOnce();
  const sent = create.mock.calls.at(-1)?.[0];
  expect(sent).toMatchObject(draft);
  expect(sent.author.displayName).not.toBe(displayName);
  const proof = parseTripcodeProof(sent.author.displayName);
  expect(proof && tripcode.getVerifiedTrip(proof, { ...draft, timestamp: sent.timestamp, communityPublicKey: 'changed-key' })).toBeTruthy();
  expect(sent).not.toHaveProperty('validatePreparedComment');
  const [legacy, replacement, neighbor] = await history();
  expect(replacement.publishAttemptId).not.toBe(original[1].publishAttemptId);
  expect([legacy, neighbor]).toEqual([original[0], original[2]]);
});

it('allows local dismissal after a no-response timeout without retrying, even after expiry', async () => {
  const { publish } = await mountReply();
  const [, neighbor] = await history();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  publish.mockImplementationOnce(async function (this: Comment) {
    this.state = 'stopped';
    this.publishingState = 'failed';
    this.emit('statechange', this.state);
    this.emit('error', Object.assign(new Error('no response'), { code: 'ERR_PUBSUB_DID_NOT_RECEIVE_RESPONSE_AFTER_PUBLISHING_CHALLENGE_REQUEST' }));
  });
  await retryReply();
  expect((await history())[0]).toMatchObject({ ...draft, state: 'stopped', publishingState: 'unconfirmed' });
  expect(globalThis.alert).toHaveBeenCalledWith(expect.stringContaining('post_delivery_unknown'));
  expect(actions.canRetryFailedPost).toBe(false);
  await retryReply();
  expect(actions.canDeleteFailedPost).toBe(true);

  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 86_400_000);
  await act(async () => {
    await resetAccountsStore();
  });
  await renderReply(1);
  expect(actions.canRetryFailedPost).toBe(false);
  await retryReply();
  expect(actions.canDeleteFailedPost).toBe(true);
  await act(actions.onDeleteFailedPost);
  expect(await history()).toEqual([{ ...neighbor, index: 0 }]);
  expect(publish).toHaveBeenCalledOnce();
});

it('cannot dismiss or retry an unconfirmed exchange while still publishing', async () => {
  const { publish } = await mountReply();
  await retryReply();
  const publication: Comment = useChallengesStore.getState().challenges[0].challenge[1];
  act(() => {
    publication.emit('publishingstatechange', 'unconfirmed');
  });
  expect(accountsStore.getState().accountsComments[accountId][0]).toMatchObject({ state: 'publishing', publishingState: 'unconfirmed' });
  const original = await history();
  expect(actions.canDeleteFailedPost).toBe(false);
  expect(actions.canRetryFailedPost).toBe(false);
  await act(actions.onDeleteFailedPost);
  await retryReply();
  expect(await history()).toEqual(original);
  expect(publish).toHaveBeenCalledOnce();
});

it('leaves an ordinary publish alone while the SDK prepares a no-response replay', async () => {
  const signed = { ...draft, signature: 'opaque' };
  const gate = Promise.withResolvers<void>();
  const pkc = accountsStore.getState().accounts[accountId].pkc as PKC;
  const create = vi.spyOn(pkc, 'createComment').mockImplementation(async (options) => {
    if (options === signed) await gate.promise;
    return new Comment(options);
  });
  const publish = vi.spyOn(Comment.prototype, 'publish').mockImplementation(async function (this: Comment) {
    this.state = 'publishing';
    this.emit('statechange', this.state);
  });
  const options = { ...draft, onChallenge: vi.fn(), onChallengeVerification: vi.fn(), onError: vi.fn() };
  let sender!: ReturnType<typeof usePublishComment>;
  const Page = () => {
    sender = usePublishComment(options);
    return <FailedReply index={0} />;
  };
  await act(async () =>
    root.render(
      <MemoryRouter>
        <Page />
      </MemoryRouter>,
    ),
  );
  try {
    await act(async () => {
      await sender.publishComment();
    });
    await act(async () => {
      const first = publish.mock.contexts[0] as Comment;
      Object.assign(first, { raw: { pubsubMessageToPublish: signed } });
      first.state = 'stopped';
      first.emit('statechange', first.state);
      first.publishingState = 'failed';
      first.emit('error', Object.assign(new Error('no response'), { code: 'ERR_PUBSUB_DID_NOT_RECEIVE_RESPONSE_AFTER_PUBLISHING_CHALLENGE_REQUEST' }));
    });
    expect(create).toHaveBeenLastCalledWith(signed);
    expect(accountsStore.getState().accountsComments[accountId][0]).toMatchObject({ state: 'stopped', publishingState: 'unconfirmed' });
    const original = await history();
    await act(actions.onDeleteFailedPost);
    expect(await history()).toEqual(original);
    await act(async () => gate.resolve());
    expect(publish).toHaveBeenCalledTimes(2);
    expect(actions.canDeleteFailedPost).toBe(false);
  } finally {
    gate.resolve();
    await act(async () => {
      await sender.abandonPublish();
    });
  }
});
