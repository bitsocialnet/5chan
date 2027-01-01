import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useFeedStateString } from '../../../hooks/use-state-string';
import useHomepageIntroductionStore from '../../../stores/use-homepage-introduction-store';
import useStatsProvidersStore from '../../../stores/use-stats-providers-store';
import { getStatsProviderSnapshot } from '../../../lib/stats-provider-snapshot';
import Home from '../home';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  closeDirectoryModalMock: vi.fn(),
  directories: [] as Array<{ address: string; title?: string; directoryCode?: string }>,
  directoryAddresses: [] as string[],
  directoryListCodes: [] as string[],
  directoryListsByCode: {} as Record<string, { boards: Array<{ address: string; score: number; managedByDevs: boolean; addedAt?: number }> }>,
  navigateMock: vi.fn(),
  setStatsScopeMock: vi.fn(),
  statsScope: 'directory' as 'directory' | 'all',
  communities: {} as Record<string, unknown>,
  communityStats: {} as Record<string, { allPostCount?: number; allReplyCount?: number; weekActiveUserCount?: number; state?: string }>,
  feedStateString: 'Downloading boards',
  providerSnapshot: null as unknown,
}));

// The app requests the snapshot once per page load, so every render reads the same promise.
const requests = new Map<unknown, Promise<unknown>>();
const request = (value: unknown) => {
  if (!requests.has(value)) requests.set(value, Promise.resolve(value));
  return requests.get(value);
};

vi.mock('../../../lib/stats-provider-snapshot', () => ({
  getStatsProviderSnapshot: vi.fn(() => request(testState.providerSnapshot)),
}));

vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => createElement('span', { 'data-testid': `trans-${i18nKey}` }, i18nKey),
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useNavigate: () => testState.navigateMock,
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useCommunities: () => ({ communities: testState.communities }),
}));

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => testState.directories,
  useDirectoryAddresses: () => testState.directoryAddresses,
  findDirectoryByAddress: (directories: Array<{ address: string; title?: string; directoryCode?: string }>, address: string | undefined) =>
    directories.find((entry) => entry.address === address || entry.directoryCode === address || entry.title === address),
}));

vi.mock('../../../hooks/use-directory-list', async () => {
  const actual = await vi.importActual<typeof import('../../../hooks/use-directory-list')>('../../../hooks/use-directory-list');
  return {
    ...actual,
    useDirectoryLists: (directoryCodes: string[] | undefined) => {
      testState.directoryListCodes = directoryCodes ?? [];
      return {
        listsByCode: testState.directoryListsByCode,
        loadingByCode: {},
        errorsByCode: {},
      };
    },
  };
});

vi.mock('../../../hooks/use-communities-stats', () => ({
  CommunityStatsCollector: ({ communityAddress }: { communityAddress: string }) =>
    createElement('div', { 'data-testid': 'stats-collector', 'data-address': communityAddress }),
  CommunityStatsMetadataLoader: ({ communityAddresses }: { communityAddresses: string[] }) =>
    createElement('div', { 'data-testid': 'stats-metadata-loader', 'data-addresses': communityAddresses.join(',') }),
  useCommunitiesStatsStore: (selector: (state: { communityStats: typeof testState.communityStats }) => unknown) => selector({ communityStats: testState.communityStats }),
}));

vi.mock('../../../stores/use-homepage-stats-options-store', () => ({
  default: (selector: (state: { statsScope: typeof testState.statsScope; setStatsScope: typeof testState.setStatsScopeMock }) => unknown) =>
    selector({
      statsScope: testState.statsScope,
      setStatsScope: testState.setStatsScopeMock,
    }),
}));

vi.mock('../../../hooks/use-state-string', () => ({
  useFeedStateString: vi.fn(() => testState.feedStateString),
}));

vi.mock('../../../components/loading-ellipsis', () => ({
  default: ({ string }: { string: string }) => createElement('span', { 'data-testid': 'loading-ellipsis' }, string),
}));

vi.mock('../../../components/tooltip', () => ({
  default: ({ content, children }: { content: React.ReactNode; children: React.ReactNode }) =>
    createElement('span', { 'data-testid': 'tooltip', 'data-content': typeof content === 'string' ? content : undefined }, children),
}));

vi.mock('../../../stores/use-directory-modal-store', () => ({
  default: () => ({
    closeDirectoryModal: testState.closeDirectoryModalMock,
  }),
}));

vi.mock('../boards-list', () => ({
  default: ({ multisub }: { multisub: unknown[] }) => createElement('div', { 'data-testid': 'boards-list' }, `boards:${multisub.length}`),
}));

vi.mock('../popular-threads-box', () => ({
  default: ({ directories, directoryAddresses }: { directories: unknown[]; directoryAddresses: string[] }) =>
    createElement('div', { 'data-testid': 'popular-threads-box' }, `popular:${directories.length}:${directoryAddresses.length}`),
}));

vi.mock('../../../components/site-legal-meta', () => ({
  default: () => createElement('div', { 'data-testid': 'site-legal-meta' }, 'site-legal-meta'),
}));

let container: HTMLDivElement;
let root: Root;

const renderHome = async () => {
  await act(async () => {
    root.render(createElement(MemoryRouter, {}, createElement(Home)));
  });
};

describe('Home', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requests.clear();
    useHomepageIntroductionStore.getState().setShowIntroduction(true);
    document.title = 'before';
    testState.closeDirectoryModalMock.mockReset();
    testState.navigateMock.mockReset();
    testState.directories = [
      { address: 'music-posting.bso', title: '/mu/ - Music', directoryCode: 'mu' },
      { address: 'tech-posting.bso', title: '/g/ - Technology', directoryCode: 'g' },
    ];
    testState.directoryAddresses = ['music-posting.bso', 'tech-posting.bso'];
    testState.directoryListCodes = [];
    testState.directoryListsByCode = {};
    testState.communities = {
      'music-posting.bso': { address: 'music-posting.bso' },
      'tech-posting.bso': { address: 'tech-posting.bso' },
    };
    testState.communityStats = {
      'music-posting.bso': { allPostCount: 5, allReplyCount: 3, weekActiveUserCount: 2 },
      'tech-posting.bso': { allPostCount: 7, allReplyCount: 4, weekActiveUserCount: 5 },
    };
    testState.feedStateString = 'Downloading boards';
    testState.providerSnapshot = null;
    useStatsProvidersStore.setState({ usePureP2PStats: false });
    testState.statsScope = 'directory';
    testState.setStatsScopeMock.mockImplementation((value: 'directory' | 'all') => {
      testState.statsScope = value;
    });

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    localStorage.removeItem('homepage-introduction');
  });

  it('keeps the introduction dismissed after returning home and restores it when the preference changes', async () => {
    await renderHome();
    expect(container.textContent).toContain('what_is_5chan');

    const closeButton = container.querySelector<HTMLButtonElement>('button[aria-label="close"]');
    expect(closeButton).not.toBeNull();
    act(() => closeButton!.click());

    expect(container.textContent).not.toContain('what_is_5chan');
    expect(container.querySelector('[data-testid="boards-list"]')).not.toBeNull();
    expect(JSON.parse(localStorage.getItem('homepage-introduction')!).state.showIntroduction).toBe(false);

    act(() => root.render(null));
    await renderHome();
    expect(container.textContent).not.toContain('what_is_5chan');

    act(() => useHomepageIntroductionStore.getState().setShowIntroduction(true));
    expect(container.textContent).toContain('what_is_5chan');
    expect(container.querySelector('button[aria-label="close"]')).not.toBeNull();
  });

  it('installs the web app with whatever the browser supports, or explains how to', async () => {
    const alertMock = vi.spyOn(window, 'alert').mockImplementation(() => {});
    await renderHome();
    const clickInstall = () =>
      act(async () => {
        Array.from(container.querySelectorAll('button'))
          .find((button) => button.textContent === 'install_web_app')!
          .click();
      });

    await clickInstall();
    expect(alertMock).toHaveBeenCalledWith('install_web_app_manually');
    alertMock.mockClear();

    const prompt = vi.fn(() => Promise.resolve());
    const offer = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
    window.dispatchEvent(offer);
    await clickInstall();
    expect(offer.defaultPrevented).toBe(true);
    expect(prompt).toHaveBeenCalledTimes(1);

    const install = vi.fn(() => Promise.reject(new DOMException('dismissed', 'AbortError')));
    Object.defineProperty(navigator, 'install', { configurable: true, value: install });
    await clickInstall();
    Reflect.deleteProperty(navigator, 'install');
    expect(install).toHaveBeenCalledTimes(1);
    expect(alertMock).not.toHaveBeenCalled();
    alertMock.mockRestore();
  });

  it('renders the home view chrome, child sections, collectors, and aggregated stats', async () => {
    await renderHome();

    // Nothing is loading, so the loading indicator/ellipsis never mount and the live client-state
    // subscription is never opened. Stats previously subscribed with an empty list regardless.
    expect(vi.mocked(useFeedStateString)).not.toHaveBeenCalled();
    expect(document.title).toBe('5chan');
    expect(container.querySelector('[data-testid="boards-list"]')?.textContent).toBe('boards:2');
    expect(container.querySelector('[data-testid="popular-threads-box"]')?.textContent).toBe('popular:2:2');
    expect(container.querySelector('[data-testid="stats-metadata-loader"]')?.getAttribute('data-addresses')).toBe('music-posting.bso,tech-posting.bso');
    expect(container.querySelectorAll('[data-testid="stats-collector"]')).toHaveLength(2);
    expect(testState.directoryListCodes).toEqual([]);
    expect(container.textContent).toContain('stats');
    expect(container.textContent).not.toContain('loaded 2/2 boards p2p');
    expect(container.querySelector('.yellowOfflineIcon')).toBeNull();
    expect(container.querySelectorAll('[data-testid="loading-ellipsis"]')).toHaveLength(0);
    expect(container.textContent).toContain('total_posts 19');
    expect(container.textContent).toContain('current_users 7');
    expect(container.textContent).toContain('boards_loaded 2');
    expect(container.querySelector('[data-testid="site-legal-meta"]')?.textContent).toBe('site-legal-meta');
    expect(container.querySelector<HTMLAnchorElement>('a[href="/pass"]')?.textContent).toBe('support_5chan');
  });

  it('shows the stats state string while no board stats have loaded yet', async () => {
    testState.communityStats = {};

    await renderHome();

    expect(vi.mocked(useFeedStateString)).toHaveBeenCalledWith(['music-posting.bso', 'tech-posting.bso']);
    expect(container.querySelector('.yellowOfflineIcon')).not.toBeNull();
    expect(container.querySelector('[data-testid="tooltip"]')?.getAttribute('data-content')).toBe('Downloading boards');
    expect(container.querySelector('[data-testid="loading-ellipsis"]')?.textContent).toBe('Downloading boards');
    expect(container.textContent).not.toContain('total_posts');
    expect(container.textContent).not.toContain('boards_loaded');
  });

  it('shows partial stats while some boards are still loading', async () => {
    testState.communityStats = {
      'music-posting.bso': { allPostCount: 5, weekActiveUserCount: 2 },
    };

    await renderHome();

    expect(vi.mocked(useFeedStateString)).toHaveBeenCalledWith(['music-posting.bso', 'tech-posting.bso']);
    expect(container.querySelector('.yellowOfflineIcon')).not.toBeNull();
    expect(container.querySelector('[data-testid="tooltip"]')?.getAttribute('data-content')).toBe('Downloading boards');
    expect(container.querySelectorAll('[data-testid="loading-ellipsis"]')).toHaveLength(0);
    expect(container.textContent).not.toContain('loaded 1/2 boards p2p');
    expect(container.textContent).toContain('total_posts 5');
    expect(container.textContent).toContain('current_users 2');
    expect(container.textContent).toContain('boards_loaded 1');
  });

  it('loads every listed board when the slow stats scope is selected', async () => {
    testState.statsScope = 'all';
    testState.directories = [
      { address: 'business-and-finance.bso', title: '/biz/ - Business & Finance', directoryCode: 'biz' },
      { address: 'tech-posting.bso', title: '/g/ - Technology', directoryCode: 'g' },
    ];
    testState.directoryAddresses = ['business-and-finance.bso', 'tech-posting.bso'];
    testState.directoryListsByCode = {
      biz: {
        boards: [
          { address: 'business-and-finance.bso', score: 100, managedByDevs: true },
          { address: 'backup-business.bso', score: 10, managedByDevs: false },
        ],
      },
    };
    testState.communityStats = {
      'backup-business.bso': { allPostCount: 11, allReplyCount: 13, weekActiveUserCount: 3 },
      'tech-posting.bso': { allPostCount: 7, allReplyCount: 2, weekActiveUserCount: 4 },
    };

    await renderHome();

    const collectorAddresses = Array.from(container.querySelectorAll('[data-testid="stats-collector"]')).map((collector) => collector.getAttribute('data-address'));
    expect(testState.directoryListCodes).toEqual(['biz', 'g']);
    expect(collectorAddresses).toEqual(['business-and-finance.bso', 'backup-business.bso', 'tech-posting.bso']);
    expect(vi.mocked(useFeedStateString)).toHaveBeenCalledWith(['business-and-finance.bso', 'backup-business.bso', 'tech-posting.bso']);
    expect(container.querySelector('.yellowOfflineIcon')).not.toBeNull();
    expect(container.querySelectorAll('[data-testid="loading-ellipsis"]')).toHaveLength(0);
    expect(container.textContent).not.toContain('loaded 2/3 boards p2p');
    expect(container.textContent).toContain('total_posts 33');
    expect(container.textContent).toContain('current_users 7');
    expect(container.textContent).toContain('boards_loaded 2');
  });

  it('shows zero totals after every directory has loaded zero-count stats', async () => {
    testState.communityStats = {
      'music-posting.bso': { allPostCount: 0, weekActiveUserCount: 0 },
      'tech-posting.bso': { allPostCount: 0, weekActiveUserCount: 0 },
    };

    await renderHome();

    expect(container.querySelectorAll('[data-testid="loading-ellipsis"]')).toHaveLength(0);
    expect(container.querySelector('.yellowOfflineIcon')).toBeNull();
    expect(container.textContent).not.toContain('loaded 2/2 boards p2p');
    expect(container.textContent).toContain('total_posts 0');
    expect(container.textContent).toContain('current_users 0');
    expect(container.textContent).toContain('boards_loaded 2');
  });

  it('does not keep aggregate stats loading after a directory stats fetch fails', async () => {
    testState.communityStats = {
      'music-posting.bso': { allPostCount: 5, weekActiveUserCount: 2 },
      'tech-posting.bso': { state: 'failed' },
    };

    await renderHome();

    expect(container.querySelectorAll('[data-testid="loading-ellipsis"]')).toHaveLength(0);
    expect(container.querySelector('.yellowOfflineIcon')).toBeNull();
    expect(container.textContent).not.toContain('loaded 2/2 boards p2p');
    expect(container.textContent).toContain('total_posts 5');
    expect(container.textContent).toContain('current_users 2');
    expect(container.textContent).toContain('boards_loaded 2');
  });

  it('switches the stats scope from the options menu', async () => {
    await renderHome();

    const optionsButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'options ▼');
    expect(optionsButton).toBeTruthy();

    act(() => {
      optionsButton?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    const option = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'stats_scope_all_listed_boards_p2p');
    expect(option).toBeTruthy();

    act(() => {
      option?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    expect(testState.setStatsScopeMock).toHaveBeenCalledWith('all');
  });

  it('leaves load speed out of the scope options when a stats provider reports the stats', async () => {
    testState.providerSnapshot = {
      boards: new Map([['music-posting.bso', { stats: { allPostCount: 1, allReplyCount: 0, weekActiveUserCount: 1 }, threads: [] }]]),
      generatedAt: 1,
      providerId: 'stats-bitsocial-net',
    };
    await renderHome();

    const optionsButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'options ▼');
    act(() => {
      optionsButton?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });

    const optionLabels = Array.from(container.querySelectorAll('button')).map((button) => button.textContent);
    expect(optionLabels).toContain('stats_scope_directory_boards');
    expect(optionLabels).toContain('stats_scope_all_listed_boards');
    expect(optionLabels).not.toContain('stats_scope_all_listed_boards_p2p');
  });

  it('shows provider-reported stats without collecting them over P2P', async () => {
    testState.providerSnapshot = {
      boards: new Map([
        ['music-posting.bso', { stats: { allPostCount: 10, allReplyCount: 20, weekActiveUserCount: 3 }, threads: [] }],
        ['tech-posting.bso', { stats: null, threads: [] }],
        ['unlisted.bso', { stats: { allPostCount: 99, allReplyCount: 0, weekActiveUserCount: 9 }, threads: [] }],
      ]),
      generatedAt: 1,
      providerId: 'stats-bitsocial-net',
    };

    await renderHome();

    expect(container.textContent).toContain('total_posts 30');
    expect(container.textContent).toContain('current_users 3');
    expect(container.textContent).toContain('boards_loaded 1');
    expect(container.querySelector('.yellowOfflineIcon')).toBeNull();
    expect(container.querySelector('[data-testid="stats-metadata-loader"]')).toBeNull();
    expect(container.querySelectorAll('[data-testid="stats-collector"]')).toHaveLength(0);
    expect(container.querySelector('h2[title="stats_reported_by"]')).not.toBeNull();
    // The Stats box reads the provider's stats, which leave out the threads.
    expect(vi.mocked(getStatsProviderSnapshot)).toHaveBeenCalledWith('stats');
  });

  it('collects stats over P2P when the provider reports none for these boards', async () => {
    testState.providerSnapshot = { boards: new Map(), generatedAt: 1, providerId: 'stats-bitsocial-net' };

    await renderHome();

    expect(container.querySelectorAll('[data-testid="stats-collector"]')).toHaveLength(2);
  });

  it('does not contact a stats provider in pure P2P mode', async () => {
    useStatsProvidersStore.setState({ usePureP2PStats: true });

    await renderHome();

    expect(vi.mocked(getStatsProviderSnapshot)).not.toHaveBeenCalled();
    expect(container.querySelectorAll('[data-testid="stats-collector"]')).toHaveLength(2);
  });

  it('searches a board address instead of opening the board, so the results page can list it', async () => {
    await renderHome();

    const input = container.querySelector<HTMLInputElement>('input[type="text"]');
    const form = container.querySelector('form');
    expect(input).toBeTruthy();
    expect(form).toBeTruthy();

    await act(async () => {
      if (input) {
        input.value = 'music-posting.bso';
      }
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(testState.navigateMock).toHaveBeenCalledWith('/search?q=music-posting.bso');
  });

  it('navigates ordinary search terms to the archive search route', async () => {
    await renderHome();

    const input = container.querySelector<HTMLInputElement>('input[type="text"]');
    const form = container.querySelector('form');
    await act(async () => {
      if (input) input.value = 'old internet culture';
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(testState.navigateMock).toHaveBeenCalledWith('/search?q=old+internet+culture');
  });

  it('does nothing when the search form is submitted empty', async () => {
    await renderHome();

    const input = container.querySelector<HTMLInputElement>('input[type="text"]');
    const form = container.querySelector('form');
    await act(async () => {
      if (input) input.value = '   ';
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });

    expect(testState.navigateMock).not.toHaveBeenCalled();
  });

  it('closes the directory modal when the home view unmounts', async () => {
    await renderHome();
    expect(testState.closeDirectoryModalMock).not.toHaveBeenCalled();

    act(() => root.unmount());

    expect(testState.closeDirectoryModalMock).toHaveBeenCalledTimes(1);

    root = createRoot(container);
  });
});
