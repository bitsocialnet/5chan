import * as React from 'react';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const SPAM_BLOCKER = '@bitsocial/spam-blocker-challenge';

const testState = vi.hoisted(() => ({
  pkcRpcClientsOptions: ['ws://localhost:9138'] as string[] | undefined,
  rpcState: 'connected',
  startMock: vi.fn(),
  rpcChallenges: {} as Record<string, unknown>,
  createCommunityMock: vi.fn(),
  subscribeMock: vi.fn(),
  forgeHosting: {
    state: { status: 'off' } as { status: string; challenges?: Record<string, unknown>; error?: string },
    createBoard: vi.fn(),
  },
}));

// Like the hook, the default host stays off unless the dialog enables it.
vi.mock('../../../hooks/use-forge-hosting', () => ({
  useForgeHosting: (enabled: boolean) => (enabled ? testState.forgeHosting : { state: { status: 'off' }, createBoard: testState.forgeHosting.createBoard }),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options?.error ? `${key}:${options.error}` : key),
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}));

vi.mock('react-router-dom', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  return {
    Link: ({ to, children }: { to: string; children?: React.ReactNode }) => ReactModule.createElement('a', { href: to }, children),
    useLocation: () => ({ pathname: '/tech', search: '' }),
  };
});

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => ({ author: { address: 'creator-address' }, pkcOptions: { pkcRpcClientsOptions: testState.pkcRpcClientsOptions } }),
  usePkcRpcSettings: () => ({ state: testState.rpcState, pkcRpcSettings: { challenges: testState.rpcChallenges } }),
}));

vi.mock('../../../lib/bitsocial-internals/stores', () => ({
  accountsStore: (selector: (state: unknown) => unknown) =>
    selector({ accountsActions: { createCommunity: testState.createCommunityMock, subscribe: testState.subscribeMock } }),
}));

vi.mock('../../../hooks/use-directories', () => ({ useDirectories: () => [] }));
vi.mock('../../../lib/utils/route-utils', () => ({
  getBoardPath: (address: string) => address,
  getSettingsSectionPath: (pathname: string, section: string) => `${pathname}?section=${section}`,
}));

let root: Root;
let container: HTMLDivElement;

const render = async () => {
  const { default: CreateBoardModal } = await import('../create-board-modal');
  const { default: useCreateBoardModalStore } = await import('../../../stores/use-create-board-modal-store');
  useCreateBoardModalStore.getState().openCreateBoardModal();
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

const getInputs = (ariaLabel: string) => Array.from(container.querySelectorAll<HTMLInputElement>(`input[aria-label="${ariaLabel}"]`));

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
    testState.forgeHosting = { state: { status: 'off' }, createBoard: vi.fn() };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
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

  it('uses the default host without offering a choice when no node is configured, and never when the account set its own node', async () => {
    testState.pkcRpcClientsOptions = undefined;
    testState.rpcState = 'initializing';
    testState.forgeHosting.state = { status: 'connecting' };
    await render();
    expect(container.textContent).toContain('loading');
    expect(container.textContent).not.toContain('create_board_requires_node');
    expect(container.querySelector('form')).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    testState.forgeHosting.state = { status: 'failed', error: 'Anti-spam check failed' };
    await render();
    expect(container.textContent).toContain('create_board_host_failed:Anti-spam check failed');
    expect(container.textContent).not.toContain('create_board_requires_node');

    act(() => root.unmount());
    root = createRoot(container);
    testState.forgeHosting.state = { status: 'connected', challenges: {} };
    testState.pkcRpcClientsOptions = ['ws://localhost:9138'];
    testState.rpcState = 'failed';
    await render();
    expect(container.textContent).toContain('create_board_requires_node');
    expect(container.querySelector('form')).toBeNull();
  });

  it("uses the default host instead of the desktop app's own node", async () => {
    const targetWindow = window as { defaultPkcOptions?: Record<string, unknown> };
    targetWindow.defaultPkcOptions = { pkcRpcClientsOptions: ['ws://localhost:9138'] };
    testState.forgeHosting.state = { status: 'connected', challenges: {} };
    testState.forgeHosting.createBoard.mockResolvedValue({ address: '12D3KooWForgeBoard', start: testState.startMock });
    try {
      await render();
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
    testState.forgeHosting.state = { status: 'connected', challenges: { [SPAM_BLOCKER]: { description: 'spam blocker' } } };
    testState.forgeHosting.createBoard.mockResolvedValue({ address: '12D3KooWForgeBoard', start: testState.startMock });
    await render();

    expect(container.textContent).not.toContain('board_manager_notice');
    expect(container.textContent).toContain('create_board_defaults_tip_forge');
    await setInputValue(container.querySelector<HTMLInputElement>('#create-board-title'), 'Tech');
    await submitForm();

    expect(testState.createCommunityMock).not.toHaveBeenCalled();
    expect(testState.forgeHosting.createBoard).toHaveBeenCalledTimes(1);
    expect(testState.forgeHosting.createBoard.mock.calls[0][0]).toMatchObject({ title: 'Tech', roles: { 'creator-address': { role: 'owner' } } });
    expect(testState.startMock).toHaveBeenCalledTimes(1);
    expect(testState.subscribeMock).toHaveBeenCalledWith('12D3KooWForgeBoard');
    expect(container.textContent).toContain('create_board_backup_notice');
    expect(container.textContent).not.toContain('5chan board add');
  });

  it('keeps the form and shows the error when creation fails', async () => {
    testState.createCommunityMock.mockRejectedValue(new Error('challenge not installed'));
    await render();
    await submitForm();

    expect(container.textContent).toContain('create_board_failed:challenge not installed');
    expect(container.querySelector('form')).toBeTruthy();
    expect(testState.subscribeMock).not.toHaveBeenCalled();
  });
  it('keeps every close control disabled until creation reports a result', async () => {
    let resolveCreation: (community: Record<string, unknown>) => void = () => {};
    testState.createCommunityMock.mockReturnValue(new Promise((resolve) => (resolveCreation = resolve)));
    await render();
    const getCloseControls = () =>
      Array.from(container.querySelectorAll<HTMLButtonElement>('button')).filter(
        (button) => button.textContent === 'close' || button.getAttribute('aria-label') === 'close' || button.getAttribute('aria-label') === 'Close create board modal',
      );
    expect(getCloseControls()).toHaveLength(3);

    await submitForm();
    expect(getCloseControls().every((button) => button.disabled)).toBe(true);

    await act(async () => resolveCreation({ address: 'new-board-address', start: testState.startMock }));
    expect(container.textContent).toContain('create_board_created');
    expect(getCloseControls().every((button) => !button.disabled)).toBe(true);
  });

  it('still shows the created board when starting it fails', async () => {
    testState.startMock.mockRejectedValue(new Error('kubo offline'));
    testState.createCommunityMock.mockResolvedValue({ address: 'new-board-address', start: testState.startMock });
    await render();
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
});
