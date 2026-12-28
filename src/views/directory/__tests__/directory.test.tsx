import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommunitySyncState } from '@bitsocial/bitsocial-react-hooks';
import Directory from '../directory';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const testState = vi.hoisted(() => ({
  boardIdentifier: 'a' as string | undefined,
  communities: {} as Record<
    string,
    {
      address: string;
      name?: string;
      state?: string;
      syncState?: CommunitySyncState;
      hasCachedData?: boolean;
      updatedAt?: number;
      features?: Record<string, unknown>;
      challenges?: Array<Record<string, unknown>>;
      rules?: string[];
    }
  >,
  communityIdentifierRequests: [] as Array<string | undefined>,
  /** The keys the published lists give for a name. */
  listedKeys: {} as Record<string, string>,
  /** The communities the page asked the network for, not only the cache. */
  loadedCommunities: [] as string[],
  accountId: 'account-a',
  directoryListLoading: false,
  pendingVerification: undefined as Promise<void> | undefined,
  directoryFeatures: undefined as Record<string, unknown> | undefined,
  isMobile: false,
  directoryBoards: [
    {
      address: 'anime-and-manga.bso',
      score: 12,
    },
  ] as Array<{ address: string; publicKey?: string; score: number }>,
  directories: [
    {
      address: 'anime-and-manga.bso',
      directoryCode: 'a',
      title: '/a/ - Anime & Manga',
    },
  ],
  offlineHookRequests: [] as Array<{ address?: string; communityAddressHint?: string }>,
  offlineHookValue: {
    isOffline: false,
    isOnlineStatusLoading: false,
    offlineIconClass: '',
    offlineTitle: false as string | false,
  },
  offlineStates: {} as Record<string, { state?: string; updatedAt?: number }>,
  nowSeconds: 1_704_067_210,
  voteTally: { state: 'unavailable', reason: 'no-voter' } as Record<string, unknown>,
  directoryVote: {
    votedCommunity: undefined as { name?: string; publicKey: string } | undefined,
    pendingVote: undefined as { source: 'row'; key: string } | { source: 'form' } | undefined,
    toggleVote: (() => Promise.resolve({ status: 'voted' })) as (target: { name?: string; publicKey: string }, key?: string) => Promise<Record<string, unknown>>,
    voteForAddress: (() => Promise.resolve({ status: 'voted' })) as (address: string, pending?: unknown) => Promise<Record<string, unknown>>,
    submitBoard: (() => Promise.resolve({ status: 'voted' })) as (address: string, requirements: unknown) => Promise<Record<string, unknown>>,
  },
}));

vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => createElement(React.Fragment, null, i18nKey),
  useTranslation: (namespace?: string) => {
    if (namespace === 'verification' && testState.pendingVerification) throw testState.pendingVerification;
    return {
      t: (key: string, values?: Record<string, unknown>) => {
        if (key === 'directory_status_online') return 'online';
        if (key === 'directory_status_offline') return 'offline';
        if (key === 'directory_heading') return `${values?.boardIdentifier} directory`;
        if (key === 'directory_submit_board') return 'Submit Your Board';
        if (key === 'view') return 'View';
        return key;
      },
    };
  },
}));

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useParams: () => ({
      boardIdentifier: testState.boardIdentifier,
    }),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ id: testState.accountId }),
  useCommunity: (options?: { community?: { name?: string; publicKey?: string }; onlyIfCached?: boolean }) => {
    const communityAddress = options?.community?.name ?? options?.community?.publicKey;
    if (communityAddress && !options?.onlyIfCached) testState.loadedCommunities.push(communityAddress);
    return communityAddress ? testState.communities[communityAddress] : undefined;
  },
}));

vi.mock('../../../components/board-buttons/board-buttons', () => ({
  BracketedCatalogButton: () => createElement('span', null, '[', createElement('a', null, 'catalog'), ']'),
  BottomButton: () => createElement('button', { type: 'button' }, 'bottom'),
  CatalogButton: () => createElement('a', null, 'catalog'),
  ReturnButton: () => createElement('a', null, 'return'),
  TopButton: () => createElement('button', { type: 'button' }, 'top'),
}));

vi.mock('../../../components/footer/footer', () => ({
  PageFooterDesktop: ({ firstRow, styleRow }: { firstRow: React.ReactNode; styleRow: React.ReactNode }) =>
    createElement('footer', { 'data-testid': 'desktop-footer' }, firstRow, styleRow),
  PageFooterMobile: ({ children }: { children: React.ReactNode }) => createElement('footer', { 'data-testid': 'mobile-footer' }, children),
  ThreadFooterStyleRow: () => createElement('div', null, 'style'),
}));

vi.mock('../../../components/loading-ellipsis/loading-ellipsis', () => ({
  default: ({ string }: { string: string }) => createElement('span', null, string),
}));

vi.mock('../../../components/tooltip/tooltip', () => ({
  default: ({ content, children }: { content: React.ReactNode; children: React.ReactNode }) =>
    createElement('span', { title: typeof content === 'string' ? content : undefined }, children),
}));

const directoryDefaults: { directories: Record<string, { rules?: string[] }> } = { directories: {} };

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => testState.directories,
  useDirectoryDefaults: () => directoryDefaults,
}));

vi.mock('../../../hooks/use-directory-list', async () => {
  const actual = await vi.importActual<typeof import('../../../hooks/use-directory-list')>('../../../hooks/use-directory-list');
  return {
    ...actual,
    useDirectoryList: () => ({
      list: {
        directoryCode: testState.boardIdentifier,
        title: '/a/ - Anime & Manga',
        features: testState.directoryFeatures,
        boards: testState.directoryBoards,
      },
      loading: testState.directoryListLoading,
      error: null,
    }),
  };
});

vi.mock('../../../hooks/use-resolved-community-address', () => ({
  useResolvedCommunityAddress: () => undefined,
}));

vi.mock('../../../hooks/use-community-identifiers', () => ({
  useCommunityIdentifier: (address?: string) => {
    testState.communityIdentifierRequests.push(address);
    return address ? { name: address, publicKey: testState.listedKeys[address] } : undefined;
  },
}));

vi.mock('../../../hooks/use-is-community-offline', () => ({
  default: (community?: { address?: string }, communityAddressHint?: string) => {
    testState.offlineHookRequests.push({ address: community?.address, communityAddressHint });
    return testState.offlineHookValue;
  },
}));

vi.mock('../../../hooks/use-is-mobile', () => ({
  default: () => testState.isMobile,
}));

vi.mock('../../../hooks/use-now-seconds', () => ({
  useNowSeconds: () => testState.nowSeconds,
}));

vi.mock('../../../hooks/use-vote-tally', () => ({
  useVoteTally: () => testState.voteTally,
}));

vi.mock('../../../hooks/use-directory-vote', () => ({
  useDirectoryVote: () => testState.directoryVote,
}));

vi.mock('../../../stores/use-community-offline-store', () => ({
  default: <T,>(selector: (state: { communityOfflineState: typeof testState.offlineStates }) => T) =>
    selector({
      communityOfflineState: testState.offlineStates,
    }),
}));

vi.mock('../../../stores/use-special-theme-store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../stores/use-special-theme-store')>()),
  shouldShowSnow: () => false,
}));

let container: HTMLDivElement;
let originalAlert: typeof window.alert;
let root: Root;

const renderDirectory = async (initialEntry = '/a/directory') => {
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: [initialEntry] }, createElement(Directory)));
  });
};

const createDirectoryBoard = (address: string, score = 12) => ({
  address,
  score,
});

const createCommunity = (address: string, updatedAt = testState.nowSeconds - 60) => ({
  address,
  name: address,
  state: 'succeeded',
  syncState: 'succeeded' as const,
  hasCachedData: true,
  updatedAt,
  challenges: [{ pendingApproval: true }],
});

const getDirectoryRow = (address = 'anime-and-manga.bso') => Array.from(container.querySelectorAll('tbody tr')).find((row) => row.textContent?.includes(address));
const openVerification = async (row: Element) => {
  const details = row.querySelector('details')!;
  await act(async () => {
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
  });
  return details;
};
const getSubmitBoardButtons = () => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter((button) => button.textContent === 'Submit Your Board');
const getSubmitBoardInput = () => container.querySelector<HTMLInputElement>('#directory-submit-board');

const typeIntoInput = (input: HTMLInputElement, value: string) => {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setValue.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

describe('Directory', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    testState.boardIdentifier = 'a';
    testState.communities = {
      'anime-and-manga.bso': {
        address: 'anime-and-manga.bso',
        name: 'anime-and-manga.bso',
        state: 'succeeded',
        syncState: 'succeeded',
        hasCachedData: true,
        updatedAt: testState.nowSeconds - 60,
        challenges: [{ pendingApproval: true }],
      },
    };
    testState.communityIdentifierRequests = [];
    testState.listedKeys = {};
    testState.directoryListLoading = false;
    testState.loadedCommunities = [];
    testState.accountId = 'account-a';
    testState.directoryFeatures = undefined;
    directoryDefaults.directories = {};
    testState.isMobile = false;
    testState.directoryBoards = [createDirectoryBoard('anime-and-manga.bso')];
    testState.directories = [
      {
        address: 'anime-and-manga.bso',
        directoryCode: 'a',
        title: '/a/ - Anime & Manga',
      },
    ];
    testState.offlineHookRequests = [];
    testState.offlineHookValue = {
      isOffline: false,
      isOnlineStatusLoading: false,
      offlineIconClass: '',
      offlineTitle: false,
    };
    testState.offlineStates = {};
    testState.nowSeconds = 1_704_067_210;
    testState.voteTally = { state: 'unavailable', reason: 'no-voter' };
    testState.directoryVote = {
      votedCommunity: undefined,
      pendingVote: undefined,
      toggleVote: vi.fn(() => Promise.resolve({ status: 'voted' })),
      voteForAddress: vi.fn(() => Promise.resolve({ status: 'voted' })),
      submitBoard: vi.fn(() => Promise.resolve({ status: 'voted' })),
    };
    originalAlert = window.alert;
    window.alert = vi.fn();

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    window.alert = originalAlert;
    container.remove();
  });

  it('drops the owner column and View action on mobile, linking the board address instead', async () => {
    testState.isMobile = true;
    await renderDirectory();

    const headers = Array.from(container.querySelectorAll('thead th')).map((header) => header.textContent?.trim());
    expect(headers).toEqual(['No.', 'directory_board', 'directory_status', 'directory_score', 'directory_vote']);
    const cells = Array.from(getDirectoryRow()?.querySelectorAll('td') ?? []).map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells).toEqual(['1', 'anime-and-manga.bsoverification (1)', 'online', '12', '[+1]']);
    expect(getDirectoryRow()?.querySelector('summary')?.textContent).toBe('verification (1)');
    expect(getDirectoryRow()?.querySelector('td:nth-child(2) a')?.getAttribute('href')).toBe('/anime-and-manga.bso');
  });

  it('shows online status for a listed board after loading its community', async () => {
    await renderDirectory();

    expect(container.querySelector('#top')?.getAttribute('data-pubsub-vote-tally-state')).toBe('unavailable');
    const cells = Array.from(getDirectoryRow()?.querySelectorAll('td') ?? []).map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells.slice(0, 5)).toEqual(['1', 'anime-and-manga.bsoverification (1)', 'directory_owner_anonymous', 'online', '12']);
    expect(cells[5]).toContain('+1');
    expect(cells[5]).not.toContain('-1');
    expect(cells[5]).toContain('View');
    expect(getDirectoryRow()?.querySelector('td:nth-child(2) a')).toBeNull();
    expect(getDirectoryRow()?.querySelector('td:nth-child(2) span')).toBeNull();
    expect(testState.communityIdentifierRequests).toContain('anime-and-manga.bso');
    expect(testState.offlineHookRequests).toContainEqual({
      address: 'anime-and-manga.bso',
      communityAddressHint: 'anime-and-manga.bso',
    });
  });

  it('reveals the submit form from one button below the list and focuses it', async () => {
    await renderDirectory();

    const submitButtons = getSubmitBoardButtons();
    expect(submitButtons).toHaveLength(1);
    expect(submitButtons[0].compareDocumentPosition(container.querySelector('table')!)).toBe(Node.DOCUMENT_POSITION_PRECEDING);
    expect(container.querySelector('a[href*="github.com"]')).toBeNull();
    expect(getSubmitBoardInput()).toBeNull();

    await act(async () => submitButtons[0].click());

    expect(getSubmitBoardButtons()).toHaveLength(0);
    expect(document.activeElement).toBe(getSubmitBoardInput());
  });

  it('opens the submit form with the address a link brings, as the create board dialog sends it', async () => {
    await renderDirectory('/a/directory?submit=new-board.bso');

    expect(getSubmitBoardInput()?.value).toBe('new-board.bso');
    expect(getSubmitBoardButtons()).toHaveLength(0);
  });

  it('submits a typed board address as a vote checked against the directory requirements and clears the form', async () => {
    testState.directoryFeatures = { pseudonymityMode: 'per-reply', safeForWork: true, requirePostLinkIsMedia: true, postsPerPage: 15 };
    await renderDirectory();
    await act(async () => getSubmitBoardButtons()[0].click());

    const input = getSubmitBoardInput()!;
    await act(async () => typeIntoInput(input, 'new-board.bso'));
    await act(async () => {
      input.form!.requestSubmit();
    });

    expect(testState.directoryVote.submitBoard).toHaveBeenCalledWith('new-board.bso', [
      { type: 'pseudonymityMode', mode: 'per-reply' },
      { type: 'safeForWork', safeForWork: true },
      { type: 'requirePostLinkIsMedia' },
      { type: 'noGallery' },
      { type: 'pendingApproval' },
    ]);
    expect(testState.directoryVote.voteForAddress).not.toHaveBeenCalled();
    expect(input.value).toBe('');
  });

  it('lists the directory requirements with their record settings once the submit form opens', async () => {
    testState.directoryFeatures = { pseudonymityMode: 'per-post', safeForWork: false };
    await renderDirectory();

    expect(container.textContent).not.toContain('directory_requirements_title');

    await act(async () => getSubmitBoardButtons()[0].click());

    const items = Array.from(container.querySelectorAll('li')).map((item) => item.textContent);
    expect(items).toEqual([
      'directory_requirement_ids_per_thread (features.pseudonymityMode: per-post)',
      'directory_requirement_nsfw (features.safeForWork: false)',
      'directory_requirement_no_galleries (features.maxPostGalleryItems, features.maxReplyGalleryItems: 0)',
      'directory_requirement_mod_queue (challenges[].pendingApproval: true)',
    ]);
    expect(container.textContent).toContain('directory_requirements_footnote');
  });

  it('lists the raw directory rules a hosting board must copy, markdown included', async () => {
    directoryDefaults.directories = { a: { rules: ['Read [this](/faq#spoiler).', '*Keep it civil!*'] } };
    await renderDirectory();
    await act(async () => getSubmitBoardButtons()[0].click());

    const rulesItem = Array.from(container.querySelectorAll('li')).find((item) => item.textContent?.startsWith('directory_requirement_rules'));
    expect(rulesItem?.querySelector('code')?.textContent).toBe('rules[0..1]');
    expect(Array.from(rulesItem?.querySelectorAll('ol li') ?? []).map((item) => item.textContent)).toEqual(['Read [this](/faq#spoiler).', '*Keep it civil!*']);
  });

  it('keeps a submitted board that misses requirements in the form and names what is missing', async () => {
    testState.directoryVote.submitBoard = vi.fn(() =>
      Promise.resolve({ status: 'board-ineligible', unmet: [{ type: 'requirePostLinkIsMedia' }, { type: 'pendingApproval' }] }),
    );
    await renderDirectory();
    await act(async () => getSubmitBoardButtons()[0].click());

    const input = getSubmitBoardInput()!;
    await act(async () => typeIntoInput(input, 'new-board.bso'));
    await act(async () => {
      input.form!.requestSubmit();
    });

    expect(container.querySelector('[role="status"]')?.textContent).toBe('directory_vote_board_ineligible');
    expect(input.value).toBe('new-board.bso');
  });

  it('marks an online listed board whose record misses a requirement as ineligible', async () => {
    testState.directoryFeatures = { pseudonymityMode: 'per-reply' };
    testState.communities['anime-and-manga.bso'] = { ...createCommunity('anime-and-manga.bso'), features: { pseudonymityMode: 'per-author' } };

    await renderDirectory();

    const statusCell = getDirectoryRow()?.querySelectorAll('td')[3];
    expect(statusCell?.textContent).toContain('directory_status_ineligible');
    expect(statusCell?.querySelector('button')?.getAttribute('aria-label')).toBe('directory_status_ineligible_reason');
  });

  it('marks an online listed board as ineligible unless it lists the directory rules first', async () => {
    directoryDefaults.directories = { a: { rules: ['Stay on topic.', 'No bots or AI posters.'] } };
    testState.communities['anime-and-manga.bso'] = { ...createCommunity('anime-and-manga.bso'), rules: ['Stay on topic.', 'No bots or AI posters.', 'Board rule.'] };
    testState.communities['reordered.bso'] = { ...createCommunity('reordered.bso'), rules: ['No bots or AI posters.', 'Stay on topic.'] };
    testState.directoryBoards = [createDirectoryBoard('anime-and-manga.bso'), createDirectoryBoard('reordered.bso', 11)];

    await renderDirectory();

    expect(getDirectoryRow('anime-and-manga.bso')?.querySelectorAll('td')[3]?.textContent).toContain('online');
    expect(getDirectoryRow('reordered.bso')?.querySelectorAll('td')[3]?.textContent).toContain('directory_status_ineligible');
  });

  it('toggles a listed board vote by public key and shows the unvote action for the current vote', async () => {
    testState.directoryBoards = [
      { address: 'voted.bso', publicKey: '12D3KooWVoted', score: 1 },
      { address: 'other.bso', publicKey: '12D3KooWOther', score: 1 },
    ];
    testState.directoryVote.votedCommunity = { name: 'voted.bso', publicKey: '12D3KooWVoted' };

    await renderDirectory();

    const votedButton = getDirectoryRow('voted.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!;
    const otherButton = getDirectoryRow('other.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!;
    expect(votedButton.textContent).toBe('directory_unvote');
    expect(votedButton.getAttribute('aria-pressed')).toBe('true');
    expect(otherButton.textContent).toBe('+1');

    await act(async () => otherButton.click());
    expect(testState.directoryVote.toggleVote).toHaveBeenCalledWith({ name: 'other.bso', publicKey: '12D3KooWOther' });
  });

  it('resolves a listed board without a public key instead of rejecting its vote', async () => {
    testState.directoryBoards = [{ address: 'keyless.bso', score: 1 }];

    await renderDirectory();
    await act(async () => getDirectoryRow('keyless.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!.click());

    expect(testState.directoryVote.voteForAddress).toHaveBeenCalledWith('keyless.bso', { source: 'row', key: 'keyless.bso' });
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  it('withdraws the vote on a keyless listed board matched by name', async () => {
    testState.directoryBoards = [{ address: 'keyless.bso', score: 1 }];
    testState.directoryVote.votedCommunity = { name: 'keyless.bso', publicKey: '12D3KooWKeyless' };

    await renderDirectory();
    const button = getDirectoryRow('keyless.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!;
    expect(button.textContent).toBe('directory_unvote');
    await act(async () => button.click());

    // The row is keyed by its address, so that is the one to mark busy.
    expect(testState.directoryVote.toggleVote).toHaveBeenCalledWith({ name: 'keyless.bso', publicKey: '12D3KooWKeyless' }, 'keyless.bso');
  });

  it('shows the vote on a board listed by its key alone', async () => {
    testState.directoryBoards = [{ address: '12D3KooWKeyOnly', score: 1 }];
    testState.directoryVote.votedCommunity = { publicKey: '12D3KooWKeyOnly' };

    await renderDirectory();

    expect(getDirectoryRow('12D3KooWKeyOnly')!.querySelector('td:nth-child(6) button')!.textContent).toBe('directory_unvote');
  });

  it('takes no vote before the contest is joined, because the standing vote cannot be shown yet', async () => {
    testState.directoryBoards = [{ address: 'board.bso', publicKey: '12D3KooWBoard', score: 1 }];
    const criteria = { bucketChainId: 1, contestId: '5chan-dir-a-vote-1' };
    const isDisabled = () => getDirectoryRow('board.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!.disabled;

    testState.voteTally = { state: 'joining', criteria };
    await renderDirectory('/a/directory?submit=new.bso');
    expect(isDisabled()).toBe(true);
    expect(container.querySelector<HTMLButtonElement>('form button[type="submit"]')!.disabled).toBe(true);

    testState.voteTally = { state: 'ready', criteria, contest: {}, tally: { contestId: criteria.contestId, ranking: [] } };
    await act(async () => root.render(null));
    await renderDirectory();
    expect(isDisabled()).toBe(false);

    // A click then says why it cannot vote; a disabled button would say nothing for as long as joining fails.
    testState.voteTally = { state: 'failed', criteria, error: new Error('Unknown rule') };
    await act(async () => root.render(null));
    await renderDirectory();
    expect(isDisabled()).toBe(false);
  });

  it('keeps a submitted board apart from the listed board that had its name under another key', async () => {
    testState.directoryBoards = [{ address: 'moved.bso', publicKey: 'KeyOld', score: 1 }];
    testState.listedKeys = { 'moved.bso': 'KeyOld' };
    testState.communities = { 'moved.bso': createCommunity('moved.bso'), KeyNew: { ...createCommunity('KeyNew'), updatedAt: 1 } };
    const criteria = { bucketChainId: 1, contestId: '5chan-dir-a-vote-1' };
    testState.voteTally = {
      state: 'ready',
      criteria,
      contest: {},
      tally: {
        contestId: criteria.contestId,
        ranking: [{ community: { name: 'moved.bso', publicKey: 'KeyNew' }, weight: BigInt(2), chainVerified: true, nameResolved: true }],
      },
    };
    await renderDirectory();

    const readRow = (row: Element) => [row.querySelector('td:nth-child(4)')!.textContent, row.querySelector('a[href]')!.getAttribute('href')];
    expect(Array.from(container.querySelectorAll('tbody tr')).map(readRow)).toEqual([
      ['offline', '/KeyNew'],
      ['online', '/moved.bso'],
    ]);
  });

  it('shows a vote result only to the account that cast it', async () => {
    testState.directoryBoards = [{ address: 'board.bso', publicKey: '12D3KooWBoard', score: 1 }];
    let finish: (outcome: Record<string, unknown>) => void = () => {};
    testState.directoryVote.toggleVote = vi.fn(() => new Promise<Record<string, unknown>>((resolve) => (finish = resolve)));
    const getNotice = () => container.querySelector('[role="status"]')?.textContent;

    await renderDirectory();
    await act(async () => getDirectoryRow('board.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!.click());
    testState.accountId = 'account-b';
    await renderDirectory();
    await act(async () => finish({ status: 'ineligible', address: '0xabc', error: 'no pass', testnet: true }));
    expect(getNotice()).toBeUndefined();

    testState.accountId = 'account-a';
    await renderDirectory();
    expect(getNotice()).toBe('directory_vote_needs_test_pass');
  });

  it('loads a submitted board only once its votes are confirmed, and does not call it offline before', async () => {
    testState.communities = {};
    testState.offlineHookValue = { isOffline: true, isOnlineStatusLoading: false, offlineIconClass: 'redOfflineIcon', offlineTitle: false };
    const renderSubmitted = async (chainVerified: boolean) => {
      const ranking = [{ community: { name: 'submitted.bso', publicKey: '12D3KooWSubmitted' }, weight: BigInt(9), chainVerified, nameResolved: true }];
      testState.voteTally = { state: 'ready', tally: { contestId: '5chan-dir-a-vote-test-1', ranking } };
      testState.loadedCommunities = [];
      await act(async () => root.render(null));
      await renderDirectory();
      return getDirectoryRow('submitted.bso')!;
    };

    // Any wallet can sign a ballot, so this must not make every visitor load a board of its choice.
    const unconfirmed = await renderSubmitted(false);
    expect(testState.loadedCommunities).toEqual(['anime-and-manga.bso']);
    expect(unconfirmed.querySelectorAll('td')[3].textContent).toBe('—');

    // The reader can still ask for its checks.
    await openVerification(unconfirmed);
    expect(testState.loadedCommunities).toContain('submitted.bso');

    const confirmed = await renderSubmitted(true);
    expect(testState.loadedCommunities).toContain('submitted.bso');
    expect(confirmed.querySelectorAll('td')[3].textContent).toBe('offline');

    // A new vote for it has to be confirmed again, which must not take its status off the page.
    testState.communities['submitted.bso'] = createCommunity('submitted.bso');
    testState.offlineHookValue = { ...testState.offlineHookValue, isOffline: false };
    expect((await renderSubmitted(false)).querySelectorAll('td')[3].textContent).toBe('online');
    expect(testState.loadedCommunities).not.toContain('submitted.bso');
  });

  it('explains how to get a test Pass when the voting address is not eligible', async () => {
    testState.directoryBoards = [{ address: 'board.bso', publicKey: '12D3KooWBoard', score: 1 }];
    testState.directoryVote.toggleVote = vi.fn(() => Promise.resolve({ status: 'ineligible', address: '0xabc', error: 'no pass', testnet: true }));

    await renderDirectory();
    await act(async () => getDirectoryRow('board.bso')!.querySelector<HTMLButtonElement>('td:nth-child(6) button')!.click());

    expect(container.querySelector('[role="status"]')?.textContent).toBe('directory_vote_needs_test_pass');
  });

  it('keeps the listed order and labels votes as testnet for a testnet contest', async () => {
    testState.directoryBoards = [
      { address: 'manual-winner.bso', publicKey: '12D3KooWManual', score: 100 },
      { address: 'vote-winner.bso', publicKey: '12D3KooWVote', score: 1 },
    ];
    testState.communities = Object.fromEntries(testState.directoryBoards.map((board) => [board.address, createCommunity(board.address)]));
    testState.voteTally = {
      state: 'ready',
      criteria: { bucketChainId: 84532, contestId: '5chan-dir-a-vote-test-1' },
      tally: {
        contestId: '5chan-dir-a-vote-test-1',
        ranking: [{ community: { name: 'vote-winner.bso', publicKey: '12D3KooWVote' }, weight: BigInt(9), chainVerified: true, nameResolved: true }],
      },
    };

    await renderDirectory();

    const rows = Array.from(container.querySelectorAll('tbody tr'));
    expect(rows.map((row) => row.querySelector('td:nth-child(2)')?.firstChild?.textContent)).toEqual(['manual-winner.bso', 'vote-winner.bso']);
    expect(rows.map((row) => row.querySelector('td:nth-child(5)')?.textContent)).toEqual(['0', '9']);
    expect(container.querySelector('th:nth-child(5)')?.textContent).toBe('directory_test_votes');
    expect(container.textContent).toContain('directory_votes_testnet');
  });

  it('makes the live public-key tally authoritative and marks provisional scores', async () => {
    testState.directoryBoards = [
      { address: 'manual-winner.bso', publicKey: '12D3KooWManual', score: 100 },
      { address: 'vote-winner.bso', publicKey: '12D3KooWVote', score: 1 },
      { address: 'no-votes.bso', publicKey: '12D3KooWNone', score: 50 },
    ];
    testState.communities = Object.fromEntries(testState.directoryBoards.map((board) => [board.address, createCommunity(board.address)]));
    testState.voteTally = {
      state: 'ready',
      tally: {
        contestId: '5chan-dir-a-vote-test-1',
        ranking: [
          { community: { name: 'vote-winner.bso', publicKey: '12D3KooWVote' }, weight: BigInt(9), chainVerified: false, nameResolved: false },
          { community: { name: 'manual-winner.bso', publicKey: '12D3KooWManual' }, weight: BigInt(2), chainVerified: true, nameResolved: true },
        ],
      },
    };

    await renderDirectory();

    const rows = Array.from(container.querySelectorAll('tbody tr'));
    expect(rows.map((row) => row.querySelector('td:nth-child(2)')?.firstChild?.textContent)).toEqual(['vote-winner.bso', 'manual-winner.bso', 'no-votes.bso']);
    expect(rows.map((row) => row.querySelector('td:nth-child(5)')?.textContent)).toEqual(['9?', '2', '0']);
    expect(container.querySelector('th:nth-child(5)')?.textContent).toBe('directory_score');
    expect(rows[0].querySelector('[data-score-verification]')?.getAttribute('data-score-verification')).toBe('pending');
    expect(rows[0].querySelector('sup')?.getAttribute('title')).toBe('pending');
    expect(rows[1].querySelector('[data-score-verification]')?.getAttribute('data-score-verification')).toBe('verified');
  });

  it('shows loading status while the listed board status is loading', async () => {
    testState.communities = {};
    testState.offlineHookValue = {
      isOffline: false,
      isOnlineStatusLoading: true,
      offlineIconClass: 'yellowOfflineIcon',
      offlineTitle: 'downloading board...',
    };

    await renderDirectory();

    expect(getDirectoryRow()?.textContent).toContain('loading');
  });

  it('shows a placeholder when listed board status is unknown', async () => {
    testState.communities = {};

    await renderDirectory();

    const cells = Array.from(getDirectoryRow()?.querySelectorAll('td') ?? []).map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells[3]).toBe('—');
  });

  it('shows offline status when the listed board community is stale', async () => {
    testState.communities['anime-and-manga.bso'] = {
      address: 'anime-and-manga.bso',
      name: 'anime-and-manga.bso',
      state: 'succeeded',
      syncState: 'stopped',
      hasCachedData: true,
      updatedAt: testState.nowSeconds - 31 * 60,
    };

    await renderDirectory();

    expect(getDirectoryRow()?.textContent).toContain('offline');
  });

  it('keeps a stale listed board offline while synchronization retries', async () => {
    testState.communities['anime-and-manga.bso'] = {
      address: 'anime-and-manga.bso',
      name: 'anime-and-manga.bso',
      state: 'succeeded',
      syncState: 'loading',
      hasCachedData: true,
      updatedAt: testState.nowSeconds - 31 * 60,
    };
    testState.offlineHookValue = {
      isOffline: false,
      isOnlineStatusLoading: true,
      offlineIconClass: 'yellowOfflineIcon',
      offlineTitle: 'downloading board...',
    };

    await renderDirectory();

    expect(getDirectoryRow()?.textContent).toContain('offline');
    expect(getDirectoryRow()?.textContent).not.toContain('loading');
  });

  it('keeps scores and counts visible while a board’s challenge labels load', async () => {
    let finish!: () => void;
    testState.pendingVerification = new Promise<void>((resolve) => {
      finish = resolve;
    });
    try {
      await renderDirectory();
      const row = getDirectoryRow();
      expect(row?.querySelector('summary')?.textContent).toBe('verification (1)');
      const details = await openVerification(row!);
      expect(details.textContent).toContain('loading');
      expect(getDirectoryRow()?.querySelectorAll('td')[4].textContent).toBe('12');
    } finally {
      testState.pendingVerification = undefined;
      await act(async () => finish());
    }
    expect(getDirectoryRow()?.querySelector('details[open] ol li')).toBeTruthy();
  });

  it('keeps each board’s count and verification list separate, including boards without challenges', async () => {
    testState.directoryBoards = [createDirectoryBoard('one.bso', 8), createDirectoryBoard('two.bso', 7)];
    testState.communities = {
      'one.bso': { ...createCommunity('one.bso'), challenges: [{ type: 'image/png', description: 'make custom image captcha' }, { type: 'custom/type' }] },
      'two.bso': { ...createCommunity('two.bso'), challenges: [] },
    };
    await renderDirectory();
    expect(getDirectoryRow('one.bso')?.querySelector('summary')?.textContent).toBe('verification (2)');
    const first = await openVerification(getDirectoryRow('one.bso')!);
    const second = await openVerification(getDirectoryRow('two.bso')!);
    expect(Array.from(first.querySelectorAll('ol li'), (li) => li.textContent)).toEqual(['CAPTCHA', 'custom/type']);
    expect(second.querySelector('summary')?.textContent).toBe('verification (0)');
    expect(second.textContent).toContain('none');
    expect(second.querySelector('ol')).toBeNull();
  });

  it('does not request status checks after the top five boards', async () => {
    const boards = Array.from({ length: 6 }, (_, index) => createDirectoryBoard(`board-${index + 1}.bso`, 100 - index));
    testState.directoryBoards = boards;
    testState.communities = Object.fromEntries(boards.map((board) => [board.address, createCommunity(board.address)]));

    await renderDirectory();

    for (const board of boards.slice(0, 5)) {
      expect(testState.communityIdentifierRequests).toContain(board.address);
      expect(testState.offlineHookRequests).toContainEqual({
        address: board.address,
        communityAddressHint: board.address,
      });
    }

    expect(testState.communityIdentifierRequests).not.toContain('board-6.bso');
    expect(testState.offlineHookRequests).not.toContainEqual({
      address: 'board-6.bso',
      communityAddressHint: 'board-6.bso',
    });

    const cells = Array.from(getDirectoryRow('board-6.bso')?.querySelectorAll('td') ?? []).map((cell) => cell.textContent?.replace(/\s+/g, ' ').trim());
    expect(cells[3]).toBe('—?');
    const row = getDirectoryRow('board-6.bso')!;
    expect(row.querySelector('button[aria-label="directory_status_unavailable_reason"]')).not.toBeNull();
    expect(row.querySelector('summary')?.textContent).toBe('verification');
    const details = await openVerification(row);
    expect(testState.communityIdentifierRequests).toContain('board-6.bso');
    expect(details.querySelector('summary')?.textContent).toBe('verification (1)');
    expect(row.querySelectorAll('td')[3].textContent).toBe('—?');
  });
});
