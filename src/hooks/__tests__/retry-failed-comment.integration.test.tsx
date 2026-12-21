import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { type Author, createAccount, setActiveAccount, useAccountComment } from '@bitsocial/bitsocial-react-hooks';
import { Comment, type PKC } from '@bitsocial/bitsocial-react-hooks/dist/lib/pkc-js/pkc-js-mock.js';
import database from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-database.js';
import { resetAccountsDatabaseAndStore, resetAccountsStore } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/accounts-store.js';
import FailedPostRetryPublisher from '../../components/failed-post-retry-publisher';
import { accountsStore, communitiesStore } from '../../lib/bitsocial-internals/stores';
import { createTripcodePublishOptions } from '../../lib/tripcode-crypto';
import useChallengesStore from '../../stores/use-challenges-store';
import useTripcodeStore from '../../stores/use-tripcode-store';
import useDeleteFailedPost from '../use-delete-failed-post';

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock('../../lib/tripcode-crypto', () => ({ createTripcodePublishOptions: vi.fn() }));

const draft = { communityAddress: 'music.bso', content: 'reply', parentCid: 'parent', postCid: 'thread' };
let root: Root;
let actions: ReturnType<typeof useDeleteFailedPost>;
let accountId: string;

const FailedReply = () => {
  const reply = useAccountComment({ commentIndex: 0 });
  actions = useDeleteFailedPost(reply);
  return null;
};

const history = () => database.getAccountComments(accountId);
const retryReply = () =>
  act(async () => {
    await actions.onRetryFailedPost();
  });

const renderReply = (key = 0) =>
  act(async () => {
    root.render(
      <MemoryRouter>
        <FailedPostRetryPublisher />
        <FailedReply key={key} />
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
  communitiesStore.setState({ communities: { [draft.communityAddress]: { address: draft.communityAddress, updatedAt: 1, challenges: [] } } });
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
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

it('refreshes only the tripcode proof when the account profile changes during signing', async () => {
  const proof = (signature: string) => `Alice#tc1:n${'A'.repeat(43)}${signature.repeat(86)}`;
  const { create, publish } = await mountReply({ displayName: proof('B') });
  useTripcodeStore.setState({ inputs: { [accountId]: '#example' } });
  const gate = Promise.withResolvers<{ displayName: string; timestamp: number }>();
  vi.mocked(createTripcodePublishOptions).mockReturnValueOnce(gate.promise);
  let pending!: Promise<void>;
  await act(async () => {
    pending = actions.onRetryFailedPost();
  });
  await vi.waitFor(() => expect(createTripcodePublishOptions).toHaveBeenCalledOnce());
  changeProfile();
  await act(async () => {
    gate.resolve({ displayName: proof('C'), timestamp: Math.floor(Date.now() / 1000) });
    await pending;
  });
  expect(publish).toHaveBeenCalledOnce();
  await expectRetriedAuthor(create.mock.calls.at(-1)?.[0].author, { displayName: proof('C') });
});

it('warns about uncertain delivery after a no-response timeout and does not send again', async () => {
  const { publish } = await mountReply();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  publish.mockImplementationOnce(async function (this: Comment) {
    this.state = 'stopped';
    this.publishingState = 'failed';
    this.emit('error', Object.assign(new Error('no response'), { code: 'ERR_PUBSUB_DID_NOT_RECEIVE_RESPONSE_AFTER_PUBLISHING_CHALLENGE_REQUEST' }));
  });
  await retryReply();
  expect((await history())[0]).toMatchObject({ ...draft, publishingState: 'unconfirmed' });
  expect(globalThis.alert).toHaveBeenCalledWith(expect.stringContaining('post_delivery_unknown'));
  expect(actions.canRetryFailedPost).toBe(false);
  await retryReply();
  expect(publish).toHaveBeenCalledOnce();
});
