import { useSyncExternalStore } from 'react';
import type { Contest, ContestTally, Criteria, PubsubVoter } from '@bitsocial/pubsub-voting';
import { accountsStore, communitiesStore } from '../lib/bitsocial-internals/stores';
import { getDirectoryBoardRequirements } from '../lib/directory-board-requirements';
import { getCachedDirectoryVoteCriteria, subscribeDirectoryVoteCriteria } from '../lib/directory-vote-criteria';
import { getPendingDirectoryVotePublishes, hasPublishedDirectoryVote } from '../lib/directory-vote-publishing';
import { getVotedBoards } from '../lib/directory-vote-ranking';
import { getOrCreateBrowserPubsubVoter, isTestnetVotingChain } from '../lib/pubsub-voter';
import type { DirectoryList, DirectoryListBoard } from '../lib/utils/directory-list-utils';
import { hangUpVotePeers } from '../lib/vote-peers';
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
  readonly #observers = new Set<() => void>();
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

  /** Hear every tally, like a subscriber, without keeping the contest joined. */
  observe = (listener: () => void) => {
    this.#observers.add(listener);
    return () => {
      this.#observers.delete(listener);
    };
  };

  #setSnapshot(snapshot: VoteTallySnapshot) {
    this.#snapshot = snapshot;
    clearTimeout(this.#retryTimer);
    if (snapshot.state === 'failed') this.#retryTimer = setTimeout(() => this.#queueStart(), JOIN_RETRY_DELAY_MS);
    for (const listener of [...this.#listeners, ...this.#observers]) listener();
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
      const publishes = getPendingDirectoryVotePublishes(this.#contest);
      if (publishes) {
        // Not awaited here: a page opened meanwhile must not wait for the ballot to show the votes.
        void publishes.then(() => this.#queueStop());
        return;
      }
      if (hasPublishedDirectoryVote(this.#contest)) return;
      try {
        await this.#contest.stop();
        hangUpVotePeers(this.#voter, this.#contest.topic);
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

/** Keep a contest joined, for a ballot sent without its directory page open, until the returned function is called. */
export const holdVoteContest = (voter: PubsubVoter, criteria: Criteria): (() => void) => getVoteTallyEntry(voter, criteria).subscribe(() => {});

const VOTED_BOARDS_SAVE_DELAY_MS = 250;
/** How long an empty or partly checked tally counts as still loading. */
const TALLY_SETTLE_MS = 60_000;
const PEER_CHECK_MS = 10_000;
/** How long votes that are not checked on chain, or whose board name is not resolved, can keep a contest joined. */
const MAX_READ_MS = 3 * 60_000;
/** Time between joining one contest and the next. */
const JOIN_GAP_MS = 100;
/** How long the other contests wait for the first one to find a peer. */
const FIRST_PEER_WAIT_MS = 5_000;
const BOARD_RETRY_MS = 60_000;
const MAX_BOARD_LOADS = 5;

interface WatchedContest {
  entry: VoteTallyEntry;
  isSettled?: boolean;
  /** Peers had a whole settle time to answer, so a tally without checked votes means there are none. */
  isAnswered?: boolean;
  settleTimer?: ReturnType<typeof setInterval>;
  /** Missing until the contest's turn to be joined. */
  unsubscribe?: () => void;
  /** The last tally that counts, with checked votes only. */
  tally?: ContestTally;
}

/**
 * Read the votes of every directory contest that counts and save the order of the voted boards, which decides
 * the board each directory opens. Each contest is left once it is read, because a votes node has room for a few
 * hundred tabs; while a directory page has one joined again, its votes still update the saved order. Testnet
 * contests never count.
 */
export const watchVotedBoards = (options: Parameters<typeof getOrCreateBrowserPubsubVoter>[0]): (() => void) => {
  const voter = getOrCreateBrowserPubsubVoter(options);
  const requestedBoards = new Set<string>();
  let watched = new Map<string, WatchedContest>();
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let joinTimer: ReturnType<typeof setTimeout> | undefined;
  let isStopped = false;

  const loadBoard = (board: DirectoryListBoard, attempt = 1) => {
    const { address, publicKey } = board;
    const { accounts, activeAccountId } = accountsStore.getState();
    const account = activeAccountId && accounts[activeAccountId];
    if (!publicKey || !account || (attempt === 1 && requestedBoards.has(publicKey))) return;
    requestedBoards.add(publicKey);
    communitiesStore
      .getState()
      .addCommunityToStore(address === publicKey ? { publicKey } : { name: address, publicKey }, account)
      .catch((error: unknown) => {
        console.warn(`Failed to load the submitted board '${address}'`, error);
        if (attempt === MAX_BOARD_LOADS) return;
        // A failed load reads as offline, so no later save would ask for the board again.
        setTimeout(() => {
          if (!isStopped) loadBoard(board, attempt + 1);
        }, BOARD_RETRY_MS);
      });
  };

  const save = () => {
    saveTimer = undefined;
    const { defaults, lists } = getPublishedDirectories();
    const saved = useVotedBoardsStore.getState().votedBoards;
    const findSaved = (directoryCode: string, publicKey: string | undefined) => saved[directoryCode]?.find((board) => board.publicKey === publicKey);

    const candidates: Array<{ directoryCode: string; board: DirectoryListBoard; isUnknown: boolean }> = [];
    // The home page, links and /all take the first board as it is, so one that cannot host stays out.
    const canHost = (list: DirectoryList, board: DirectoryListBoard, submitted = false) => {
      if (isDirectoryBoardOffline(board)) return false;
      // Until the votes of the directory it was saved in have loaded, they cannot be compared with these.
      if (submitted && [...watched].some(([code, { tally }]) => !tally && code !== list.directoryCode && findSaved(code, board.publicKey))) return false;
      const entry = defaults.directories[list.directoryCode];
      const eligibility = getLoadedBoardEligibility(getDirectoryBoardRequirements(entry?.features || list.features, entry?.rules), board);
      if (eligibility === 'ineligible') return false;
      const isUnknown = eligibility === 'unknown' && submitted && !findSaved(list.directoryCode, board.publicKey);
      candidates.push({ directoryCode: list.directoryCode, board, isUnknown });
      return !isUnknown;
    };

    const voted = getVotedBoards(lists, Object.fromEntries([...watched].map(([directoryCode, { tally }]) => [directoryCode, tally])), canHost);
    // Only a board that would host is worth loading, and a submitted board above it can belong to another directory.
    const listsWithHost = new Set<string>();
    for (const { directoryCode, board, isUnknown } of candidates) {
      if (listsWithHost.has(directoryCode)) continue;
      if (isUnknown) loadBoard(board);
      else if (voted[directoryCode].some(({ address }) => address === board.address)) listsWithHost.add(directoryCode);
    }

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

  const hasPeers = (topic: string) => {
    const pubsub = options.helia.libp2p.services.pubsub as { getSubscribers: (topic: string) => unknown[] };
    return pubsub.getSubscribers(topic).length > 0;
  };

  const settle = (directoryCode: string, contest: WatchedContest, topic: string) => {
    const joinedAt = Date.now();
    let checkedAt = joinedAt;
    let peersSince = joinedAt;
    contest.settleTimer = setInterval(() => {
      const now = Date.now();
      // A late check means the device slept, and nobody could answer it then.
      if (!hasPeers(topic) || now - checkedAt > 2 * PEER_CHECK_MS) peersSince = now;
      checkedAt = now;
      if (now - joinedAt < TALLY_SETTLE_MS) return;
      contest.isSettled = true;
      contest.isAnswered = now - peersSince >= TALLY_SETTLE_MS;
      readTally(directoryCode, contest);
      const snapshot = contest.entry.getSnapshot();
      // A name counts too: it is no longer looked up once the contest is left, and the board would be saved under its key.
      const isChecked = snapshot.state === 'ready' && snapshot.tally.ranking.every(({ chainVerified, nameResolved }) => chainVerified && nameResolved !== false);
      if (!contest.isAnswered || (!isChecked && now - joinedAt < MAX_READ_MS)) return;
      stopContest(contest);
      contest.unsubscribe = contest.entry.observe(() => readTally(directoryCode, contest));
    }, PEER_CHECK_MS);
  };

  const readTally = (directoryCode: string, contest: WatchedContest) => {
    const snapshot = contest.entry.getSnapshot();
    if (snapshot.state !== 'ready') return;
    if (!contest.settleTimer) settle(directoryCode, contest, snapshot.contest.topic);
    const { contestId, ranking } = snapshot.tally;

    // A vote counts here only once its 5chan Pass is checked on chain. Anyone can keep sending votes without
    // a pass, so after a while unchecked boards are judged by their last checked votes instead of awaited.
    const unchecked = ranking.filter((row) => !row.chainVerified);
    if (unchecked.length && !contest.isSettled) return;
    const checked = new Map(contest.tally?.ranking.map((row) => [row.community.publicKey, row]));
    // Only the board that opens the directory is awaited longer: awaiting any saved board would let votes without a pass
    // for one of them stop the directory from following the checked votes.
    const winner = useVotedBoardsStore.getState().votedBoards[directoryCode]?.[0]?.publicKey;
    if (unchecked.some(({ community }) => community.publicKey === winner && !checked.has(winner))) return;

    const counted = ranking.flatMap((row) => (row.chainVerified ? row : (checked.get(row.community.publicKey) ?? [])));
    // The first tally comes before any peer has answered, so without checked votes it says nothing yet.
    if (!counted.length && !contest.tally && !contest.isAnswered) return;
    contest.tally = { contestId, ranking: counted };
    scheduleSave();
  };

  const stopContest = ({ settleTimer, unsubscribe }: WatchedContest) => {
    clearInterval(settleTimer);
    unsubscribe?.();
  };

  /**
   * Join the waiting contests one by one. Each join asks every router for peers, so joining all of them at once kept
   * the main thread busy for seconds. A connected votes peer names every contest it serves, and a contest that already
   * has a peer skips half of those requests, so the others also wait for the first one to find a peer.
   */
  const joinNext = (firstPeerDeadline = Date.now() + FIRST_PEER_WAIT_MS) => {
    joinTimer = undefined;
    const waiting = [...watched].find(([, { unsubscribe }]) => !unsubscribe);
    if (!waiting) return;

    const joined = [...watched.values()].filter(({ unsubscribe }) => unsubscribe);
    const hasPeer = joined.some(({ entry }) => {
      const snapshot = entry.getSnapshot();
      return snapshot.state === 'ready' && hasPeers(snapshot.contest.topic);
    });
    if (!joined.length || hasPeer || Date.now() >= firstPeerDeadline) {
      const [directoryCode, contest] = waiting;
      contest.unsubscribe = contest.entry.subscribe(() => readTally(directoryCode, contest));
      // An open directory page may have joined this contest already.
      readTally(directoryCode, contest);
    }
    joinTimer = setTimeout(() => joinNext(firstPeerDeadline), JOIN_GAP_MS);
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
      watched.set(directoryCode, { entry });
    }
    previous.forEach(stopContest);
    if (!joinTimer) joinNext();
    scheduleSave();
  };

  const unsubscribeCriteria = subscribeDirectoryVoteCriteria(watchContests);
  const unsubscribeRecords = subscribeDirectoryWinner(scheduleSave);
  watchContests();
  return () => {
    isStopped = true;
    unsubscribeCriteria();
    unsubscribeRecords();
    clearTimeout(saveTimer);
    clearTimeout(joinTimer);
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
