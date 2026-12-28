import { useSyncExternalStore } from 'react';
import type { Contest, ContestTally, Criteria, PubsubVoter } from '@bitsocial/pubsub-voting';
import { accountsStore, communitiesStore } from '../lib/bitsocial-internals/stores';
import { getDirectoryBoardRequirements } from '../lib/directory-board-requirements';
import { getCachedDirectoryVoteCriteria, subscribeDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import { getVotedBoards } from '../lib/directory-vote-ranking';
import { getOrCreateBrowserPubsubVoter, isTestnetVotingChain } from '../lib/pubsub-voter';
import type { DirectoryList, DirectoryListBoard } from '../lib/utils/directory-list-utils';
import type { VotedBoards } from '../lib/voted-boards';
import useVotedBoardsStore from '../stores/use-voted-boards-store';
import { getPublishedDirectories } from './use-directories';
import { useDirectoryVoteCriteria } from './use-directory-vote-criteria';
import { usePubsubVoter } from './use-pubsub-voter';
import { getLoadedBoardEligibility, isDirectoryBoardOffline, subscribeDirectoryWinner } from './use-resolved-community-address';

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

const JOIN_RETRY_DELAY_MS = 60_000;

class VoteTallyEntry {
  readonly #criteria: Criteria;
  readonly #listeners = new Set<() => void>();
  readonly #voter: PubsubVoter;
  #contest: Contest | undefined;
  #contestPromise: Promise<Contest> | undefined;
  #desiredActive = false;
  #listenersAttached = false;
  #operation = Promise.resolve();
  #retryTimer: ReturnType<typeof setTimeout> | undefined;
  #snapshot: VoteTallySnapshot = IDLE_SNAPSHOT;

  constructor(voter: PubsubVoter, criteria: Criteria) {
    this.#voter = voter;
    this.#criteria = criteria;
  }

  getSnapshot = (): VoteTallySnapshot => this.#snapshot;

  subscribe = (listener: () => void) => {
    const shouldStart = this.#listeners.size === 0 || this.#snapshot.state === 'failed';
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
      clearTimeout(this.#retryTimer);
      this.#queueStop();
    };
  };

  #setSnapshot(snapshot: VoteTallySnapshot) {
    this.#snapshot = snapshot;
    clearTimeout(this.#retryTimer);
    if (snapshot.state === 'failed') this.#retryTimer = setTimeout(() => this.#queueStart(), JOIN_RETRY_DELAY_MS);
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
/** How long an empty or partly checked tally counts as still loading. */
const TALLY_SETTLE_MS = 60_000;

interface WatchedContest {
  entry: VoteTallyEntry;
  isSettled?: boolean;
  settleTimer?: ReturnType<typeof setTimeout>;
  unsubscribe?: () => void;
  /** The last tally that counts, with checked votes only. */
  tally?: ContestTally;
}

/**
 * Join every directory contest that counts and keep the saved order of the voted boards, which decides
 * the board each directory opens, up to date until the returned function is called. Testnet contests
 * never count.
 */
export const watchVotedBoards = (options: Parameters<typeof getOrCreateBrowserPubsubVoter>[0]): (() => void) => {
  const voter = getOrCreateBrowserPubsubVoter(options);
  const requestedBoards = new Set<string>();
  let watched = new Map<string, WatchedContest>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;

  const loadBoard = ({ address, publicKey }: DirectoryListBoard) => {
    const { accounts, activeAccountId } = accountsStore.getState();
    const account = activeAccountId && accounts[activeAccountId];
    if (!publicKey || !account || requestedBoards.has(publicKey)) return;
    requestedBoards.add(publicKey);
    communitiesStore
      .getState()
      .addCommunityToStore(address === publicKey ? { publicKey } : { name: address, publicKey }, account)
      .catch((error: unknown) => console.warn(`Failed to load the submitted board '${address}'`, error));
  };

  const save = () => {
    saveTimer = undefined;
    const { defaults, lists } = getPublishedDirectories();
    const saved = useVotedBoardsStore.getState().votedBoards;
    const findSaved = (directoryCode: string, publicKey: string | undefined) => saved[directoryCode]?.find((board) => board.publicKey === publicKey);

    const listsWithHost = new Set<DirectoryList>();
    // The home page, links and /all take the first board as it is, so one that cannot host stays out.
    const canHost = (list: DirectoryList, board: DirectoryListBoard, submitted = false) => {
      if (isDirectoryBoardOffline(board)) return false;
      // Until the votes of the directory it was saved in have loaded, they cannot be compared with these.
      if (submitted && [...watched].some(([code, { tally }]) => !tally && code !== list.directoryCode && findSaved(code, board.publicKey))) return false;
      const entry = defaults.directories[list.directoryCode];
      const eligibility = getLoadedBoardEligibility(getDirectoryBoardRequirements(entry?.features || list.features, entry?.rules), board);
      if (eligibility === 'ineligible') return false;
      if (eligibility === 'unknown' && submitted && !findSaved(list.directoryCode, board.publicKey)) {
        if (!listsWithHost.has(list)) loadBoard(board);
        return false;
      }
      listsWithHost.add(list);
      return true;
    };

    const voted = getVotedBoards(lists, Object.fromEntries([...watched].map(([directoryCode, { tally }]) => [directoryCode, tally])), canHost);
    const votedBoards: VotedBoards = {};
    for (const list of lists) {
      const { directoryCode } = list;
      if (!watched.has(directoryCode)) continue;
      const boards =
        // A board keeps its saved name while the name does not resolve.
        voted[directoryCode]?.map((board) => (board.address === board.publicKey && findSaved(directoryCode, board.publicKey)) || board) ??
        // A directory whose votes have not loaded yet keeps its saved order.
        saved[directoryCode]?.filter((board) => canHost(list, board));
      if (boards?.length) votedBoards[directoryCode] = boards;
    }
    // Every board list in the app derives from this object, so votes that changed no order must not replace it.
    if (JSON.stringify(votedBoards) !== JSON.stringify(saved)) useVotedBoardsStore.setState({ votedBoards });
  };

  // Joining settles dozens of contests within seconds, and each save can reorder every board list.
  const scheduleSave = () => {
    saveTimer ??= setTimeout(save, VOTED_BOARDS_SAVE_DELAY_MS);
  };

  const readTally = (directoryCode: string, contest: WatchedContest) => {
    const snapshot = contest.entry.getSnapshot();
    if (snapshot.state !== 'ready') return;
    contest.settleTimer ??= setTimeout(() => {
      contest.isSettled = true;
      readTally(directoryCode, contest);
    }, TALLY_SETTLE_MS);
    const { contestId, ranking } = snapshot.tally;

    if (!ranking.length && !contest.tally) {
      // The first tally comes before any peer has answered, so it says nothing yet; without peers it never does.
      const pubsub = options.helia.libp2p.services.pubsub as { getSubscribers: (topic: string) => unknown[] };
      if (!contest.isSettled || !pubsub.getSubscribers(snapshot.contest.topic).length) return;
    }

    // A vote counts here only once its 5chan Pass is checked on chain. Anyone can keep sending votes without
    // a pass, so after a while unchecked boards are judged by their last checked votes instead of awaited.
    const unchecked = ranking.filter((row) => !row.chainVerified);
    if (unchecked.length && !contest.isSettled) return;
    const checked = new Map(contest.tally?.ranking.map((row) => [row.community.publicKey, row]));
    const saved = useVotedBoardsStore.getState().votedBoards[directoryCode];
    if (unchecked.some(({ community }) => !checked.has(community.publicKey) && saved?.some(({ publicKey }) => publicKey === community.publicKey))) return;

    contest.tally = { contestId, ranking: ranking.flatMap((row) => (row.chainVerified ? row : (checked.get(row.community.publicKey) ?? []))) };
    scheduleSave();
  };

  const stopContest = ({ settleTimer, unsubscribe }: WatchedContest) => {
    clearTimeout(settleTimer);
    unsubscribe?.();
  };

  const watchContests = () => {
    const previous = watched;
    watched = new Map();
    for (const [directoryCode, criteria] of getCachedDirectoryVoteCriteria().criteriaByDirectoryCode) {
      if (isTestnetVotingChain(criteria.bucketChainId)) continue;
      const entry = getVoteTallyEntry(voter, criteria);
      const current = previous.get(directoryCode);
      if (current?.entry === entry) {
        watched.set(directoryCode, current);
        previous.delete(directoryCode);
        continue;
      }
      const contest: WatchedContest = { entry };
      contest.unsubscribe = entry.subscribe(() => readTally(directoryCode, contest));
      watched.set(directoryCode, contest);
      // An open directory page may have joined this contest already.
      readTally(directoryCode, contest);
    }
    previous.forEach(stopContest);
    scheduleSave();
  };

  const unsubscribeCriteria = subscribeDirectoryVoteCriteria(watchContests);
  const unsubscribeRecords = subscribeDirectoryWinner(scheduleSave);
  watchContests();
  return () => {
    unsubscribeCriteria();
    unsubscribeRecords();
    clearTimeout(saveTimer);
    watched.forEach(stopContest);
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
