import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { PROPOSED_BOARDS } from '../constants/board-codes';
import { getVendoredDirectoryLists, registerDirectoryCandidates } from '../lib/utils/directory-list-lookup-utils';
import {
  directoryListToCommunity,
  isRecord,
  normalizeDirectoryDefaultsData,
  normalizeDirectoryList,
  sortDirectoryLists,
  type DirectoriesData,
  type DirectoryDefaultsData,
  type DirectoryCommunity,
  type DirectoryList,
} from '../lib/utils/directory-list-utils';
import {
  findDirectoryByAddress,
  getFallbackDirectoriesData,
  getFallbackDirectoryDefaults,
  normalizeDirectoriesData,
  toDirectoriesMetadata,
  type DirectoriesMetadata,
} from '../lib/utils/directories';
import { applyVotedBoards, type VotedBoards } from '../lib/voted-boards';
import useVotedBoardsStore from '../stores/use-voted-boards-store';

export type { DirectoriesData, DirectoryCommunity, DirectoryDefaultsData } from '../lib/utils/directory-list-utils';
export { findDirectoryByAddress };

interface DirectoriesState {
  communities: DirectoryCommunity[];
  loading: boolean;
  error: Error | null;
}

const GITHUB_URL_TEMPLATE = 'https://raw.githubusercontent.com/bitsocialnet/lists/master/5chan-directories/5chan-{code}-directory.json';
const GITHUB_DEFAULTS_URL = 'https://raw.githubusercontent.com/bitsocialnet/lists/master/5chan-directories/5chan-directories-defaults.json';
const LOCALSTORAGE_KEY = '5chan-directories-cache';
const LOCALSTORAGE_DEFAULTS_KEY = '5chan-directory-defaults-cache';
const LOCALSTORAGE_TIMESTAMP_KEY = '5chan-directories-cache-timestamp';
const PROPOSAL_HISTORY_PREFIX = '5chan-published-proposal:';
const CACHE_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour
const FETCH_RETRY_DELAY_MS = 60 * 1000; // 1 minute
const FETCH_TIMEOUT_MS = 10 * 1000;

interface DirectorySnapshot extends DirectoriesData {
  publishedCodes: string[];
  lastPublishedTimestamp?: number;
  rollbackFirstSeenAt?: number;
  defaults: DirectoryDefaultsData;
  lists: DirectoryList[];
}

const getBundledSnapshot = (): DirectorySnapshot => {
  const data = getFallbackDirectoriesData();
  const defaults = getFallbackDirectoryDefaults();
  const lists = getVendoredDirectoryLists();
  const publishedCodes = mergeProposalHistory(Object.keys(defaults.directories));
  const communities = [...data.communities];
  registerDirectoryCandidates(communities, lists, publishedCodes);
  return { ...data, communities, publishedCodes, defaults, lists };
};

function readDefaults(raw: unknown): DirectoryDefaultsData | null {
  if (!isRecord(raw) || !isRecord(raw.directories) || Array.isArray(raw.directories)) return null;
  for (const [code, entry] of Object.entries(raw.directories)) {
    if (!/^[a-z0-9]+$/.test(code) || Object.hasOwn(Object.prototype, code) || !isRecord(entry) || entry.directoryCode !== code) return null;
  }
  return normalizeDirectoryDefaultsData(raw);
}

// Each proposal owns a monotonic storage key. Independent tabs cannot overwrite another
// tab's publication history when they save different generations of the index.
function mergeProposalHistory(codes: string[]): string[] {
  const published = new Set(codes);
  try {
    for (const code of Object.keys(PROPOSED_BOARDS)) {
      const key = PROPOSAL_HISTORY_PREFIX + code;
      if (localStorage.getItem(key) === '1') published.add(code);
      else if (published.has(code)) localStorage.setItem(key, '1');
    }
  } catch {
    // Storage may be unavailable; this session still retains the codes it observed.
  }
  return [...published];
}

function readLegacyDefaults(): DirectoryDefaultsData | null {
  try {
    return readDefaults(JSON.parse(localStorage.getItem(LOCALSTORAGE_DEFAULTS_KEY) ?? 'null'));
  } catch {
    return null;
  }
}

let lastPublishedTimestamp: number | undefined;
function readSavedSnapshot(): DirectorySnapshot | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const cached = localStorage.getItem(LOCALSTORAGE_KEY);
    if (!cached) return null;
    const raw = JSON.parse(cached);
    const data = normalizeDirectoriesData(raw);
    if (!data) {
      console.warn('Invalid directories cache format');
      localStorage.removeItem(LOCALSTORAGE_KEY);
      localStorage.removeItem(LOCALSTORAGE_TIMESTAMP_KEY);
      return null;
    }
    if (Array.isArray(raw.lists)) {
      const defaults = readDefaults(raw.defaults);
      if (!defaults) return null;
      const lists = raw.lists.flatMap((list: unknown) => {
        if (!isRecord(list) || typeof list.directoryCode !== 'string' || !Object.hasOwn(defaults.directories, list.directoryCode)) return [];
        return normalizeDirectoryList(list, list.directoryCode, defaults) ?? [];
      });
      lastPublishedTimestamp =
        typeof raw.lastPublishedTimestamp === 'number' && Number.isFinite(raw.lastPublishedTimestamp)
          ? Math.max(raw.lastPublishedTimestamp, defaults.updatedAt ?? raw.lastPublishedTimestamp)
          : defaults.updatedAt;
      const publishedCodes = Array.isArray(raw.publishedCodes)
        ? raw.publishedCodes.filter((code: unknown) => typeof code === 'string')
        : Object.keys(defaults.directories);
      const rollbackFirstSeenAt = typeof raw.rollbackFirstSeenAt === 'number' && Number.isFinite(raw.rollbackFirstSeenAt) ? raw.rollbackFirstSeenAt : undefined;
      return { ...data, defaults, lists, publishedCodes, lastPublishedTimestamp, rollbackFirstSeenAt };
    }

    // Older releases stored the primary boards, defaults and individual candidate lists separately.
    const timestamp = localStorage.getItem(LOCALSTORAGE_TIMESTAMP_KEY);
    if (!timestamp || !Number.isFinite(Number(timestamp))) return null;
    const bundledDefaults = getFallbackDirectoryDefaults();
    const defaults = readLegacyDefaults() ?? {
      directories: Object.fromEntries(
        data.communities.flatMap((community) => {
          const code = community.directoryCode ?? community.title?.match(/^\/([^/]+)\//)?.[1];
          return code ? [[code, bundledDefaults.directories[code] ?? { directoryCode: code, title: community.title, features: community.features }]] : [];
        }),
      ),
    };
    const lists = data.communities.flatMap((community) => {
      const code = community.directoryCode ?? community.title?.match(/^\/([^/]+)\//)?.[1];
      if (!code) return [];
      let candidates: DirectoryList | null = null;
      try {
        candidates = normalizeDirectoryList(JSON.parse(localStorage.getItem('5chan-directory-list-cache:' + code) ?? 'null'), code, defaults);
      } catch {
        // A damaged individual cache must not discard the rest of the index.
      }
      const bundled = getVendoredDirectoryLists().find((list) => list.directoryCode === code);
      const matching = [candidates, bundled].find((list) => {
        if (!list || list.directoryCode !== code) return false;
        const primary = directoryListToCommunity(list);
        return primary?.address === community.address && (!community.publicKey || primary.publicKey === community.publicKey);
      });
      return matching ?? normalizeDirectoryList({ ...community, boards: [community] }, code, defaults) ?? [];
    });
    return { ...data, defaults, lists, publishedCodes: Object.keys(defaults.directories) };
  } catch (error) {
    console.warn('Failed to read directories from localStorage:', error);
    return null;
  }
}

function restoreSnapshot() {
  const cached = readSavedSnapshot();
  if (cached) {
    cached.publishedCodes = mergeProposalHistory(cached.publishedCodes);
    registerDirectoryCandidates(cached.communities, cached.lists, cached.publishedCodes);
  }
  return cached;
}

const initialSnapshot = restoreSnapshot();
const useDirectoryStore = create(() => ({
  snapshot: initialSnapshot ?? getBundledSnapshot(),
  loading: !initialSnapshot,
  error: null as Error | null,
  listErrors: {} as Record<string, Error>,
}));

let initialized = true;
let subscribers = 0;
let inFlight: Promise<void> | null = null;
let refreshAfter = 0;
let indexRefreshAfter = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

export const __resetDirectoriesModuleStateForTests = () => {
  clearTimeout(timer);
  timer = undefined;
  refreshAfter = 0;
  indexRefreshAfter = 0;
  initialized = false;
  lastPublishedTimestamp = undefined;
  useDirectoryStore.setState({ snapshot: getBundledSnapshot(), loading: true, error: null, listErrors: {} });
};

const fetchJson = async (url: string): Promise<unknown> => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const response = await fetch(url, { cache: 'no-cache', signal: controller.signal });
    if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
};

function saveSnapshot(snapshot: DirectorySnapshot) {
  try {
    // Store index membership and board data together, including an explicitly empty index.
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(snapshot));
  } catch (error) {
    console.warn('Failed to save directories to localStorage:', error);
  }
}

async function refreshDirectories() {
  const previous = useDirectoryStore.getState();
  const retryListsOnly = Date.now() < indexRefreshAfter;
  const defaults = retryListsOnly ? previous.snapshot.defaults : readDefaults(await fetchJson(GITHUB_DEFAULTS_URL));
  if (!defaults) throw new Error('Invalid directory defaults response');
  // Allow a full refresh interval for the CDN to converge before trusting a lasting upstream rollback.
  if (defaults.updatedAt !== undefined && lastPublishedTimestamp !== undefined && defaults.updatedAt < lastPublishedTimestamp) {
    const now = Date.now();
    const current = useDirectoryStore.getState().snapshot;
    const firstSeen = Math.min(current.rollbackFirstSeenAt ?? now, now);
    if (now - firstSeen < CACHE_MAX_AGE_MS) {
      const snapshot = current.rollbackFirstSeenAt === firstSeen ? current : { ...current, rollbackFirstSeenAt: firstSeen };
      if (snapshot !== current) saveSnapshot(snapshot);
      indexRefreshAfter = now + FETCH_RETRY_DELAY_MS;
      useDirectoryStore.setState({ snapshot, loading: false, error: null });
      return;
    }
  }
  if (!retryListsOnly) indexRefreshAfter = Date.now() + CACHE_MAX_AGE_MS;

  const previousLists = new Map(previous.snapshot.lists.map((list) => [list.directoryCode, list]));
  const bundled = new Map(getVendoredDirectoryLists().map((list) => [list.directoryCode, list]));
  const listErrors: Record<string, Error> = {};
  const candidates = await Promise.all(
    Object.keys(defaults.directories).map(async (code) => {
      if (retryListsOnly && !Object.hasOwn(previous.listErrors, code)) return previousLists.get(code) ?? null;
      try {
        const payload = await fetchJson(GITHUB_URL_TEMPLATE.replace('{code}', code));
        const list = normalizeDirectoryList(payload, code, defaults);
        if (!list || list.directoryCode !== code || (isRecord(payload) && payload.directoryCode !== undefined && payload.directoryCode !== code)) {
          throw new Error(`Invalid directory list payload for ${code}`);
        }
        return list;
      } catch (error) {
        console.warn(`Failed to fetch directory list "${code}" from GitHub:`, error);
        listErrors[code] = error instanceof Error ? error : new Error(String(error));
        return normalizeDirectoryList(previousLists.get(code) ?? bundled.get(code), code, defaults);
      }
    }),
  );
  const lists = sortDirectoryLists(candidates.filter((list): list is DirectoryList => list !== null));
  const metadata = toDirectoriesMetadata(getFallbackDirectoriesData());
  const timestamps = [defaults.createdAt, defaults.updatedAt, ...lists.flatMap((list) => [list.createdAt, list.updatedAt])].filter(
    (value): value is number => typeof value === 'number',
  );
  const data = normalizeDirectoriesData({
    ...metadata,
    ...(timestamps.length ? { createdAt: Math.min(...timestamps), updatedAt: Math.max(...timestamps) } : {}),
    directories: lists,
  });
  // Remember known codes so a retired board never reappears as a homepage proposal.
  const publishedCodes = mergeProposalHistory([...useDirectoryStore.getState().snapshot.publishedCodes, ...Object.keys(defaults.directories)]);
  lastPublishedTimestamp = defaults.updatedAt ?? lastPublishedTimestamp;
  const snapshot: DirectorySnapshot = { ...(data ?? { ...metadata, communities: [] }), defaults, lists, publishedCodes, lastPublishedTimestamp };
  saveSnapshot(snapshot);
  registerDirectoryCandidates(snapshot.communities, lists, publishedCodes);
  useDirectoryStore.setState({ snapshot, loading: false, error: null, listErrors });
}

function scheduleRefresh() {
  clearTimeout(timer);
  timer = undefined;
  if (subscribers === 0 || inFlight) return;
  timer = setTimeout(
    () => {
      if (Date.now() < refreshAfter) scheduleRefresh();
      else checkFreshness();
    },
    Math.max(0, refreshAfter - Date.now()),
  );
}

function checkFreshness() {
  if (inFlight || Date.now() < refreshAfter) return;
  inFlight = refreshDirectories()
    .then(() => {
      refreshAfter = Object.keys(useDirectoryStore.getState().listErrors).length ? Math.min(indexRefreshAfter, Date.now() + FETCH_RETRY_DELAY_MS) : indexRefreshAfter;
    })
    .catch((error: Error) => {
      console.warn('Failed to fetch directories from GitHub:', error);
      useDirectoryStore.setState({ loading: false, error });
      refreshAfter = Date.now() + FETCH_RETRY_DELAY_MS;
    })
    .finally(() => {
      inFlight = null;
      scheduleRefresh();
    });
}

function handleVisibility() {
  if (document.visibilityState === 'visible') checkFreshness();
}

function handleProposalHistory(event: StorageEvent) {
  if (event.storageArea !== localStorage || event.newValue !== '1' || !event.key?.startsWith(PROPOSAL_HISTORY_PREFIX)) return;
  const code = event.key.slice(PROPOSAL_HISTORY_PREFIX.length);
  const { snapshot } = useDirectoryStore.getState();
  if (!Object.hasOwn(PROPOSED_BOARDS, code) || snapshot.publishedCodes.includes(code)) return;
  const publishedCodes = [...snapshot.publishedCodes, code];
  const communities = [...snapshot.communities];
  registerDirectoryCandidates(communities, snapshot.lists, publishedCodes);
  useDirectoryStore.setState({ snapshot: { ...snapshot, publishedCodes, communities } });
  // The publishing tab may have seen a newer index while this tab was still fetching.
  void Promise.resolve(inFlight).then(() => {
    if (subscribers === 0) return;
    refreshAfter = 0;
    indexRefreshAfter = 0;
    checkFreshness();
  });
}

function subscribeToRefresh() {
  if (!initialized) {
    initialized = true;
    const cached = restoreSnapshot();
    if (cached) useDirectoryStore.setState({ snapshot: cached, loading: false });
  }
  subscribers++;
  if (subscribers === 1) {
    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('storage', handleProposalHistory);
  }
  checkFreshness();
  if (subscribers === 1) scheduleRefresh();
  return () => {
    subscribers--;
    if (subscribers === 0) {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('storage', handleProposalHistory);
      clearTimeout(timer);
    }
  };
}

function useDirectoryRefresh() {
  useEffect(subscribeToRefresh, []);
}

let votedDirectories: { snapshot: DirectorySnapshot; votedBoards: VotedBoards; result: Pick<DirectorySnapshot, 'communities' | 'lists'> } | undefined;

/** The snapshot as votes order it, shared by every component that reads the same snapshot and votes. */
const applyVotes = (snapshot: DirectorySnapshot, votedBoards: VotedBoards) => {
  if (votedDirectories?.snapshot === snapshot && votedDirectories.votedBoards === votedBoards) return votedDirectories.result;

  const lists = applyVotedBoards(snapshot.lists, votedBoards);
  let result: Pick<DirectorySnapshot, 'communities' | 'lists'> = snapshot;
  if (lists !== snapshot.lists) {
    const communities = snapshot.communities.map((community) => {
      const list = lists.find(({ directoryCode }) => directoryCode === community.directoryCode);
      return (list && !snapshot.lists.includes(list) && directoryListToCommunity(list)) || community;
    });
    registerDirectoryCandidates(communities, lists, snapshot.publishedCodes);
    result = { communities, lists };
  }
  votedDirectories = { snapshot, votedBoards, result };
  return result;
};

/** The directories as published, without votes. */
export const getPublishedDirectories = (): Pick<DirectorySnapshot, 'defaults' | 'lists'> => useDirectoryStore.getState().snapshot;

export const useDirectories = () => {
  useDirectoryRefresh();
  const votedBoards = useVotedBoardsStore((state) => state.votedBoards);
  return useDirectoryStore((state) => applyVotes(state.snapshot, votedBoards).communities);
};

export const useDirectoryDefaults = () => {
  useDirectoryRefresh();
  return useDirectoryStore((state) => state.snapshot.defaults);
};

/** The candidate lists in the order of their votes, or as published with `withVotes` false. */
export const useDirectoryListData = ({ withVotes = true }: { withVotes?: boolean } = {}) => {
  useDirectoryRefresh();
  const votedBoards = useVotedBoardsStore((state) => state.votedBoards);
  const lists = useDirectoryStore((state) => (withVotes ? applyVotes(state.snapshot, votedBoards) : state.snapshot).lists);
  const loading = useDirectoryStore((state) => state.loading);
  const error = useDirectoryStore((state) => state.error);
  const listErrors = useDirectoryStore((state) => state.listErrors);
  return { lists, loading, error, listErrors };
};

export const useDirectoriesState = (): DirectoriesState => {
  const communities = useDirectories();
  const loading = useDirectoryStore((state) => state.loading);
  const error = useDirectoryStore((state) => state.error);
  return useMemo(() => ({ communities, loading, error }), [communities, loading, error]);
};

export const useDirectoryAddresses = () => {
  const directories = useDirectories();
  const directoryAddresses = useMemo(() => (Array.isArray(directories) ? directories.map((community) => community.address) : []), [directories]);

  return directoryAddresses;
};

export const useDirectoryByAddress = (address: string | undefined) => {
  const directories = useDirectories();
  return useMemo(() => findDirectoryByAddress(directories, address), [directories, address]);
};

export const useDirectoriesMetadata = (): DirectoriesMetadata => {
  useDirectoryRefresh();
  const snapshot = useDirectoryStore((state) => state.snapshot);
  return useMemo(() => toDirectoriesMetadata(snapshot), [snapshot]);
};
