import * as React from 'react';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  __resetDirectoriesModuleStateForTests,
  findDirectoryByAddress,
  useDirectories,
  useDirectoriesMetadata,
  useDirectoriesState,
  useDirectoryDefaults,
  useDirectoryAddresses,
  useDirectoryByAddress,
  type DirectoriesData,
  type DirectoryDefaultsData,
} from '../use-directories';
import { useDirectoryList } from '../use-directory-list';
import useVotedBoardsStore from '../../stores/use-voted-boards-store';
import { getBoardProposal, getDirectoryCodeForBoardAddress } from '../../lib/utils/directory-list-lookup-utils';
import { getFallbackDirectoriesData } from '../../lib/utils/directories';
import { TRASH_BOARD_ADDRESS, TRASH_BOARD_CODE, TRASH_BOARD_PUBLIC_KEY, TRASH_BOARD_TITLE } from '../../lib/special-boards';

// Keep testing publication history after all of the original proposals ship.
vi.mock(import('../../constants/board-codes'), async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, PROPOSED_BOARDS: { ...actual.PROPOSED_BOARDS, future: { title: 'Future', nsfw: false } } };
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const LOCALSTORAGE_KEY = '5chan-directories-cache';
const LOCALSTORAGE_DEFAULTS_KEY = '5chan-directory-defaults-cache';
const LOCALSTORAGE_TIMESTAMP_KEY = '5chan-directories-cache-timestamp';

type Snapshot = {
  directories: ReturnType<typeof useDirectories>;
  state: ReturnType<typeof useDirectoriesState>;
  addresses: ReturnType<typeof useDirectoryAddresses>;
  directory: ReturnType<typeof useDirectoryByAddress>;
  music: ReturnType<typeof useDirectoryList>;
  business: ReturnType<typeof useDirectoryList>;
  directoryDefaults: DirectoryDefaultsData;
  metadata: ReturnType<typeof useDirectoriesMetadata>;
};

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason?: unknown) => void;
};

type ConsoleWarnCall = Parameters<typeof console.warn>;

let latestSnapshot: Snapshot | null = null;
let root: Root;
let container: HTMLDivElement;
let fetchMock: ReturnType<typeof vi.fn>;
let warnSpy: ReturnType<typeof vi.spyOn>;

const HookHarness = ({ address = 'music-posting.bso' }: { address?: string }) => {
  const directories = useDirectories();
  const state = useDirectoriesState();
  const addresses = useDirectoryAddresses();
  const directory = useDirectoryByAddress(address);
  const directoryDefaults = useDirectoryDefaults();
  const metadata = useDirectoriesMetadata();
  const music = useDirectoryList('mu');
  const business = useDirectoryList('biz');

  React.useLayoutEffect(() => {
    latestSnapshot = {
      directories,
      state,
      addresses,
      directory,
      directoryDefaults,
      metadata,
      music,
      business,
    };
  }, [addresses, directory, directories, directoryDefaults, music, business, metadata, state]);

  return null;
};

type AppSnapshot = {
  state: ReturnType<typeof useDirectoriesState>;
  directory: ReturnType<typeof useDirectoryByAddress>;
};

let latestAppSnapshot: AppSnapshot | null = null;

// Exercise the same shared subscriptions as a mounted board route.
const AppHookHarness = ({ address }: { address: string }) => {
  const state = useDirectoriesState();
  const directory = useDirectoryByAddress(address);

  React.useLayoutEffect(() => {
    latestAppSnapshot = { state, directory };
  }, [directory, state]);

  return null;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });
  return { promise, resolve, reject };
};

const createFetchResponse = (body: unknown, ok = true, status = 200) => ({
  ok,
  status,
  json: vi.fn().mockResolvedValue(body),
});

const getDirectoryCodeFromUrl = (url: unknown): string => String(url).match(/5chan-([a-z0-9]+)-directory\.json/)?.[1] ?? 'unknown';
const isDefaultsUrl = (url: unknown): boolean => String(url).endsWith('/5chan-directories-defaults.json');
const REMOTE_DIRECTORY_CODES = ['a', 'mu', 'biz'];

type RemoteDirectoryOverride = {
  address?: string;
  publicKey?: string;
  title?: string;
  features?: Record<string, unknown>;
};

const createRemoteDirectoryList = (code: string, board: RemoteDirectoryOverride = {}) => ({
  createdAt: 3,
  updatedAt: 4,
  boards: [
    {
      address: board.address ?? `${code}-posting.bso`,
      publicKey: board.publicKey ?? `${code}-public-key`,
      addedAt: 3,
    },
  ],
});

const createRemoteDefaults = (codes = REMOTE_DIRECTORY_CODES, overrides: Record<string, RemoteDirectoryOverride> = {}) => ({
  title: '5chan Directory Defaults',
  description: 'remote defaults',
  createdAt: 1,
  updatedAt: 10,
  directories: Object.fromEntries(
    codes.map((code) => [
      code,
      {
        directoryCode: code,
        title: overrides[code]?.title ?? `/${code}/ - Test`,
        features: overrides[code]?.features ?? { safeForWork: true },
      },
    ]),
  ),
});

const mockDirectoryListFetches = (overrides: Record<string, RemoteDirectoryOverride> = {}) => {
  fetchMock.mockImplementation((url: unknown) => {
    if (isDefaultsUrl(url)) {
      return Promise.resolve(createFetchResponse(createRemoteDefaults(REMOTE_DIRECTORY_CODES, overrides)));
    }
    const code = getDirectoryCodeFromUrl(url);
    const payload = createRemoteDirectoryList(code, overrides[code]);
    return Promise.resolve(createFetchResponse(payload));
  });
};

const flushEffects = async (count = 4) => {
  for (let i = 0; i < count; i += 1) {
    await act(async () => {
      await Promise.resolve();
    });
  }
};

const renderHarness = (address?: string) => {
  act(() => {
    root.render(createElement(HookHarness, { address }));
  });
};

const renderAppHarness = (address: string) => {
  act(() => {
    root.render(createElement(AppHookHarness, { address }));
  });
};

const remountAppHarness = (address: string) => {
  act(() => {
    root.render(null);
  });
  renderAppHarness(address);
};

const expectLatestSnapshot = (): Snapshot => {
  expect(latestSnapshot).not.toBeNull();
  return latestSnapshot as Snapshot;
};

describe('use-directories', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    latestSnapshot = null;
    latestAppSnapshot = null;
    localStorage.clear();
    __resetDirectoriesModuleStateForTests();
    fetchMock = vi.fn();
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', fetchMock);

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    warnSpy.mockRestore();
    vi.unstubAllGlobals();
    __resetDirectoriesModuleStateForTests();
  });

  it('matches directories by exact board name and public key', () => {
    const communities = [
      {
        address: 'music-posting.bso',
        name: 'music-posting.bso',
        publicKey: '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy',
        title: '/mu/ - Music',
      },
      { address: 'business.eth', title: '/biz/ - Business & Finance' },
    ];

    expect(findDirectoryByAddress(communities, 'music-posting.bso')?.address).toBe('music-posting.bso');
    expect(findDirectoryByAddress(communities, 'music-posting.eth')).toBeUndefined();
    expect(findDirectoryByAddress(communities, 'Music-Posting.bso')).toBeUndefined();
    expect(findDirectoryByAddress(communities, '12D3KooWQdQ6TkVA1Xe9zzaFP6vXBgsLeMAewpLpLwbsAYKivnQy')?.address).toBe('music-posting.bso');
    expect(findDirectoryByAddress([], '12D3KooWNFgjQWX2EUEs7pixdjkWSLh21EZ9NeYnV8iMaCyYhLGJ')).toBeUndefined();
    expect(findDirectoryByAddress(communities, undefined)).toBeUndefined();
  });

  it('opens the most voted board of a directory everywhere, and the published one once its votes are gone', async () => {
    mockDirectoryListFetches();
    renderHarness('submitted.bso');
    await flushEffects(8);
    expect(expectLatestSnapshot().directories.find(({ directoryCode }) => directoryCode === 'biz')?.address).toBe('biz-posting.bso');

    act(() => {
      useVotedBoardsStore.setState({ votedBoards: { biz: [{ address: 'submitted.bso', publicKey: 'submitted-key' }] } });
    });

    const voted = expectLatestSnapshot();
    expect(voted.directories.find(({ directoryCode }) => directoryCode === 'biz')).toMatchObject({ address: 'submitted.bso', publicKey: 'submitted-key', nsfw: false });
    expect(voted.addresses).toHaveLength(REMOTE_DIRECTORY_CODES.length);
    expect(voted.directory?.directoryCode).toBe('biz');
    expect(getDirectoryCodeForBoardAddress('submitted.bso', voted.directories)).toBe('biz');
    expect(getDirectoryCodeForBoardAddress('biz-posting.bso', voted.directories)).toBe('biz');
    expect(voted.business.list?.boards.map(({ address }) => address)).toEqual(['submitted.bso', 'biz-posting.bso']);
    // The published lists are what is saved, so the published order returns with the last vote.
    expect(localStorage.getItem(LOCALSTORAGE_KEY)).not.toContain('submitted.bso');

    act(() => {
      useVotedBoardsStore.setState({ votedBoards: {} });
    });
    expect(expectLatestSnapshot().directories.find(({ directoryCode }) => directoryCode === 'biz')?.address).toBe('biz-posting.bso');
  });

  it('hydrates from localStorage first, then refreshes from GitHub with normalized and deduped data', async () => {
    const cachedData: DirectoriesData = {
      title: 'Cached directories',
      description: 'cached description',
      createdAt: 1,
      updatedAt: 2,
      communities: [
        { address: 'music-posting.bso', title: '/mu/ - Cached Music', nsfw: false },
        { address: 'flash-posting.bso', title: '/f/ - Flash', nsfw: true },
      ],
    };

    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(cachedData));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, String(Date.now()));

    const pendingDefaults = createDeferred<ReturnType<typeof createFetchResponse>>();
    const pendingFetches = new Map<string, Deferred<ReturnType<typeof createFetchResponse>>>();
    fetchMock.mockImplementation((url: unknown) => {
      if (isDefaultsUrl(url)) {
        return pendingDefaults.promise;
      }
      const code = getDirectoryCodeFromUrl(url);
      const deferred = createDeferred<ReturnType<typeof createFetchResponse>>();
      pendingFetches.set(code, deferred);
      return deferred.promise;
    });

    renderHarness();
    await flushEffects();

    expect(fetchMock).toHaveBeenCalled();
    expect(latestSnapshot?.state.loading).toBe(false);
    expect(latestSnapshot?.state.communities.map((community) => community.address)).toEqual(['music-posting.bso', 'flash-posting.bso']);
    expect(latestSnapshot?.addresses).toEqual(['music-posting.bso', 'flash-posting.bso']);
    expect(latestSnapshot?.directory?.address).toBe('music-posting.bso');
    expect(latestSnapshot?.metadata).toEqual({
      title: 'Cached directories',
      description: 'cached description',
      createdAt: 1,
      updatedAt: 2,
    });

    const remoteOverrides: Record<string, RemoteDirectoryOverride> = {
      mu: {
        address: 'music-posting.bso',
        publicKey: 'music-public-key',
        title: '/mu/ - Music',
        features: { safeForWork: true, postsPerPage: 25, nested: { ignore: true } },
      },
    };
    pendingDefaults.resolve(createFetchResponse(createRemoteDefaults(REMOTE_DIRECTORY_CODES, remoteOverrides)));
    await flushEffects();

    pendingFetches.forEach((pendingFetch, code) => {
      const override = code === 'mu' ? remoteOverrides.mu : undefined;
      pendingFetch.resolve(createFetchResponse(createRemoteDirectoryList(code, override)));
    });
    await flushEffects();

    expect(latestSnapshot?.state.loading).toBe(false);
    expect(latestSnapshot?.directories).toEqual(
      expect.arrayContaining([
        {
          address: 'music-posting.bso',
          name: 'music-posting.bso',
          publicKey: 'music-public-key',
          title: '/mu/ - Music',
          directoryCode: 'mu',
          features: { safeForWork: true, postsPerPage: 25 },
          nsfw: false,
        },
      ]),
    );
    expect(latestSnapshot?.addresses).toContain('music-posting.bso');
    expect(latestSnapshot?.directory?.address).toBe('music-posting.bso');
    expect(latestSnapshot?.metadata?.title).toBe('5chan directories');

    const persisted = JSON.parse(localStorage.getItem(LOCALSTORAGE_KEY) ?? '{}');
    expect(persisted.title).toBe('5chan directories');
    expect(persisted.communities.length).toBeGreaterThan(1);

    expect(persisted.defaults.description).toBe('remote defaults');
  });

  it('does not refetch GitHub directories for each later hook mount after a successful refresh', async () => {
    mockDirectoryListFetches({
      mu: {
        address: 'music-posting.bso',
        publicKey: 'music-public-key',
        title: '/mu/ - Music',
        features: { safeForWork: true, postsPerPage: 25 },
      },
    });

    renderHarness();
    await flushEffects(8);

    const firstSnapshot = expectLatestSnapshot();
    const firstFetchCount = fetchMock.mock.calls.length;
    expect(firstFetchCount).toBeGreaterThan(1);
    expect(firstSnapshot.directories.map((community) => community.address)).toContain('music-posting.bso');
    expect(firstSnapshot.metadata?.title).toBe('5chan directories');

    latestSnapshot = null;
    act(() => {
      root.render(null);
    });

    renderHarness();
    await flushEffects(8);

    const secondSnapshot = expectLatestSnapshot();
    expect(fetchMock).toHaveBeenCalledTimes(firstFetchCount);
    expect(secondSnapshot.directories.map((community) => community.address)).toContain('music-posting.bso');
    expect(secondSnapshot.metadata?.title).toBe('5chan directories');
  });

  it('filters hidden special boards from remote directory data', async () => {
    const remoteCodes = [...REMOTE_DIRECTORY_CODES, TRASH_BOARD_CODE];
    fetchMock.mockImplementation((url: unknown) => {
      if (isDefaultsUrl(url)) {
        return Promise.resolve(
          createFetchResponse(
            createRemoteDefaults(remoteCodes, {
              [TRASH_BOARD_CODE]: {
                address: TRASH_BOARD_ADDRESS,
                publicKey: TRASH_BOARD_PUBLIC_KEY,
                title: TRASH_BOARD_TITLE,
                features: { safeForWork: false },
              },
            }),
          ),
        );
      }
      const code = getDirectoryCodeFromUrl(url);
      const override =
        code === TRASH_BOARD_CODE
          ? { address: TRASH_BOARD_ADDRESS, publicKey: TRASH_BOARD_PUBLIC_KEY, title: TRASH_BOARD_TITLE, features: { safeForWork: false } }
          : undefined;
      return Promise.resolve(createFetchResponse(createRemoteDirectoryList(code, override)));
    });

    renderHarness(TRASH_BOARD_ADDRESS);
    await flushEffects(12);

    const snapshot = expectLatestSnapshot();
    expect(snapshot.directories.map((directory) => directory.directoryCode)).not.toContain(TRASH_BOARD_CODE);
    expect(snapshot.addresses).not.toContain(TRASH_BOARD_ADDRESS);
    expect(snapshot.directory).toBeUndefined();
  });

  it('removes omitted directory codes and falls back only for a listed directory whose request fails', async () => {
    fetchMock.mockImplementation((url: unknown) => {
      if (isDefaultsUrl(url)) {
        return Promise.resolve(
          createFetchResponse(
            createRemoteDefaults(['mu', 'biz'], {
              mu: { address: 'music-remote.bso', publicKey: 'music-remote-public-key', title: '/mu/ - Music' },
            }),
          ),
        );
      }

      const code = getDirectoryCodeFromUrl(url);
      if (code === 'mu') {
        return Promise.resolve(createFetchResponse(createRemoteDirectoryList('mu', { address: 'music-remote.bso', publicKey: 'music-remote-public-key' })));
      }
      if (code === 'biz') {
        return Promise.resolve(createFetchResponse({ error: 'temporary failure' }, false, 500));
      }
      return Promise.resolve(createFetchResponse({ error: 'missing' }, false, 404));
    });

    renderHarness('television-and-film.bso');
    await flushEffects(12);

    const snapshot = expectLatestSnapshot();
    const directoriesByCode = new Map(snapshot.directories.map((directory) => [directory.directoryCode, directory]));
    expect(directoriesByCode.get('mu')?.address).toBe('music-remote.bso');
    expect(directoriesByCode.get('biz')?.address).toBe('bizraelis.bso');
    expect([...directoriesByCode.keys()].sort()).toEqual(['biz', 'mu']);
    expect(snapshot.directory).toBeUndefined();
    expect(snapshot.directoryDefaults.directories.q).toBeUndefined();
    expect(fetchMock.mock.calls.some(([url]) => getDirectoryCodeFromUrl(url) === 'q')).toBe(false);
    expect(warnSpy.mock.calls.some((call: ConsoleWarnCall) => String(call[0]).includes('Failed to fetch directory list "biz"'))).toBe(true);
  });

  it('does not expose refreshed defaults before the matching directory payload commits', async () => {
    const pendingDefaults = createDeferred<ReturnType<typeof createFetchResponse>>();
    const pendingFetches = new Map<string, Deferred<ReturnType<typeof createFetchResponse>>>();
    fetchMock.mockImplementation((url: unknown) => {
      if (isDefaultsUrl(url)) {
        return pendingDefaults.promise;
      }
      const code = getDirectoryCodeFromUrl(url);
      const deferred = createDeferred<ReturnType<typeof createFetchResponse>>();
      pendingFetches.set(code, deferred);
      return deferred.promise;
    });

    renderHarness();
    await flushEffects();

    pendingDefaults.resolve(createFetchResponse(createRemoteDefaults()));
    await flushEffects();

    renderHarness('business-and-finance.bso');
    await flushEffects();

    expect(latestSnapshot?.directoryDefaults.description).not.toBe('remote defaults');

    pendingFetches.forEach((pendingFetch, code) => {
      pendingFetch.resolve(createFetchResponse(createRemoteDirectoryList(code)));
    });
    await flushEffects(8);

    expect(latestSnapshot?.directoryDefaults.description).toBe('remote defaults');
  });

  it('hydrates cached directory defaults with cached communities when GitHub refresh fails', async () => {
    const cachedDefaults = createRemoteDefaults(REMOTE_DIRECTORY_CODES, {
      mu: { title: '/mu/ - Cached Remote Music' },
    });
    const cachedData: DirectoriesData = {
      title: 'Cached directories',
      description: 'cached description',
      createdAt: 1,
      updatedAt: 2,
      communities: [{ address: 'music-posting.bso', title: '/mu/ - Cached Music', directoryCode: 'mu', nsfw: false }],
    };

    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(cachedData));
    localStorage.setItem(LOCALSTORAGE_DEFAULTS_KEY, JSON.stringify(cachedDefaults));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, String(Date.now()));
    fetchMock.mockRejectedValueOnce(new Error('network down'));

    renderHarness('music-posting.bso');
    await flushEffects(8);

    expect(latestSnapshot?.directories.map((community) => community.address)).toEqual(['music-posting.bso']);
    expect(latestSnapshot?.directoryDefaults.description).toBe('remote defaults');
    expect(latestSnapshot?.directoryDefaults.directories.mu.title).toBe('/mu/ - Cached Remote Music');
    expect(warnSpy.mock.calls.some((call: ConsoleWarnCall) => String(call[0]).includes('Failed to fetch directories'))).toBe(true);
  });

  it('reports a failed GitHub refresh and retries it on a later mount once the retry delay has passed', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    fetchMock.mockRejectedValue(new Error('network down'));

    renderAppHarness('music-posting.bso');
    await flushEffects(8);

    const failedFetchCount = fetchMock.mock.calls.length;
    expect(failedFetchCount).toBeGreaterThan(0);
    expect(latestAppSnapshot?.state.loading).toBe(false);
    expect(latestAppSnapshot?.state.error?.message).toBe('network down');

    mockDirectoryListFetches({ mu: { address: 'music-posting.bso', publicKey: 'music-public-key', title: '/mu/ - Music' } });
    remountAppHarness('music-posting.bso');
    await flushEffects(8);
    // Still inside the retry delay, so remounting does not hammer GitHub.
    expect(fetchMock).toHaveBeenCalledTimes(failedFetchCount);

    now.mockReturnValue(1_000_000 + 61_000);
    remountAppHarness('music-posting.bso');
    await flushEffects(12);

    expect(fetchMock.mock.calls.length).toBeGreaterThan(failedFetchCount);
    expect(latestAppSnapshot?.state.error).toBeNull();
    expect(latestAppSnapshot?.state.communities.find((community) => community.address === 'music-posting.bso')?.publicKey).toBe('music-public-key');
    now.mockRestore();
  });

  it('refreshes directories again on a later mount once the last successful fetch is older than the cache max age', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000_000);
    mockDirectoryListFetches({ mu: { address: 'music-posting.bso', publicKey: 'first-key', title: '/mu/ - Music' } });

    renderAppHarness('music-posting.bso');
    await flushEffects(12);
    const firstFetchCount = fetchMock.mock.calls.length;
    expect(latestAppSnapshot?.state.communities.find((community) => community.address === 'music-posting.bso')?.publicKey).toBe('first-key');

    mockDirectoryListFetches({ mu: { address: 'music-posting.bso', publicKey: 'second-key', title: '/mu/ - Music' } });
    now.mockReturnValue(1_000_000 + 60 * 60 * 1000);
    remountAppHarness('music-posting.bso');
    await flushEffects(12);

    expect(fetchMock.mock.calls.length).toBeGreaterThan(firstFetchCount);
    expect(latestAppSnapshot?.state.communities.find((community) => community.address === 'music-posting.bso')?.publicKey).toBe('second-key');
    now.mockRestore();
  });

  it('falls back to an expired localStorage copy instead of the vendored lists when GitHub refresh fails', async () => {
    const vendored = getFallbackDirectoriesData();
    const expiredData: DirectoriesData = {
      title: 'Expired directories',
      description: 'expired description',
      createdAt: 1,
      updatedAt: vendored.updatedAt + 1,
      communities: [{ address: 'music-expired.bso', title: '/mu/ - Expired Music', directoryCode: 'mu', nsfw: false }],
    };
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(expiredData));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, String(Date.now() - 2 * 60 * 60 * 1000));
    fetchMock.mockRejectedValue(new Error('network down'));

    renderAppHarness('music-expired.bso');
    await flushEffects(8);

    expect(latestAppSnapshot?.state.loading).toBe(false);
    expect(latestAppSnapshot?.state.communities.map((community) => community.address)).toEqual(['music-expired.bso']);
    expect(latestAppSnapshot?.directory?.address).toBe('music-expired.bso');
  });

  it('keeps an expired saved index even when the bundle has a newer timestamp', async () => {
    const vendored = getFallbackDirectoriesData();
    const expiredData: DirectoriesData = {
      title: 'Expired directories',
      description: 'expired description',
      createdAt: 1,
      updatedAt: vendored.updatedAt - 1,
      communities: [{ address: 'music-expired.bso', title: '/mu/ - Expired Music', directoryCode: 'mu', nsfw: false }],
    };
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(expiredData));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, String(Date.now() - 2 * 60 * 60 * 1000));
    fetchMock.mockRejectedValue(new Error('network down'));

    renderAppHarness('music-expired.bso');
    await flushEffects(8);

    expect(latestAppSnapshot?.state.loading).toBe(false);
    expect(latestAppSnapshot?.state.communities.map((entry) => entry.address)).toEqual(['music-expired.bso']);
    expect(latestAppSnapshot?.directory?.address).toBe('music-expired.bso');
  });

  it('treats a cached copy with a malformed timestamp as expired, so it does not replace newer vendored lists', async () => {
    const vendored = getFallbackDirectoriesData();
    const staleData: DirectoriesData = {
      title: 'Stale directories',
      description: 'stale description',
      createdAt: 1,
      updatedAt: vendored.updatedAt - 1,
      communities: [{ address: 'music-stale.bso', title: '/mu/ - Stale Music', directoryCode: 'mu', nsfw: false }],
    };
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify(staleData));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, 'not-a-timestamp');
    fetchMock.mockRejectedValue(new Error('network down'));

    renderAppHarness('music-stale.bso');
    await flushEffects(8);

    expect(latestAppSnapshot?.state.loading).toBe(false);
    expect(latestAppSnapshot?.state.communities).toEqual(vendored.communities);
    expect(latestAppSnapshot?.directory).toBeUndefined();
  });

  it('refreshes a mounted index hourly, retains the last good candidates, and restores only that index offline', async () => {
    vi.useFakeTimers();
    try {
      mockDirectoryListFetches({ mu: { address: 'live-music.bso' } });
      renderHarness();
      await flushEffects();

      fetchMock.mockImplementation((url: unknown) =>
        Promise.resolve(isDefaultsUrl(url) ? createFetchResponse(createRemoteDefaults(['mu'])) : createFetchResponse(null, false, 404)),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_600_000);
      });
      expect(latestSnapshot?.addresses).toEqual(['live-music.bso']);
      expect(latestSnapshot?.business.list).toBeNull();
      expect(latestSnapshot?.music.list?.boards[0].address).toBe('live-music.bso');
      expect(getDirectoryCodeForBoardAddress('live-music.bso', latestSnapshot?.directories)).toBe('mu');
      expect(getDirectoryCodeForBoardAddress('bizraelis.bso', latestSnapshot?.directories)).toBeUndefined();
      fetchMock.mockResolvedValue(createFetchResponse({ ...createRemoteDefaults(), updatedAt: 1 }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_600_000);
      });
      expect(latestSnapshot?.addresses).toEqual(['live-music.bso']);

      act(() => root.render(null));
      __resetDirectoriesModuleStateForTests();
      fetchMock.mockRejectedValue(new Error('offline'));
      renderHarness();
      await flushEffects();
      expect(latestSnapshot?.addresses).toEqual(['live-music.bso']);
      expect(Object.keys(expectLatestSnapshot().directoryDefaults.directories)).toEqual(['mu']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('retries only failed candidate files after a minute and keeps the hourly index schedule', async () => {
    vi.useFakeTimers();
    try {
      let ready = false;
      fetchMock.mockImplementation((url: unknown) => {
        if (isDefaultsUrl(url)) return Promise.resolve(createFetchResponse(createRemoteDefaults(['mu', 'newcode'])));
        const code = getDirectoryCodeFromUrl(url);
        return Promise.resolve(code === 'newcode' && !ready ? createFetchResponse(null, false, 404) : createFetchResponse(createRemoteDirectoryList(code)));
      });
      renderHarness();
      await flushEffects();
      expect(latestSnapshot?.addresses).toEqual(['mu-posting.bso']);
      fetchMock.mockClear();
      ready = true;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(fetchMock.mock.calls.map(([url]) => getDirectoryCodeFromUrl(url))).toEqual(['newcode']);
      expect(latestSnapshot?.addresses).toContain('newcode-posting.bso');
      fetchMock.mockClear();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_540_000);
      });
      expect(fetchMock.mock.calls.filter(([url]) => isDefaultsUrl(url))).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('revalidates on return to a visible stale tab and distinguishes a malformed index from an empty one', async () => {
    vi.useFakeTimers();
    try {
      mockDirectoryListFetches();
      renderHarness();
      await flushEffects();
      const first = expectLatestSnapshot();
      const initialRequests = fetchMock.mock.calls.length;
      vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(fetchMock).toHaveBeenCalledTimes(initialRequests);
      fetchMock.mockResolvedValue(createFetchResponse({ directories: { mu: null } }));
      vi.setSystemTime(Date.now() + 3_600_001);
      act(() => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await flushEffects();
      expect(latestSnapshot?.addresses).toEqual(first.addresses);
      expect(latestSnapshot?.state.error?.message).toContain('Invalid directory defaults');
      fetchMock.mockResolvedValue(createFetchResponse(createRemoteDefaults([])));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(latestSnapshot?.addresses).toEqual([]);
      expect(latestSnapshot?.directoryDefaults.directories).toEqual({});

      act(() => root.render(null));
      const beforeUnmount = fetchMock.mock.calls.length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_600_000);
      });
      expect(fetchMock).toHaveBeenCalledTimes(beforeUnmount);
      __resetDirectoriesModuleStateForTests();
      fetchMock.mockRejectedValue(new Error('offline'));
      renderHarness();
      await flushEffects();
      expect(latestSnapshot?.addresses).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      vi.useRealTimers();
    }
  });

  it('keeps the legacy primary board when defaults are corrupt and the separately cached winner disagrees', async () => {
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify({ communities: [{ address: 'stored.bso', title: '/mu/ - Music', directoryCode: 'mu' }] }));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, String(Date.now()));
    localStorage.setItem(LOCALSTORAGE_DEFAULTS_KEY, 'broken');
    localStorage.setItem('5chan-directory-list-cache:mu', JSON.stringify(createRemoteDirectoryList('mu', { address: 'wrong.bso' })));
    fetchMock.mockRejectedValue(new Error('offline'));
    renderHarness();
    await flushEffects();
    expect(latestSnapshot?.addresses).toEqual(['stored.bso']);
    expect(latestSnapshot?.music.list?.boards[0].address).toBe('stored.bso');
    expect(latestSnapshot?.music.error).toBeNull();
    expect(latestSnapshot?.business.error?.message).toBe('offline');
  });

  it('retains the rollback floor through an undated index and retries stale CDN responses after a minute', async () => {
    vi.useFakeTimers();
    try {
      let timestamp: number | undefined = 20;
      let codes = ['mu'];
      fetchMock.mockImplementation((url: unknown) =>
        Promise.resolve(
          createFetchResponse(isDefaultsUrl(url) ? { ...createRemoteDefaults(codes), updatedAt: timestamp } : createRemoteDirectoryList(getDirectoryCodeFromUrl(url))),
        ),
      );
      renderHarness();
      await flushEffects();
      timestamp = undefined;
      codes = ['biz'];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_600_000);
      });
      expect(latestSnapshot?.addresses).toEqual(['biz-posting.bso']);
      act(() => root.render(null));
      __resetDirectoriesModuleStateForTests();
      timestamp = 19;
      codes = ['mu'];
      renderHarness();
      await flushEffects();
      expect(latestSnapshot?.addresses).toEqual(['biz-posting.bso']);
      timestamp = 21;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(latestSnapshot?.addresses).toEqual(['mu-posting.bso']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('accepts a lasting upstream rollback after an hour even across reloads', async () => {
    vi.useFakeTimers();
    try {
      let timestamp = 1_000_000;
      let codes = ['mu'];
      fetchMock.mockImplementation((url: unknown) =>
        Promise.resolve(
          createFetchResponse(isDefaultsUrl(url) ? { ...createRemoteDefaults(codes), updatedAt: timestamp } : createRemoteDirectoryList(getDirectoryCodeFromUrl(url))),
        ),
      );
      renderHarness();
      await flushEffects();
      timestamp = 10;
      codes = ['biz'];
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_600_000);
      });
      expect(latestSnapshot?.addresses).toEqual(['mu-posting.bso']);
      act(() => root.render(null));
      __resetDirectoriesModuleStateForTests();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_540_000);
      });
      renderHarness();
      await flushEffects();
      expect(latestSnapshot?.addresses).toEqual(['mu-posting.bso']);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_000);
      });
      expect(latestSnapshot?.addresses).toEqual(['biz-posting.bso']);
      expect(JSON.parse(localStorage.getItem(LOCALSTORAGE_KEY)!).lastPublishedTimestamp).toBe(10);
    } finally {
      vi.useRealTimers();
    }
  });

  it('refreshes board membership immediately when another tab observes a new publication', async () => {
    let codes = ['mu'];
    fetchMock.mockImplementation((url: unknown) =>
      Promise.resolve(createFetchResponse(isDefaultsUrl(url) ? createRemoteDefaults(codes) : createRemoteDirectoryList(getDirectoryCodeFromUrl(url)))),
    );
    renderHarness();
    await flushEffects();
    codes = ['mu', 'future'];
    const key = '5chan-published-proposal:future';
    localStorage.setItem(key, '1');
    const event = new StorageEvent('storage', { key, newValue: '1' });
    Object.defineProperty(event, 'storageArea', { value: localStorage });
    act(() => {
      window.dispatchEvent(event);
    });
    await flushEffects();
    expect(latestSnapshot?.addresses).toContain('future-posting.bso');
    expect(getBoardProposal('future', expectLatestSnapshot().directories)).toBeUndefined();
  });

  it('remembers a proposal another tab saw published even after an older snapshot overwrites its history', async () => {
    const key = '5chan-published-proposal:future';
    mockDirectoryListFetches();
    renderHarness();
    await flushEffects();
    expect(getBoardProposal('future', expectLatestSnapshot().directories)).toBeDefined();
    const oldSnapshot = localStorage.getItem(LOCALSTORAGE_KEY)!;
    expect(JSON.parse(oldSnapshot).publishedCodes).not.toContain('future');
    localStorage.setItem(key, '1');
    act(() => {
      const event = new StorageEvent('storage', { key, newValue: '1' });
      Object.defineProperty(event, 'storageArea', { value: localStorage });
      window.dispatchEvent(event);
    });
    expect(getBoardProposal('future', expectLatestSnapshot().directories)).toBeUndefined();
    await flushEffects();
    localStorage.setItem(LOCALSTORAGE_KEY, oldSnapshot);
    act(() => root.render(null));
    __resetDirectoriesModuleStateForTests();
    fetchMock.mockRejectedValue(new Error('offline'));
    renderHarness();
    await flushEffects();
    expect(getBoardProposal('future', expectLatestSnapshot().directories)).toBeUndefined();
    expect(latestSnapshot?.addresses).not.toContain('future-posting.bso');
  });

  it('clears invalid recent cache entries and falls back to vendored data when GitHub refresh fails', async () => {
    localStorage.setItem(LOCALSTORAGE_KEY, JSON.stringify({ title: 'broken cache' }));
    localStorage.setItem(LOCALSTORAGE_TIMESTAMP_KEY, String(Date.now()));
    fetchMock.mockRejectedValueOnce(new Error('network down'));

    renderHarness('unknown.bso');
    await flushEffects(8);

    expect(fetchMock).toHaveBeenCalled();
    expect(localStorage.getItem(LOCALSTORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(LOCALSTORAGE_TIMESTAMP_KEY)).toBeNull();
    expect(warnSpy.mock.calls.some((call: ConsoleWarnCall) => String(call[0]).includes('Invalid directories cache format'))).toBe(true);
    expect(warnSpy.mock.calls.some((call: ConsoleWarnCall) => String(call[0]).includes('Failed to fetch directories'))).toBe(true);
    expect(latestSnapshot?.state.loading).toBe(false);
    expect(latestSnapshot?.directories.length).toBeGreaterThan(0);
    expect(latestSnapshot?.addresses.length).toBeGreaterThan(0);
    expect(latestSnapshot?.directory).toBeUndefined();
    expect(latestSnapshot?.metadata).not.toBeNull();
  });
});
