import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Contest, ContestTally, Criteria, PubsubVoter } from '@bitsocial/pubsub-voting';
import { getVendoredDirectoryVoteCriteria } from '../../lib/directory-vote-criteria';
import useVotedBoardsStore from '../../stores/use-voted-boards-store';
import { holdVoteContest, useVoteTally, watchVotedBoards } from '../use-vote-tally';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  criteria: undefined as Criteria | undefined,
  criteriaByDirectoryCode: new Map<string, Criteria>(),
  notifyCriteria: undefined as (() => void) | undefined,
  notifyRecords: undefined as (() => void) | undefined,
  offline: new Set<string>(),
  eligibility: {} as Record<string, 'eligible' | 'ineligible' | 'unknown'>,
  loadBoard: vi.fn(async () => undefined),
  voter: undefined as PubsubVoter | undefined,
  voterState: { state: 'unavailable' } as ReturnType<typeof import('../use-pubsub-voter').usePubsubVoter>,
}));

vi.mock('../use-directory-vote-criteria', () => ({
  useDirectoryVoteCriteria: () => testState.criteria,
}));

vi.mock('../../lib/directory-vote-criteria', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/directory-vote-criteria')>()),
  getCachedDirectoryVoteCriteria: () => ({ criteriaByDirectoryCode: testState.criteriaByDirectoryCode }),
  subscribeDirectoryVoteCriteria: (listener: () => void) => {
    testState.notifyCriteria = listener;
    return () => {
      testState.notifyCriteria = undefined;
    };
  },
}));

vi.mock('../../lib/pubsub-voter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../lib/pubsub-voter')>()),
  getOrCreateBrowserPubsubVoter: () => testState.voter,
}));

vi.mock('../use-directories', () => ({
  getPublishedDirectories: () => ({
    defaults: { directories: {} },
    lists: ['biz', 'g'].map((directoryCode) => ({
      directoryCode,
      title: directoryCode,
      boards: [{ address: `${directoryCode}.bso`, publicKey: `KeyListed-${directoryCode}` }],
    })),
  }),
}));

vi.mock('../use-resolved-community-address', () => ({
  getLoadedBoardEligibility: (_requirements: unknown, { publicKey }: { publicKey: string }) => testState.eligibility[publicKey] ?? 'eligible',
  isDirectoryBoardOffline: ({ publicKey }: { publicKey: string }) => testState.offline.has(publicKey),
  subscribeDirectoryWinner: (listener: () => void) => {
    testState.notifyRecords = listener;
    return () => {
      testState.notifyRecords = undefined;
    };
  },
}));

vi.mock('../../lib/bitsocial-internals/stores', () => ({
  accountsStore: { getState: () => ({ accounts: { me: { id: 'me' } }, activeAccountId: 'me' }) },
  communitiesStore: { getState: () => ({ addCommunityToStore: testState.loadBoard }) },
}));

vi.mock('../use-pubsub-voter', () => ({
  usePubsubVoter: () => testState.voterState,
}));

interface ContestHarness {
  contest: Contest;
  emitError: (error: unknown) => void;
  emitUpdate: () => void;
  setTally: (tally: ContestTally) => void;
  stop: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  on: ReturnType<typeof vi.fn>;
}

const createContestHarness = (criteria: Criteria, initialTally?: ContestTally, updateError?: Error): ContestHarness => {
  let tally = initialTally;
  const updateListeners: Array<() => void> = [];
  const errorListeners: Array<(error: unknown) => void> = [];
  const stop = vi.fn(async () => undefined);
  const update = vi.fn(async () => {
    if (updateError) throw updateError;
    for (const listener of updateListeners) listener();
  });
  const on = vi.fn((event: 'update' | 'error', callback: (() => void) | ((error: unknown) => void)) => {
    if (event === 'update') updateListeners.push(callback as () => void);
    else errorListeners.push(callback as (error: unknown) => void);
  });
  const contest = {
    criteria,
    topic: `bitsocial-votes/${criteria.contestId}`,
    get tally() {
      return tally;
    },
    update,
    stop,
    on,
  } as unknown as Contest;

  return {
    contest,
    emitError: (error) => {
      for (const listener of errorListeners) listener(error);
    },
    emitUpdate: () => {
      for (const listener of updateListeners) listener();
    },
    setTally: (nextTally) => {
      tally = nextTally;
    },
    stop,
    update,
    on,
  };
};

const createVoter = (contest: Contest) =>
  ({
    createContest: vi.fn(async () => contest),
  }) as unknown as PubsubVoter;

const TestComponent = ({ directoryCode = 'b' }: { directoryCode?: string }) => {
  const result = useVoteTally(directoryCode);
  const first = result.state === 'ready' ? result.tally.ranking[0] : undefined;
  return createElement('output', {
    'data-chain-verified': first?.chainVerified,
    'data-error': result.error?.message,
    'data-name-resolved': first?.nameResolved,
    'data-reason': result.state === 'unavailable' ? result.reason : undefined,
    'data-state': result.state,
    'data-weight': first?.weight.toString(),
  });
};

const flush = async () => {
  await act(async () => {
    for (let index = 0; index < 6; index += 1) await Promise.resolve();
  });
};

let container: HTMLDivElement;
let root: Root;

const renderHook = async () => {
  await act(async () => {
    root.render(createElement(TestComponent));
  });
  await flush();
};

describe('useVoteTally', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.criteria = getVendoredDirectoryVoteCriteria().criteriaByDirectoryCode.get('b');
    testState.voterState = { state: 'unavailable' };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await flush();
    container.remove();
  });

  it('joins one contest and exposes its provisional verification flags', async () => {
    const tally: ContestTally = {
      contestId: testState.criteria!.contestId,
      ranking: [{ community: { name: 'board.bso', publicKey: '12D3KooWboard' }, weight: BigInt(3), chainVerified: false, nameResolved: false }],
    };
    const harness = createContestHarness(testState.criteria!, tally);
    const voter = createVoter(harness.contest);
    testState.voterState = { state: 'ready', voter };

    await renderHook();

    expect(voter.createContest).toHaveBeenCalledOnce();
    expect(voter.createContest).toHaveBeenCalledWith({ criteria: testState.criteria });
    expect(harness.update).toHaveBeenCalledOnce();
    expect(container.querySelector('output')).toMatchObject({
      dataset: expect.objectContaining({ state: 'ready', weight: '3', chainVerified: 'false', nameResolved: 'false' }),
    });

    harness.setTally({
      contestId: testState.criteria!.contestId,
      ranking: [{ community: { name: 'board.bso', publicKey: '12D3KooWboard' }, weight: BigInt(4), chainVerified: true, nameResolved: true }],
    });
    await act(async () => harness.emitUpdate());

    expect(container.querySelector('output')).toMatchObject({
      dataset: expect.objectContaining({ state: 'ready', weight: '4', chainVerified: 'true', nameResolved: 'true' }),
    });
  });

  it('reports directories without a published contest as unavailable', async () => {
    testState.criteria = undefined;
    const createContest = vi.fn();
    testState.voterState = { state: 'ready', voter: { createContest } as unknown as PubsubVoter };

    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'unavailable', reason: 'no-contest' });
    expect(createContest).not.toHaveBeenCalled();
  });

  it('reports gateway mode without a browser voter as unavailable', async () => {
    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'unavailable', reason: 'no-voter' });
  });

  it('keeps the last tally while surfacing a contest error', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally);
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };
    await renderHook();

    await act(async () => harness.emitError(new Error('RPC unavailable')));

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', error: 'RPC unavailable' });
  });

  it('surfaces an initial contest update failure', async () => {
    const harness = createContestHarness(testState.criteria!, undefined, new Error('join failed'));
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };

    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'failed', error: 'join failed' });
  });

  it('retries a failed join by itself, and at once when another reader opens', async () => {
    vi.useFakeTimers();
    try {
      const harness = createContestHarness(testState.criteria!, { contestId: testState.criteria!.contestId, ranking: [] });
      const createContest = vi.fn().mockRejectedValueOnce(new Error('offline')).mockRejectedValueOnce(new Error('offline')).mockResolvedValue(harness.contest);
      testState.voterState = { state: 'ready', voter: { createContest } as unknown as PubsubVoter };
      await renderHook();
      expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'failed', error: 'offline' });

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(createContest).toHaveBeenCalledTimes(2);

      await act(async () => {
        root.render(createElement(React.Fragment, null, createElement(TestComponent), createElement(TestComponent)));
      });
      await flush();
      expect(createContest).toHaveBeenCalledTimes(3);
      expect([...container.querySelectorAll('output')].map(({ dataset }) => dataset.state)).toEqual(['ready', 'ready']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a restored tally when the initial refresh reports a transient error', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally, new Error('refresh failed'));
    testState.voterState = { state: 'ready', voter: createVoter(harness.contest) };

    await renderHook();

    expect(container.querySelector('output')?.dataset).toMatchObject({ state: 'ready', error: 'refresh failed' });
  });

  it('reuses one contest adapter without accumulating library callbacks across remounts', async () => {
    const tally: ContestTally = { contestId: testState.criteria!.contestId, ranking: [] };
    const harness = createContestHarness(testState.criteria!, tally);
    const voter = createVoter(harness.contest);
    testState.voterState = { state: 'ready', voter };
    await renderHook();

    await act(async () => root.unmount());
    await flush();
    root = createRoot(container);
    await renderHook();

    expect(voter.createContest).toHaveBeenCalledOnce();
    expect(harness.on).toHaveBeenCalledTimes(2);
    expect(harness.update).toHaveBeenCalledTimes(2);
    expect(harness.stop).toHaveBeenCalledOnce();
  });
});

describe('watchVotedBoards', () => {
  const contest = (contestId: string, bucketChainId = 1) => ({ contestId, bucketChainId }) as Criteria;
  const tally = (criteria: Criteria, publicKey: string, chainVerified = true): ContestTally => ({
    contestId: criteria.contestId,
    ranking: [{ community: { publicKey }, weight: BigInt(1), chainVerified }],
  });
  const watch = async (...harnesses: ContestHarness[]) => {
    const byContest = new Map(harnesses.map(({ contest }) => [contest.criteria, contest]));
    testState.voter = { createContest: vi.fn(async ({ criteria }: { criteria: Criteria }) => byContest.get(criteria)) } as unknown as PubsubVoter;
    const stop = watchVotedBoards({ helia: { libp2p: { services: { pubsub: { getSubscribers: () => peers } } } } as never });
    await vi.advanceTimersByTimeAsync(300);
    return stop;
  };
  let peers: string[];
  const vote = (publicKey: string, weight = 1, chainVerified = true) => ({ community: { publicKey }, weight: BigInt(weight), chainVerified });
  const savedOrder = () => useVotedBoardsStore.getState().votedBoards.biz?.map(({ address }) => address);
  const saveOrder = (...boards: Array<{ address: string; publicKey: string }>) => useVotedBoardsStore.setState({ votedBoards: { biz: boards } });
  const joinBiz = async (ranking: ContestTally['ranking']) => {
    const biz = contest('biz-1');
    testState.criteriaByDirectoryCode = new Map([['biz', biz]]);
    const harness = createContestHarness(biz, { contestId: 'biz-1', ranking });
    const stop = await watch(harness);
    return {
      stop,
      leave: harness.stop,
      emit: async (next: ContestTally['ranking']) => {
        harness.setTally({ contestId: 'biz-1', ranking: next });
        harness.emitUpdate();
        await vi.advanceTimersByTimeAsync(300);
      },
    };
  };
  const savedWinners = () => Object.fromEntries(Object.entries(useVotedBoardsStore.getState().votedBoards).map(([code, [winner]]) => [code, winner.publicKey]));

  beforeEach(() => {
    vi.useFakeTimers();
    useVotedBoardsStore.setState({ votedBoards: {} });
    testState.criteriaByDirectoryCode = new Map();
    testState.offline.clear();
    testState.eligibility = {};
    testState.loadBoard.mockReset().mockResolvedValue(undefined);
    peers = ['peer'];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves the voted order of every directory and follows later votes', async () => {
    const [biz, g] = [contest('biz-1'), contest('g-1')];
    testState.criteriaByDirectoryCode = new Map([
      ['biz', biz],
      ['g', g],
    ]);
    const bizHarness = createContestHarness(biz, tally(biz, 'KeyBiz'));
    const gHarness = createContestHarness(g, tally(g, 'KeyG'));

    const stop = await watch(bizHarness, gHarness);
    expect(savedWinners()).toEqual({ biz: 'KeyBiz', g: 'KeyG' });

    bizHarness.setTally(tally(biz, 'KeyOther'));
    bizHarness.emitUpdate();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedWinners()).toEqual({ biz: 'KeyOther', g: 'KeyG' });

    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(bizHarness.stop).toHaveBeenCalledOnce();
    expect(gHarness.stop).toHaveBeenCalledOnce();
  });

  it('joins the contests one by one, once the first has found a peer or waited long enough for one', async () => {
    const harnesses = ['a-1', 'b-1', 'c-1'].map((contestId) => createContestHarness(contest(contestId), { contestId, ranking: [] }));
    testState.criteriaByDirectoryCode = new Map(harnesses.map(({ contest: { criteria } }) => [criteria.contestId, criteria]));
    const joined = () => harnesses.filter(({ update }) => update.mock.calls.length).length;

    peers = [];
    let stop = await watch(...harnesses);
    expect(joined()).toBe(1);
    peers = ['peer'];
    await vi.advanceTimersByTimeAsync(100);
    expect(joined()).toBe(2);
    await vi.advanceTimersByTimeAsync(100);
    expect(joined()).toBe(3);
    stop();
    await vi.advanceTimersByTimeAsync(0);

    harnesses.forEach(({ update }) => update.mockClear());
    peers = [];
    stop = await watch(...harnesses);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(joined()).toBe(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(joined()).toBeGreaterThan(1);

    // Stopping also cancels the joins that are still waiting.
    harnesses.forEach(({ update }) => update.mockClear());
    stop();
    await vi.advanceTimersByTimeAsync(1_000);
    expect(joined()).toBe(0);
  });

  it('keeps the last verified order while a vote is not checked on chain', async () => {
    const biz = contest('biz-1');
    testState.criteriaByDirectoryCode = new Map([['biz', biz]]);
    useVotedBoardsStore.setState({ votedBoards: { biz: [{ address: 'KeyVerified', publicKey: 'KeyVerified' }] } });
    const harness = createContestHarness(biz, tally(biz, 'KeyUnverified', false));

    const stop = await watch(harness);
    expect(savedWinners()).toEqual({ biz: 'KeyVerified' });

    harness.setTally(tally(biz, 'KeyUnverified'));
    harness.emitUpdate();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedWinners()).toEqual({ biz: 'KeyUnverified' });
    stop();
  });

  it('keeps the same saved object when votes change no order, and returns to the published order without votes', async () => {
    const biz = contest('biz-1');
    testState.criteriaByDirectoryCode = new Map([['biz', biz]]);
    const harness = createContestHarness(biz, tally(biz, 'KeyBiz'));
    const stop = await watch(harness);
    const { votedBoards } = useVotedBoardsStore.getState();

    harness.setTally({ ...tally(biz, 'KeyBiz'), ranking: [{ community: { publicKey: 'KeyBiz' }, weight: BigInt(7), chainVerified: true }] });
    harness.emitUpdate();
    await vi.advanceTimersByTimeAsync(300);
    expect(useVotedBoardsStore.getState().votedBoards).toBe(votedBoards);

    harness.setTally({ contestId: 'biz-1', ranking: [] });
    harness.emitUpdate();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedWinners()).toEqual({});
    stop();
  });

  it('never joins a testnet contest, and forgets the order of a directory whose contest no longer counts', async () => {
    const testnet = contest('biz-test-1', 84532);
    testState.criteriaByDirectoryCode = new Map([['biz', testnet]]);
    useVotedBoardsStore.setState({ votedBoards: { biz: [{ address: 'KeyOld', publicKey: 'KeyOld' }] } });

    const stop = await watch(createContestHarness(testnet, tally(testnet, 'KeyTestnet')));

    expect(testState.voter!.createContest).not.toHaveBeenCalled();
    expect(savedWinners()).toEqual({});
    stop();
  });

  it('moves to the contests of a new manifest without leaving the unchanged ones', async () => {
    const [biz, oldG, newG] = [contest('biz-1'), contest('g-1'), contest('g-2')];
    testState.criteriaByDirectoryCode = new Map([
      ['biz', biz],
      ['g', oldG],
    ]);
    const harnesses = [biz, oldG, newG].map((criteria) => createContestHarness(criteria, tally(criteria, criteria.contestId)));
    const stop = await watch(...harnesses);

    testState.criteriaByDirectoryCode = new Map([
      ['biz', biz],
      ['g', newG],
    ]);
    testState.notifyCriteria!();
    await vi.advanceTimersByTimeAsync(300);

    expect(savedWinners()).toEqual({ biz: 'biz-1', g: 'g-2' });
    expect(harnesses[0].stop).not.toHaveBeenCalled();
    expect(harnesses[1].stop).toHaveBeenCalledOnce();
    stop();
  });

  // The first tally is computed before any peer has answered, so it is empty for a visitor without a local copy of the votes.
  it('keeps the saved order while an empty tally may still be loading', async () => {
    saveOrder({ address: 'KeySaved', publicKey: 'KeySaved' });
    const { stop, emit } = await joinBiz([]);
    expect(savedOrder()).toEqual(['KeySaved']);

    await emit([vote('KeyNew')]);
    expect(savedOrder()).toEqual(['KeyNew']);
    stop();
  });

  it('believes an empty tally once peers had a minute to answer, but not without peers', async () => {
    saveOrder({ address: 'KeySaved', publicKey: 'KeySaved' });
    peers = [];
    const offline = await joinBiz([]);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(savedOrder()).toEqual(['KeySaved']);
    offline.stop();

    peers = ['peer'];
    const online = await joinBiz([]);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(savedOrder()).toBeUndefined();
    online.stop();
  });

  it('gives peers that arrive late a whole minute to answer before it believes an empty tally', async () => {
    saveOrder({ address: 'KeySaved', publicKey: 'KeySaved' });
    peers = [];
    const { stop } = await joinBiz([]);
    await vi.advanceTimersByTimeAsync(58_000);
    peers = ['peer'];
    await vi.advanceTimersByTimeAsync(50_000);
    expect(savedOrder()).toEqual(['KeySaved']);

    await vi.advanceTimersByTimeAsync(20_000);
    expect(savedOrder()).toBeUndefined();
    stop();
  });

  it('starts the minute again when the peers leave or the device sleeps in between', async () => {
    saveOrder({ address: 'KeySaved', publicKey: 'KeySaved' });
    const { stop } = await joinBiz([]);
    await vi.advanceTimersByTimeAsync(5_000);
    peers = [];
    await vi.advanceTimersByTimeAsync(48_000);
    peers = ['another peer'];
    await vi.advanceTimersByTimeAsync(20_000);
    expect(savedOrder()).toEqual(['KeySaved']);

    vi.setSystemTime(Date.now() + 3_600_000);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(savedOrder()).toEqual(['KeySaved']);

    await vi.advanceTimersByTimeAsync(30_000);
    expect(savedOrder()).toBeUndefined();
    stop();
  });

  // A votes node has room for a few hundred tabs.
  it('leaves a contest once peers had a minute to answer, and keeps its order', async () => {
    const { stop, leave } = await joinBiz([vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(50_000);
    expect(leave).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(11_000);
    expect(leave).toHaveBeenCalledOnce();
    testState.notifyRecords!();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedOrder()).toEqual(['KeyWinner']);
    stop();
    await vi.advanceTimersByTimeAsync(0);
    expect(leave).toHaveBeenCalledOnce();
  });

  it('stays in a contest without peers until they had a minute to answer', async () => {
    peers = [];
    const { stop, leave } = await joinBiz([vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(leave).not.toHaveBeenCalled();

    peers = ['peer'];
    await vi.advanceTimersByTimeAsync(71_000);
    expect(leave).toHaveBeenCalledOnce();
    stop();
  });

  it('stays for votes that are still being checked on chain, but not for longer than three minutes', async () => {
    const { stop, leave, emit } = await joinBiz([vote('KeyWinner'), vote('KeySlow', 9, false)]);
    await vi.advanceTimersByTimeAsync(71_000);
    expect(leave).not.toHaveBeenCalled();
    await emit([vote('KeySlow', 9), vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(leave).toHaveBeenCalledOnce();
    expect(savedOrder()).toEqual(['KeySlow', 'KeyWinner']);
    stop();

    const spammed = await joinBiz([vote('KeyWinner'), vote('KeySpam', 9, false)]);
    await vi.advanceTimersByTimeAsync(170_000);
    expect(spammed.leave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(spammed.leave).toHaveBeenCalledOnce();
    spammed.stop();
  });

  it('stays until the name of a submitted board resolves, but not for longer than three minutes', async () => {
    const named = (nameResolved: boolean) => ({ ...vote('KeyNamed'), community: { publicKey: 'KeyNamed', name: 'named.bso' }, nameResolved });
    saveOrder({ address: 'KeyNamed', publicKey: 'KeyNamed' });
    const { stop, leave, emit } = await joinBiz([named(false)]);
    await vi.advanceTimersByTimeAsync(71_000);
    expect(leave).not.toHaveBeenCalled();
    await emit([named(true)]);
    await vi.advanceTimersByTimeAsync(11_000);
    expect(leave).toHaveBeenCalledOnce();
    expect(savedOrder()).toEqual(['named.bso']);
    stop();

    const unresolved = await joinBiz([named(false)]);
    await vi.advanceTimersByTimeAsync(170_000);
    expect(unresolved.leave).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(unresolved.leave).toHaveBeenCalledOnce();
    unresolved.stop();
  });

  it('follows the votes again while a directory page has the contest open', async () => {
    const { stop, leave, emit } = await joinBiz([vote('KeyWinner')]);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(leave).toHaveBeenCalledOnce();
    await emit([vote('KeyMissed')]);
    expect(savedOrder()).toEqual(['KeyWinner']);

    const closePage = holdVoteContest(testState.voter!, testState.criteriaByDirectoryCode.get('biz')!);
    await vi.advanceTimersByTimeAsync(300);
    expect(savedOrder()).toEqual(['KeyMissed']);
    await emit([vote('KeyNew')]);
    expect(savedOrder()).toEqual(['KeyNew']);

    closePage();
    await vi.advanceTimersByTimeAsync(0);
    expect(leave).toHaveBeenCalledTimes(2);
    stop();
  });

  it('keeps the saved order without peers when only unchecked votes are there', async () => {
    saveOrder({ address: 'KeySaved', publicKey: 'KeySaved' });
    peers = [];
    const { stop } = await joinBiz([vote('KeySpam', 9, false)]);
    await vi.advanceTimersByTimeAsync(61_000);

    expect(savedOrder()).toEqual(['KeySaved']);
    stop();
  });

  // Anyone can send a vote without a pass; it stays in the tally until the chain check evicts it, and can be sent again.
  it('does not let unchecked votes hold the order back for longer than a minute', async () => {
    const { stop, emit } = await joinBiz([vote('KeySpam', 9, false), vote('KeyReal')]);
    expect(savedOrder()).toBeUndefined();

    await vi.advanceTimersByTimeAsync(61_000);
    expect(savedOrder()).toEqual(['KeyReal']);

    await emit([vote('KeyReal', 9, false), vote('KeyOther', 1)]);
    expect(savedOrder()).toEqual(['KeyReal', 'KeyOther']);
    stop();
  });

  it('keeps the saved winner while its own votes are unchecked', async () => {
    saveOrder({ address: 'KeyWinner', publicKey: 'KeyWinner' });
    const { stop } = await joinBiz([vote('KeyWinner', 9, false), vote('KeyOther')]);
    await vi.advanceTimersByTimeAsync(61_000);

    expect(savedOrder()).toEqual(['KeyWinner']);
    stop();
  });

  it('follows the checked votes when unchecked ones are for a saved board that does not open the directory', async () => {
    saveOrder({ address: 'KeyWinner', publicKey: 'KeyWinner' }, { address: 'KeySecond', publicKey: 'KeySecond' });
    const { stop, emit } = await joinBiz([vote('KeySecond', 9, false), vote('KeyNew', 3), vote('KeyWinner', 2)]);
    expect(savedOrder()).toEqual(['KeyWinner', 'KeySecond']);

    await vi.advanceTimersByTimeAsync(61_000);
    expect(savedOrder()).toEqual(['KeyNew', 'KeyWinner']);

    await emit([vote('KeySecond', 9), vote('KeyNew', 3), vote('KeyWinner', 2)]);
    expect(savedOrder()?.[0]).toBe('KeySecond');
    stop();
  });

  it('opens a submitted board only once its record shows it meets the requirements', async () => {
    testState.eligibility = { KeySubmitted: 'unknown', KeyBehind: 'unknown' };
    const { stop } = await joinBiz([vote('KeySubmitted', 3), vote('KeyListed-biz', 2), vote('KeyBehind', 1)]);
    expect(savedOrder()).toEqual(['biz.bso']);
    // Only a board that would host is worth loading.
    expect(testState.loadBoard.mock.calls).toEqual([[{ publicKey: 'KeySubmitted' }, { id: 'me' }]]);

    testState.eligibility.KeySubmitted = 'eligible';
    testState.notifyRecords!();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedOrder()).toEqual(['KeySubmitted', 'biz.bso']);

    testState.eligibility.KeySubmitted = 'ineligible';
    testState.notifyRecords!();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedOrder()).toEqual(['biz.bso']);
    expect(testState.loadBoard).toHaveBeenCalledOnce();
    stop();
  });

  it('loads the next submitted board when the one above it goes to another directory', async () => {
    const [biz, g] = [contest('biz-1'), contest('g-1')];
    testState.criteriaByDirectoryCode = new Map([
      ['biz', biz],
      ['g', g],
    ]);
    testState.eligibility = { KeyNext: 'unknown' };
    const stop = await watch(
      createContestHarness(biz, { contestId: 'biz-1', ranking: [vote('KeyBoth', 9), vote('KeyNext', 8)] }),
      createContestHarness(g, { contestId: 'g-1', ranking: [vote('KeyBoth', 10)] }),
    );

    expect(savedWinners()).toEqual({ g: 'KeyBoth' });
    expect(testState.loadBoard.mock.calls).toEqual([[{ publicKey: 'KeyNext' }, { id: 'me' }]]);
    stop();
  });

  it('tries a submitted board that failed to load again after a minute', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    testState.eligibility = { KeySubmitted: 'unknown' };
    // The store marks a board that it could not load as failed, which reads as offline.
    testState.loadBoard.mockImplementationOnce(async () => {
      testState.offline.add('KeySubmitted');
      throw new Error('no client');
    });
    const { stop } = await joinBiz([vote('KeySubmitted', 3), vote('KeyListed-biz', 2)]);
    testState.notifyRecords!();
    await vi.advanceTimersByTimeAsync(300);
    expect(testState.loadBoard).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(61_000);
    expect(testState.loadBoard).toHaveBeenCalledTimes(2);
    expect(savedOrder()).toEqual(['biz.bso']);

    testState.offline.clear();
    testState.eligibility.KeySubmitted = 'eligible';
    testState.notifyRecords!();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedOrder()).toEqual(['KeySubmitted', 'biz.bso']);
    stop();
    warn.mockRestore();
  });

  it('keeps a saved board until its record loads, and leaves out boards that are offline', async () => {
    saveOrder({ address: 'KeySaved', publicKey: 'KeySaved' });
    testState.eligibility = { KeySaved: 'unknown' };
    const { stop } = await joinBiz([vote('KeySaved', 3), vote('KeyListed-biz', 2)]);
    expect(savedOrder()).toEqual(['KeySaved', 'biz.bso']);

    testState.offline.add('KeySaved');
    testState.notifyRecords!();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedOrder()).toEqual(['biz.bso']);
    stop();
  });

  it('keeps the saved name of a board whose name does not resolve now', async () => {
    saveOrder({ address: 'saved.bso', publicKey: 'KeySaved' });
    const { stop } = await joinBiz([{ community: { publicKey: 'KeySaved', name: 'X.bso' }, weight: BigInt(2), chainVerified: true, nameResolved: false }]);

    expect(savedOrder()).toEqual(['saved.bso']);
    stop();
  });

  it('keeps a submitted board in its saved directory until the votes of that directory have loaded', async () => {
    const [biz, g] = [contest('biz-1'), contest('g-1')];
    testState.criteriaByDirectoryCode = new Map([
      ['biz', biz],
      ['g', g],
    ]);
    useVotedBoardsStore.setState({ votedBoards: { g: [{ address: 'KeyNew', publicKey: 'KeyNew' }] } });
    const gHarness = createContestHarness(g, { contestId: 'g-1', ranking: [] });
    const stop = await watch(createContestHarness(biz, { contestId: 'biz-1', ranking: [vote('KeyNew', 3)] }), gHarness);
    expect(savedWinners()).toEqual({ g: 'KeyNew' });

    gHarness.setTally({ contestId: 'g-1', ranking: [vote('KeyNew', 2)] });
    gHarness.emitUpdate();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedWinners()).toEqual({ biz: 'KeyNew' });
    stop();
  });

  it('gives a submitted board to the next directory when the contest where it had more votes stops counting', async () => {
    const [biz, g] = [contest('biz-1'), contest('g-1')];
    testState.criteriaByDirectoryCode = new Map([
      ['biz', biz],
      ['g', g],
    ]);
    const harnesses = [
      createContestHarness(biz, { contestId: 'biz-1', ranking: [vote('KeyNew', 9)] }),
      createContestHarness(g, { contestId: 'g-1', ranking: [vote('KeyNew', 5)] }),
    ];
    const stop = await watch(...harnesses);
    expect(savedWinners()).toEqual({ biz: 'KeyNew' });

    testState.criteriaByDirectoryCode = new Map([['g', g]]);
    testState.notifyCriteria!();
    await vi.advanceTimersByTimeAsync(300);
    expect(savedWinners()).toEqual({ g: 'KeyNew' });
    stop();
  });
});
