import * as React from 'react';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const SPAM_BLOCKER = '@bitsocial/spam-blocker-challenge';

const testState = vi.hoisted(() => ({
  useConfiguredNodeForBoards: false,
  pkcRpcClientsOptions: ['ws://localhost:9138'] as string[] | undefined,
  rpcState: 'connected',
  startMock: vi.fn(),
  rpcChallenges: {} as Record<string, unknown>,
  createCommunityMock: vi.fn(),
  subscribeMock: vi.fn(),
  forgeHosting: {
    enabled: false,
    createBoard: vi.fn(),
  },
  directoryDefaults: {
    biz: {
      directoryCode: 'biz',
      title: '/biz/ - Business & Finance',
      features: { pseudonymityMode: 'per-post', safeForWork: true, requirePostLinkIsMedia: true, bumpLimit: 300, postsPerPage: 20, hasFlags: false },
      rules: ['Business topics only.', 'No advertising.'],
    },
  } as Record<string, unknown>,
}));

// Like the hook, the default host stays off unless the dialog enables it.
vi.mock('../../../hooks/use-forge-hosting', () => ({
  useForgeHosting: (enabled: boolean) => (enabled && testState.forgeHosting.enabled ? testState.forgeHosting.createBoard : undefined),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options?.error || options?.date ? `${key}:${options.error ?? options.date}` : key),
    i18n: { language: 'en' },
  }),
  // Renders the component slots too, so their links can be checked.
  Trans: ({ i18nKey, components }: { i18nKey: string; components?: Record<string, React.ReactElement> }) =>
    createElement('span', null, i18nKey, ...Object.values(components ?? {}).map((component, index) => React.cloneElement(component, { key: index }))),
}));

vi.mock('react-router-dom', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  return {
    Link: ({ to, children, onClick }: { to: string; children?: React.ReactNode; onClick?: () => void }) =>
      ReactModule.createElement('a', { href: to, onClick }, children),
    useLocation: () => ({ pathname: '/tech', search: '' }),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({
    author: { address: 'creator-address' },
    useConfiguredNodeForBoards: testState.useConfiguredNodeForBoards,
    pkcOptions: { pkcRpcClientsOptions: testState.pkcRpcClientsOptions },
    signer: { privateKey: 'account-private-key' },
    forgeHosting: { boards: { '12D3KooWForgeBoard': { forgeRpcUrl: 'wss://host.example' } } },
  }),
  usePkcRpcSettings: () => ({ state: testState.rpcState, pkcRpcSettings: { challenges: testState.rpcChallenges } }),
}));

vi.mock('../../../lib/bitsocial-internals/stores', () => ({
  accountsStore: (selector: (state: unknown) => unknown) =>
    selector({ accountsActions: { createCommunity: testState.createCommunityMock, subscribe: testState.subscribeMock } }),
}));

vi.mock('../../../hooks/use-directories', () => ({ useDirectories: () => [], useDirectoryDefaults: () => ({ directories: testState.directoryDefaults }) }));
vi.mock('../../../lib/utils/route-utils', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/utils/route-utils')>()),
  getBoardPath: (address: string) => address,
  getSettingsSectionPath: (pathname: string, section: string) => `${pathname}?section=${section}`,
  isDirectoryRoute: (boardIdentifier: string) => boardIdentifier === 'biz',
}));

let root: Root;
let container: HTMLDivElement;

const render = async (directoryCode?: string) => {
  const { default: CreateBoardModal } = await import('../create-board-modal');
  const { default: useCreateBoardModalStore } = await import('../../../stores/use-create-board-modal-store');
  useCreateBoardModalStore.getState().openCreateBoardModal(directoryCode);
  await act(async () => {
    root.render(createElement(CreateBoardModal));
  });
};

const setInputValue = async (element: HTMLInputElement | HTMLTextAreaElement | null, value: string) => {
  expect(element).toBeTruthy();
  await act(async () => {
    const prototype = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, value);
    element?.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const clickButtonWithText = async (text: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === text);
  expect(button).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

const setSelectValue = async (selector: string, value: string) => {
  const select = container.querySelector<HTMLSelectElement>(selector);
  expect(select).toBeTruthy();
  await act(async () => {
    if (select) {
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  });
};

const getChallengeNames = (options: Record<string, unknown>) => (options.settings as { challenges: { name: string }[] }).challenges.map((challenge) => challenge.name);

const getInputs = (ariaLabel: string) => Array.from(container.querySelectorAll<HTMLInputElement>(`input[aria-label="${ariaLabel}"]`));

const selectOwnBoard = async () => {
  await act(async () => {
    container.querySelectorAll<HTMLInputElement>('input[name="create-board-type"]')[1]?.click();
  });
};

const submitForm = async () => {
  const form = container.querySelector('form');
  expect(form).toBeTruthy();
  await act(async () => {
    form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

describe('CreateBoardModal', () => {
  beforeEach(() => {
    vi.resetModules();
    testState.pkcRpcClientsOptions = ['ws://localhost:9138'];
    testState.rpcState = 'connected';
    testState.startMock.mockReset();
    testState.startMock.mockResolvedValue(undefined);
    testState.rpcChallenges = { 'text-math': { description: 'math' }, [SPAM_BLOCKER]: { description: 'spam blocker' } };
    testState.createCommunityMock.mockReset();
    testState.subscribeMock.mockReset();
    testState.subscribeMock.mockResolvedValue(undefined);
    testState.forgeHosting = { enabled: false, createBoard: vi.fn() };
    vi.stubEnv('VITE_FORGE_RPC_URL', 'wss://host.example');
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.unstubAllEnvs();
    container.remove();
  });

  it('explains that a node is required when no RPC is configured or the connection failed', async () => {
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    await render();
    expect(container.textContent).toContain('create_board_requires_node');
    expect(container.querySelector('form')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    testState.pkcRpcClientsOptions = ['ws://localhost:9138'];
    testState.rpcState = 'failed';
    await render();
    expect(container.textContent).toContain('create_board_requires_node');
  });

  it('says it is connecting to the node instead of showing the node notice while a configured RPC connects', async () => {
    testState.rpcState = 'initializing';
    await render();

    expect(container.textContent).toContain('create_board_connecting_node');
    expect(container.textContent).not.toContain('create_board_requires_node');
    expect(container.querySelector('form')).toBeNull();
  });

  it('creates the board with the creator as owner, subscribes to it, and points to the board manager', async () => {
    testState.createCommunityMock.mockResolvedValue({ address: 'new-board-address', start: testState.startMock });
    await render();
    await selectOwnBoard();

    expect(container.querySelector<HTMLSelectElement>('#create-board-challenge')?.value).toBe(SPAM_BLOCKER);
    await setInputValue(container.querySelector<HTMLInputElement>('#create-board-title'), 'Tech');
    await setInputValue(getInputs('create_board_rule_label')[0], 'be nice');
    await clickButtonWithText('create_board_add_rule');
    await setInputValue(getInputs('create_board_rule_label')[1], 'no spam');
    await submitForm();

    expect(testState.createCommunityMock).toHaveBeenCalledTimes(1);
    const options = testState.createCommunityMock.mock.calls[0][0] as Record<string, unknown>;
    expect(options).toMatchObject({ title: 'Tech', rules: ['be nice', 'no spam'], roles: { 'creator-address': { role: 'owner' } } });
    expect((options.settings as { challenges: { name: string }[] }).challenges.map((challenge) => challenge.name)).toContain(SPAM_BLOCKER);
    expect(testState.startMock).toHaveBeenCalledTimes(1);
    expect(testState.subscribeMock).toHaveBeenCalledWith('new-board-address');
    expect(container.textContent).toContain('create_board_created');
    expect(container.textContent).not.toContain('create_board_start_failed');
    expect(container.textContent).toContain('5chan board add new-board-address --skip-apply-defaults');
    expect(container.textContent).toContain('board_manager_notice');
    expect(container.querySelector('form')).toBeNull();
  });

  it('keeps a failed custom node private rather than falling back to Forge', async () => {
    testState.forgeHosting.enabled = true;
    testState.rpcState = 'failed';
    await render();
    expect(container.textContent).toContain('create_board_requires_node');
    expect(container.querySelector('form')).toBeNull();
  });

  it('starts with an explicit directory choice, keeps the draft on quota rejection, and offers the dashboard', async () => {
    const { ForgeBoardLimitError } = await import('../../../lib/forge-hosting');
    testState.forgeHosting.enabled = true;
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.createBoard.mockRejectedValueOnce(new ForgeBoardLimitError());
    await render();
    expect(container.querySelector<HTMLSelectElement>('#create-board-directory')?.value).toBe('');
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true);
    expect(container.textContent).toContain('directory_footnote');
    await submitForm();
    expect(testState.forgeHosting.createBoard).not.toHaveBeenCalled();
    await setSelectValue('#create-board-directory', 'biz');
    await submitForm();
    expect(container.textContent).toContain('forge_board_limit');
    expect(container.textContent).toContain('manage_on_forge');
    expect(container.querySelector<HTMLSelectElement>('#create-board-directory')?.value).toBe('biz');
    expect(testState.subscribeMock).not.toHaveBeenCalled();
  });

  it('respects a user-entered RPC address even when it matches the desktop default', async () => {
    const targetWindow = window as { defaultPkcOptions?: Record<string, unknown> };
    targetWindow.defaultPkcOptions = { pkcRpcClientsOptions: ['ws://localhost:9138'] };
    testState.useConfiguredNodeForBoards = true;
    testState.forgeHosting.enabled = true;
    testState.createCommunityMock.mockResolvedValue({ address: 'my-node', start: testState.startMock });
    try {
      await render();
      await selectOwnBoard();
      await submitForm();
      expect(testState.forgeHosting.createBoard).not.toHaveBeenCalled();
      expect(testState.createCommunityMock).toHaveBeenCalledOnce();
    } finally {
      testState.useConfiguredNodeForBoards = false;
      delete targetWindow.defaultPkcOptions;
    }
  });

  it("uses the default host instead of the desktop app's own node", async () => {
    const targetWindow = window as { defaultPkcOptions?: Record<string, unknown> };
    targetWindow.defaultPkcOptions = { pkcRpcClientsOptions: ['ws://localhost:9138'] };
    testState.forgeHosting.enabled = true;
    testState.forgeHosting.createBoard.mockResolvedValue({ address: '12D3KooWForgeBoard', start: testState.startMock });
    try {
      await render();
      await selectOwnBoard();
      await submitForm();
      expect(testState.forgeHosting.createBoard).toHaveBeenCalledTimes(1);
      expect(testState.createCommunityMock).not.toHaveBeenCalled();
    } finally {
      delete targetWindow.defaultPkcOptions;
    }
  });

  it('creates the board on the default host, not the account node, and asks for an account backup', async () => {
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.enabled = true;
    testState.forgeHosting.createBoard.mockResolvedValue({ address: '12D3KooWForgeBoard', start: testState.startMock });
    await render('biz');
    await selectOwnBoard();

    expect(container.textContent).toContain('create_board_custom_tip');
    expect(container.textContent).toContain('forge_board_hosting');
    expect(container.textContent).not.toContain('board_manager_notice');
    expect(container.textContent).toContain('create_board_defaults_tip_forge');
    // The default host takes 5chan's spam protection, with nothing to pick or switch off.
    expect(container.textContent).toContain('create_board_spam_protection_on');
    expect(container.querySelector('#create-board-challenge')).toBeNull();
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    await setInputValue(container.querySelector<HTMLInputElement>('#create-board-title'), 'Tech');
    await submitForm();

    expect(testState.createCommunityMock).not.toHaveBeenCalled();
    expect(testState.forgeHosting.createBoard).toHaveBeenCalledTimes(1);
    const options = testState.forgeHosting.createBoard.mock.calls[0][0] as Record<string, unknown>;
    expect(options).toMatchObject({ title: 'Tech', roles: { 'creator-address': { role: 'owner' } }, features: { noUpvotes: true, pseudonymityMode: 'per-post' } });
    expect(getChallengeNames(options)).toEqual(['fail', 'fail', SPAM_BLOCKER, SPAM_BLOCKER]);
    expect(testState.startMock).toHaveBeenCalledTimes(1);
    expect(testState.subscribeMock).toHaveBeenCalledWith('12D3KooWForgeBoard');
    expect(container.textContent).toContain('create_board_backup_notice');
    expect(container.textContent).not.toContain('5chan board add');
    expect(container.textContent).not.toContain('create_board_submit_to_directory');
    // Says where the board's link is, and that other people only reach a board of its own through that link.
    expect(container.textContent).toContain('create_board_find_it');
    expect(container.textContent).toContain('create_board_share_link');
    expect(container.querySelector('a[href="/pass"]')).toBeNull();
    expect(container.textContent).toContain('manage_on_forge');
    expect(container.querySelector('a[href="/12D3KooWForgeBoard/settings?section=advanced-settings"]')).not.toBeNull();
    expect(container.querySelector('a[href*="delegated-ipns.md"]')).not.toBeNull();
    expect(container.querySelector('a[href="/12D3KooWForgeBoard/board-settings"]')).not.toBeNull();
  });

  it('keeps the current page and requests no transfer proof when popups are blocked', async () => {
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.enabled = true;
    testState.forgeHosting.createBoard.mockResolvedValue({ address: '12D3KooWForgeBoard' });
    await render();
    await selectOwnBoard();
    await submitForm();
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const request = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Unexpected transfer'));
    try {
      const manage = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'manage_on_forge');
      await act(async () => manage?.click());
      expect(open).toHaveBeenCalledWith('about:blank', '_blank');
      expect(request).not.toHaveBeenCalled();
      expect(container.querySelector('[role="alert"]')?.textContent).toContain('failed');
    } finally {
      request.mockRestore();
      open.mockRestore();
    }
  });

  it('keeps the form and shows the error when creation fails', async () => {
    testState.createCommunityMock.mockRejectedValue(new Error('challenge not installed'));
    await render();
    await selectOwnBoard();
    await submitForm();

    expect(container.textContent).toContain('create_board_failed:challenge not installed');
    expect(container.querySelector('form')).toBeTruthy();
    expect(testState.subscribeMock).not.toHaveBeenCalled();
  });
  it('tells someone on a VPN or proxy what to do, in their language, and offers to link a Forge login', async () => {
    const { ForgeRefusalError } = await import('../../../lib/forge-hosting');
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.enabled = true;
    testState.forgeHosting.createBoard.mockRejectedValueOnce(new ForgeRefusalError('Free boards are not available over a VPN.', 'connection_restricted'));
    await render();
    await selectOwnBoard();
    await submitForm();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe('forge_connection_restricted');
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'link_forge_login')).toBe(true);
    expect(container.querySelector('form')).toBeTruthy();
  });

  it('shows the day a refused connection has room again and offers to link a Forge login', async () => {
    const { ForgeRefusalError } = await import('../../../lib/forge-hosting');
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.enabled = true;
    const retryAt = Date.UTC(2027, 0, 15, 12) / 1000;
    testState.forgeHosting.createBoard.mockRejectedValueOnce(
      new ForgeRefusalError('This connection already started a free board in the last 30 days. Sign in with a Forge account to host another.', 'address_limit', retryAt),
    );
    await render();
    await selectOwnBoard();
    await submitForm();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe(
      `forge_address_limit:${new Date(retryAt * 1000).toLocaleDateString('en', { dateStyle: 'long' })}`,
    );
    expect(Array.from(container.querySelectorAll('button')).some((button) => button.textContent === 'link_forge_login')).toBe(true);
    expect(container.querySelector('form')).toBeTruthy();
  });

  it.each(['connection_check_unavailable', 'antispam_failed'])("shows Forge's own reason for %s", async (code) => {
    const { ForgeRefusalError } = await import('../../../lib/forge-hosting');
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.enabled = true;
    testState.forgeHosting.createBoard.mockRejectedValueOnce(new ForgeRefusalError('The reason Forge gave.', code));
    await render();
    await selectOwnBoard();
    await submitForm();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe('create_board_failed:The reason Forge gave.');
  });

  it('keeps every close control disabled until creation reports a result', async () => {
    let resolveCreation: (community: Record<string, unknown>) => void = () => {};
    testState.createCommunityMock.mockReturnValue(new Promise((resolve) => (resolveCreation = resolve)));
    await render();
    await setSelectValue('#create-board-directory', 'biz');
    expect(container.querySelector('a[href="/pass"]')).not.toBeNull();
    const getCloseControls = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter(
        (button) => button.textContent === 'close' || button.getAttribute('aria-label') === 'close' || button.getAttribute('aria-label') === 'Close create board modal',
      );
    expect(getCloseControls()).toHaveLength(3);

    await submitForm();
    expect(getCloseControls().every((button) => button.disabled)).toBe(true);
    expect(container.querySelector('a[href="/pass"]')).toBeNull();

    await act(async () => resolveCreation({ address: 'new-board-address', start: testState.startMock }));
    expect(container.textContent).toContain('create_board_created');
    expect(getCloseControls().every((button) => !button.disabled)).toBe(true);
  });

  it('still shows the created board when starting it fails', async () => {
    testState.startMock.mockRejectedValue(new Error('kubo offline'));
    testState.createCommunityMock.mockResolvedValue({ address: 'new-board-address', start: testState.startMock });
    await render();
    await selectOwnBoard();
    await submitForm();

    expect(container.textContent).toContain('create_board_created');
    expect(container.textContent).toContain('create_board_start_failed:kubo offline');
    expect(testState.subscribeMock).toHaveBeenCalledWith('new-board-address');
  });
  it('explains why a ws:// node on another computer cannot connect from an https page', async () => {
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', { configurable: true, value: { ...originalLocation, protocol: 'https:' } });
    testState.pkcRpcClientsOptions = ['ws://203.0.113.5:9138/secret'];
    testState.rpcState = 'connecting';
    try {
      await render();

      expect(container.textContent).toContain('create_board_requires_node');
      expect(container.textContent).toContain('rpc_mixed_content_warning');
      expect(container.textContent).not.toContain('create_board_connecting_node');
      expect(container.querySelector('form')).toBeNull();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    }
  });
  it('adds, focuses, and removes rule and moderator rows, keeping each moderator role', async () => {
    testState.createCommunityMock.mockResolvedValue({ address: 'new-board-address', start: testState.startMock });
    await render();
    await selectOwnBoard();

    expect(getInputs('create_board_rule_label')).toHaveLength(1);
    expect(getInputs('create_board_moderator_label')).toHaveLength(0);

    await clickButtonWithText('create_board_add_rule');
    expect(getInputs('create_board_rule_label')).toHaveLength(2);
    expect(document.activeElement).toBe(getInputs('create_board_rule_label')[1]);
    await setInputValue(getInputs('create_board_rule_label')[0], 'first rule');
    await setInputValue(getInputs('create_board_rule_label')[1], 'second rule');

    await clickButtonWithText('create_board_add_moderator');
    expect(document.activeElement).toBe(getInputs('create_board_moderator_label')[0]);
    await setInputValue(getInputs('create_board_moderator_label')[0], 'admin-address');
    const roleSelect = container.querySelector<HTMLSelectElement>('select[aria-label="create_board_moderator_role_label"]');
    expect(roleSelect?.value).toBe('moderator');
    await act(async () => {
      if (roleSelect) {
        roleSelect.value = 'admin';
        roleSelect.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });

    const removeFirstRule = container.querySelector<HTMLButtonElement>('button[aria-label="create_board_remove_item"]');
    await act(async () => {
      removeFirstRule?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(getInputs('create_board_rule_label').map((input) => input.value)).toEqual(['second rule']);

    await submitForm();

    expect(testState.createCommunityMock.mock.calls[0][0]).toMatchObject({
      rules: ['second rule'],
      roles: { 'admin-address': { role: 'admin' }, 'creator-address': { role: 'owner' } },
    });
  });

  it('copies the directory it opens from, so the board can compete for it, and links to submitting the board there', async () => {
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.enabled = true;
    testState.forgeHosting.createBoard.mockResolvedValue({ address: '12D3KooWForgeBoard', start: testState.startMock });
    await render('biz');

    expect(container.querySelector<HTMLSelectElement>('#create-board-directory')?.value).toBe('biz');
    expect(container.querySelector<HTMLInputElement>('#create-board-title')?.value).toBe('Business & Finance');
    expect(Array.from(container.querySelectorAll('ol li')).map((rule) => rule.textContent)).toEqual(['Business topics only.', 'No advertising.']);
    expect(container.textContent).toContain('directory_requirement_mod_queue');
    expect(container.textContent).not.toContain('create_board_directory_unmet');
    expect(container.textContent).not.toContain('create_board_defaults_field');
    await setInputValue(getInputs('create_board_rule_label')[0], 'Be civil.');
    await submitForm();

    const options = testState.forgeHosting.createBoard.mock.calls[0][0] as Record<string, unknown>;
    expect(options).toMatchObject({ title: 'Business & Finance', rules: ['Business topics only.', 'No advertising.', 'Be civil.'] });
    expect(options.features).toMatchObject({ pseudonymityMode: 'per-post', safeForWork: true, requirePostLinkIsMedia: true, noUpvotes: true });
    expect(options.features).not.toHaveProperty('bumpLimit');
    expect(options.features).not.toHaveProperty('postsPerPage');
    expect(options.features).not.toHaveProperty('hasFlags');
    expect(getChallengeNames(options)).toEqual(['fail', 'fail', SPAM_BLOCKER, SPAM_BLOCKER]);
    expect(container.textContent).toContain('create_board_backup_notice');
    const submitLink = container.querySelector<HTMLAnchorElement>('a[href="/biz/directory?submit=12D3KooWForgeBoard"]');
    expect(submitLink).not.toBeNull();
    // Submitting is a vote, which needs a pass, so the sentence links where to get one.
    expect(container.querySelector('a[href="/pass"]')).not.toBeNull();
    expect(container.textContent).toContain('create_board_find_it');
    expect(container.textContent).not.toContain('create_board_share_link');
    // On that directory's own page only the query changes, so the link closes the dialog itself.
    const { default: useCreateBoardModalStore } = await import('../../../stores/use-create-board-modal-store');
    await act(async () => {
      submitLink?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    });
    expect(useCreateBoardModalStore.getState().showModal).toBe(false);
  });

  it("warns when a node's chosen challenge keeps a directory board from competing, and offers no defaults switch", async () => {
    await render();

    expect(container.querySelector<HTMLSelectElement>('#create-board-directory')?.value).toBe('');
    expect(container.querySelector<HTMLSelectElement>('#create-board-directory')?.required).toBe(true);

    await setSelectValue('#create-board-directory', 'biz');
    expect(container.querySelector('input[type="checkbox"]')).toBeNull();
    expect(container.textContent).not.toContain('create_board_directory_unmet');

    await setSelectValue('#create-board-challenge', 'text-math');
    expect(container.textContent).toContain('create_board_directory_unmet');

    await setSelectValue('#create-board-challenge', SPAM_BLOCKER);
    expect(container.textContent).not.toContain('create_board_directory_unmet');
  });
});
