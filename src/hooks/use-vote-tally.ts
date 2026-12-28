import { useSyncExternalStore } from 'react';
import type { Contest, ContestTally, Criteria, PubsubVoter } from '@bitsocial/pubsub-voting';
import { getCachedDirectoryVoteCriteria, subscribeDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import { getVotedBoards } from '../lib/directory-vote-ranking';
import { getOrCreateBrowserPubsubVoter, isTestnetVotingChain } from '../lib/pubsub-voter';
import useVotedBoardsStore from '../stores/use-voted-boards-store';
import { getPublishedDirectoryLists } from './use-directories';
import { useDirectoryVoteCriteria } from './use-directory-vote-criteria';
import { usePubsubVoter } from './use-pubsub-voter';

type VoteTallySnapshot =
  | { state: 'idle' }
  | { state: 'joining' }
  | { state: 'ready'; contest: Contest; tally: ContestTally; error?: Error }
  | { state: 'failed'; contest?: Contest; error: Error };

export type VoteTallyState =
  | { state: 'unavailable'; reason: 'no-contest' | 'no-voter'; criteria?: undefined; contest?: undefined; tally?: undefined; error?: undefined }
  | { state: 'joining'; criteria: Criteria; contest?: undefined; tally?: undefined; error?: undefined }
  | { state: 'ready'; criteria: Criteria; contest: Contest; tally: ContestTally; error?: Error }
  | { state: 'failed'; criteria: Criteria; contest?: Contest; tally?: undefined; error: Error };

const IDLE_SNAPSHOT: VoteTallySnapshot = { state: 'idle' };
const getIdleSnapshot = () => IDLE_SNAPSHOT;
const subscribeIdle = () => () => {};
const asError = (error: unknown): Error => (error instanceof Error ? error : new Error(String(error)));

class VoteTallyEntry {
  readonly #criteria: Criteria;
  readonly #listeners = new Set<() => void>();
  readonly #voter: PubsubVoter;
  #contest: Contest | undefined;
  #contestPromise: Promise<Contest> | undefined;
  #desiredActive = false;
  #listenersAttached = false;
  #operation = Promise.resolve();
  #snapshot: VoteTallySnapshot = IDLE_SNAPSHOT;

  constructor(voter: PubsubVoter, criteria: Criteria) {
    this.#voter = voter;
    this.#criteria = criteria;
  }

  getSnapshot = (): VoteTallySnapshot => this.#snapshot;

  subscribe = (listener: () => void) => {
    const shouldStart = this.#listeners.size === 0;
    this.#listeners.add(listener);
    if (shouldStart) {
      this.#desiredActive = true;
      this.#setSnapshot({ state: 'joining' });
      this.#queueStart();
    }

    return () => {
      this.#listeners.delete(listener);
      if (this.#listeners.size > 0) return;

      this.#desiredActive = false;
      this.#snapshot = IDLE_SNAPSHOT;
      this.#queueStop();
    };
  };

  #setSnapshot(snapshot: VoteTallySnapshot) {
    this.#snapshot = snapshot;
    for (const listener of this.#listeners) listener();
  }

  #attachContestListeners(contest: Contest) {
    if (this.#listenersAttached) return;
    this.#listenersAttached = true;

    contest.on('update', () => {
      if (!this.#desiredActive || !contest.tally) return;
      this.#setSnapshot({ state: 'ready', contest, tally: contest.tally });
    });
    contest.on('error', (error) => {
      if (!this.#desiredActive) return;
      const normalizedError = asError(error);
      if (contest.tally) {
        this.#setSnapshot({ state: 'ready', contest, tally: contest.tally, error: normalizedError });
      } else {
        this.#setSnapshot({ state: 'failed', contest, error: normalizedError });
      }
    });
  }

  #queueStart() {
    this.#operation = this.#operation.then(async () => {
      if (!this.#desiredActive) return;

      try {
        this.#contestPromise ??= this.#voter.createContest({ criteria: this.#criteria });
        const contest = await this.#contestPromise;
        this.#contest = contest;
        this.#attachContestListeners(contest);
        if (!this.#desiredActive) return;

        await contest.update();
        if (!this.#desiredActive) return;
        if (!contest.tally) throw new Error(`Contest '${this.#criteria.contestId}' updated without a tally`);
        this.#setSnapshot({ state: 'ready', contest, tally: contest.tally });
      } catch (error) {
        if (!this.#contest) this.#contestPromise = undefined;
        if (!this.#desiredActive) return;

        const normalizedError = asError(error);
        if (this.#contest?.tally) {
          this.#setSnapshot({ state: 'ready', contest: this.#contest, tally: this.#contest.tally, error: normalizedError });
        } else {
          this.#setSnapshot({ state: 'failed', contest: this.#contest, error: normalizedError });
        }
      }
    });
  }

  #queueStop() {
    this.#operation = this.#operation.then(async () => {
      if (this.#desiredActive || !this.#contest) return;
      try {
        await this.#contest.stop();
      } catch (error) {
        console.error(`Failed to stop vote tally for '${this.#criteria.contestId}'`, error);
      }
    });
  }
}

const entriesByVoter = new WeakMap<PubsubVoter, WeakMap<Criteria, VoteTallyEntry>>();

const getVoteTallyEntry = (voter: PubsubVoter, criteria: Criteria): VoteTallyEntry => {
  let entriesByCriteria = entriesByVoter.get(voter);
  if (!entriesByCriteria) {
    entriesByCriteria = new WeakMap();
    entriesByVoter.set(voter, entriesByCriteria);
  }

  let entry = entriesByCriteria.get(criteria);
  if (!entry) {
    entry = new VoteTallyEntry(voter, criteria);
    entriesByCriteria.set(criteria, entry);
  }
  return entry;
};

const VOTED_BOARDS_SAVE_DELAY_MS = 250;

/**
 * Join every directory contest that counts and keep the saved order of the voted boards, which decides
 * the board each directory opens, up to date until the returned function is called. Testnet contests
 * never count.
 */
export const watchVotedBoards = (options: Parameters<typeof getOrCreateBrowserPubsubVoter>[0]): (() => void) => {
  const voter = getOrCreateBrowserPubsubVoter(options);
  let watched = new Map<VoteTallyEntry, () => void>();
  let directoryCodes: ReadonlySet<string> = new Set();
  const tallies: Record<string, ContestTally> = {};
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const save = () => {
    saveTimer = undefined;
    const saved = useVotedBoardsStore.getState().votedBoards;
    const votedBoards = Object.fromEntries(
      // A directory whose votes have not loaded yet keeps its saved order.
      Object.entries({ ...saved, ...getVotedBoards(getPublishedDirectoryLists(), tallies) }).filter(([code, boards]) => directoryCodes.has(code) && boards.length),
    );
    // Every board list in the app derives from this object, so votes that changed no order must not replace it.
    if (JSON.stringify(votedBoards) !== JSON.stringify(saved)) useVotedBoardsStore.setState({ votedBoards });
  };

  // Joining settles dozens of contests within seconds, and each save can reorder every board list.
  const scheduleSave = () => {
    saveTimer ??= setTimeout(save, VOTED_BOARDS_SAVE_DELAY_MS);
  };

  const readTally = (directoryCode: string, entry: VoteTallyEntry) => {
    const snapshot = entry.getSnapshot();
    // A vote counts here only once its 5chan Pass is checked on chain. Until then the last verified tally stands.
    if (snapshot.state !== 'ready' || snapshot.tally.ranking.some((row) => !row.chainVerified)) return;
    tallies[directoryCode] = snapshot.tally;
    scheduleSave();
  };

  const watchContests = () => {
    const contests = [...getCachedDirectoryVoteCriteria().criteriaByDirectoryCode].filter(([, criteria]) => !isTestnetVotingChain(criteria.bucketChainId));
    directoryCodes = new Set(contests.map(([directoryCode]) => directoryCode));
    const previous = watched;
    watched = new Map(
      contests.map(([directoryCode, criteria]) => {
        const entry = getVoteTallyEntry(voter, criteria);
        const unsubscribe = previous.get(entry) ?? entry.subscribe(() => readTally(directoryCode, entry));
        // An open directory page may have joined this contest already.
        readTally(directoryCode, entry);
        return [entry, unsubscribe];
      }),
    );
    for (const [entry, unsubscribe] of previous) {
      if (!watched.has(entry)) unsubscribe();
    }
    scheduleSave();
  };

  const unsubscribeCriteria = subscribeDirectoryVoteCriteria(watchContests);
  watchContests();
  return () => {
    unsubscribeCriteria();
    clearTimeout(saveTimer);
    for (const unsubscribe of watched.values()) unsubscribe();
  };
};

export const useVoteTally = (directoryCode: string | undefined): VoteTallyState => {
  const voterState = usePubsubVoter();
  const criteria = useDirectoryVoteCriteria(directoryCode);
  const entry = voterState.state === 'ready' && criteria ? getVoteTallyEntry(voterState.voter, criteria) : undefined;
  const snapshot = useSyncExternalStore(entry?.subscribe ?? subscribeIdle, entry?.getSnapshot ?? getIdleSnapshot, getIdleSnapshot);

  if (!criteria) return { state: 'unavailable', reason: 'no-contest' };
  if (voterState.state === 'unavailable') return { state: 'unavailable', reason: 'no-voter' };
  if (voterState.state === 'failed') return { state: 'failed', criteria, error: voterState.error };
  if (!entry || snapshot.state === 'idle' || snapshot.state === 'joining') return { state: 'joining', criteria };
  if (snapshot.state === 'failed') return { state: 'failed', criteria, contest: snapshot.contest, error: snapshot.error };
  return { state: 'ready', criteria, contest: snapshot.contest, tally: snapshot.tally, error: snapshot.error };
};
