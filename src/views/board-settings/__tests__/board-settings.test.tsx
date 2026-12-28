import * as React from 'react';
import { createElement } from 'react';
import { createRoot, Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

type PublishOptions = Record<string, unknown> & {
  onChallenge?: (challenge: Record<string, unknown>, publication: Record<string, unknown>) => Promise<void>;
  onChallengeVerification?: (challengeVerification: Record<string, unknown>) => Promise<void>;
  onError?: (error: Error, publication?: Record<string, unknown>, info?: { final: boolean }) => void;
};

const testState = vi.hoisted(() => ({
  account: { author: { address: 'admin-address' } } as Record<string, unknown> | undefined,
  community: undefined as Record<string, unknown> | undefined,
  navigateMock: vi.fn(),
  publishOptions: [] as PublishOptions[],
  publishCommunityEditMock: vi.fn(),
  challengeVerification: { challengeSuccess: true } as Record<string, unknown>,
  respondWithChallenge: false,
  forgeBoardState: { status: 'off' } as Record<string, unknown>,
  forgeBoardEdit: vi.fn(),
  forgeBoardRetry: vi.fn(),
  forgeBoardLookup: vi.fn(),
  createForgeDashboardLink: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      [key, options?.field ?? options?.error, options?.oldAddress, options?.newAddress].filter((part) => part !== undefined).join(':'),
  }),
  Trans: ({ i18nKey }: { i18nKey: string }) => i18nKey,
}));

vi.mock('react-router-dom', () => ({
  Link: () => null,
  Navigate: ({ to }: { to: string }) => `navigate:${to}`,
  useNavigate: () => testState.navigateMock,
  useParams: () => ({ boardIdentifier: 'tech' }),
}));

vi.mock('@bitsocial/bitsocial-react-hooks', () => ({
  useAccount: () => testState.account,
  useCommunity: () => testState.community,
  usePublishCommunityEdit: (options: PublishOptions) => {
    testState.publishOptions.push(options);
    return {
      publishCommunityEdit: async () => {
        testState.publishCommunityEditMock(options);
        if (testState.respondWithChallenge) {
          await options.onChallenge?.({ challenges: [] }, { communityEdit: {} });
          return;
        }
        await options.onChallengeVerification?.(testState.challengeVerification);
      },
    };
  },
}));

vi.mock('../../../hooks/use-directories', () => ({ useDirectories: () => [] }));
vi.mock('../../../hooks/use-forge-hosting', () => ({ useForgeBoard: testState.forgeBoardLookup }));
vi.mock('../../../hooks/use-community-identifiers', () => ({ useCommunityIdentifier: (address?: string) => (address ? { name: address } : undefined) }));
vi.mock('../../../hooks/use-resolved-community-address', () => ({ useResolvedCommunityAddress: () => 'tech.bso' }));
vi.mock('../../../lib/utils/route-utils', () => ({ getBoardPath: () => 'tech', getSettingsSectionPath: () => '/tech/settings' }));
vi.mock('../../../lib/forge-hosting', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../lib/forge-hosting')>()),
  createForgeDashboardLink: testState.createForgeDashboardLink,
}));
vi.mock('../../../components/json-editor', async () => {
  const ReactModule = await vi.importActual<typeof import('react')>('react');
  return {
    default: ({ value, onChange }: { value: string; onChange: (value: string) => void }) =>
      ReactModule.createElement('textarea', {
        'data-testid': 'json-editor',
        value,
        onChange: (event: Event) => onChange((event.target as HTMLTextAreaElement).value),
      }),
  };
});

let root: Root;
let container: HTMLDivElement;
let BoardSettings: React.ComponentType;

const PUBLIC_KEY = '12D3KooWG3XbzoVyAE6Y9vHZKF64Yuuu4TjdgQKedk14iYmTEPWu';

const remoteBoard = {
  title: 'Tech',
  rules: ['be nice'],
  roles: { 'owner-address': { role: 'owner' }, 'admin-address': { role: 'admin' }, 'mod-address': { role: 'moderator' } },
  updatedAt: 1,
  signature: { signature: 'sig' },
  syncState: 'succeeded',
  lastSuccessfulFetchAt: 2,
};

const getEditor = () => container.querySelector<HTMLTextAreaElement>('[data-testid="json-editor"]');

const render = async () => {
  await act(async () => {
    root.render(createElement(BoardSettings));
  });
};

const setEditorValue = async (value: string) => {
  const editor = getEditor();
  expect(editor).toBeTruthy();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(editor, value);
    editor?.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const clickButton = async (label: string) => {
  const button = Array.from(container.querySelectorAll('button')).find((candidate) => candidate.textContent === label);
  expect(button).toBeTruthy();
  await act(async () => {
    button?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  });
};

describe('BoardSettings', () => {
  beforeEach(async () => {
    vi.resetModules();
    testState.account = { author: { address: 'admin-address' } };
    testState.community = remoteBoard;
    testState.navigateMock.mockReset();
    testState.publishOptions = [];
    testState.publishCommunityEditMock.mockReset();
    testState.challengeVerification = { challengeSuccess: true };
    testState.respondWithChallenge = false;
    testState.forgeBoardState = { status: 'off' };
    testState.forgeBoardLookup.mockReset().mockImplementation(() => ({
      state: testState.forgeBoardState,
      edit: testState.forgeBoardEdit,
      retry: testState.forgeBoardRetry,
    }));
    testState.forgeBoardRetry.mockReset();
    testState.forgeBoardEdit.mockReset();
    testState.forgeBoardEdit.mockResolvedValue(undefined);
    BoardSettings = (await import('../board-settings')).default;

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows the public board fields to an admin and publishes only the changed field', async () => {
    await render();

    expect(container.textContent).toContain('board_settings_remote_notice');
    expect(container.textContent).not.toContain('manage_on_forge');
    expect(JSON.parse(getEditor()?.value ?? '')).toEqual({ title: 'Tech', rules: ['be nice'], roles: remoteBoard.roles });

    await setEditorValue(JSON.stringify({ ...JSON.parse(getEditor()?.value ?? ''), title: 'Technology' }));
    await clickButton('save_changes');

    expect(testState.publishCommunityEditMock).toHaveBeenCalledTimes(1);
    const options = testState.publishCommunityEditMock.mock.calls[0][0] as PublishOptions;
    expect(options.communityAddress).toBe('tech.bso');
    expect(options.title).toBe('Technology');
    expect(options).not.toHaveProperty('roles');
    expect(container.textContent).toContain('board_settings_saved');
  });

  it('includes private settings when the connected node hosts the board', async () => {
    testState.account = { author: { address: 'someone-else' } };
    testState.community = { ...remoteBoard, settings: { fetchThumbnailUrls: true } };
    await render();

    expect(container.textContent).toContain('board_settings_hosted_notice');
    expect(JSON.parse(getEditor()?.value ?? '')).toMatchObject({ settings: { fetchThumbnailUrls: true } });
  });

  it('edits a board the default host runs for the account there, challenges included', async () => {
    const spamBlocker = { name: '@bitsocial/spam-blocker-challenge', exclude: [{ roles: ['moderator', 'admin', 'owner'] }] };
    testState.account = { author: { address: 'owner-address' } };
    testState.forgeBoardState = { status: 'connected', community: { ...remoteBoard, settings: { challenges: [] } } };
    await render();

    expect(container.textContent).toContain('board_settings_hosted_notice');
    expect(container.textContent).not.toContain('forge_board_hosting');
    const current = JSON.parse(getEditor()?.value ?? '');
    expect(current).toMatchObject({ settings: { challenges: [] } });
    await setEditorValue(JSON.stringify({ ...current, settings: { challenges: [spamBlocker] } }));
    await clickButton('save_changes');

    expect(testState.forgeBoardEdit).toHaveBeenCalledWith({ settings: { challenges: [spamBlocker] } });
    expect(testState.publishCommunityEditMock).not.toHaveBeenCalled();
    expect(container.textContent).toContain('board_settings_saved');
  });

  it('opens the signed dashboard handover only after the owner requests it', async () => {
    testState.account = {
      author: { address: 'owner-address' },
      signer: { privateKey: 'account-key' },
      forgeHosting: { boards: { 'tech.bso': { forgeRpcUrl: 'wss://host.example', anchorPrivateKey: 'board-key' } } },
    };
    testState.forgeBoardState = { status: 'connected', community: { ...remoteBoard, suggested: { uiType: '5chan' }, settings: { challenges: [] } } };
    const tab = { opener: window as Window | null, location: { replace: vi.fn() }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    testState.createForgeDashboardLink.mockResolvedValue('https://host.example/dashboard#link-app/signed-proof');
    try {
      await render();
      expect(container.textContent).toContain('create_board_backup_notice');
      expect(container.textContent).toContain('forge_board_hosting');
      expect(container.textContent).not.toContain('board_manager_notice');
      expect(testState.createForgeDashboardLink).not.toHaveBeenCalled();
      await clickButton('manage_on_forge');
      expect(testState.createForgeDashboardLink).toHaveBeenCalledWith('wss://host.example', 'account-key');
      expect(tab.opener).toBeNull();
      expect(tab.location.replace).toHaveBeenCalledWith('https://host.example/dashboard#link-app/signed-proof');
      expect(container.innerHTML).not.toContain('signed-proof');
    } finally {
      open.mockRestore();
    }
  });

  it('opens the hosted board and dashboard by its anchor when viewing a name, and rejects unsupported address edits', async () => {
    testState.community = { ...remoteBoard, publicKey: '12D3KooWBoard', address: 'tech.bso' };
    testState.account = {
      signer: { privateKey: 'account-key' },
      forgeHosting: { boards: { '12D3KooWBoard': { forgeRpcUrl: 'wss://host.example' } } },
    };
    testState.forgeBoardState = { status: 'connected', community: { ...remoteBoard, address: '12D3KooWBoard', settings: {} } };
    await render();
    expect(testState.forgeBoardLookup).toHaveBeenCalledWith('12D3KooWBoard');
    expect(container.textContent).toContain('manage_on_forge');
    expect(JSON.parse(getEditor()?.value ?? '')).not.toHaveProperty('address');
    await setEditorValue(JSON.stringify({ address: 'other.bso' }));
    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_unknown_field:address');
    expect(testState.forgeBoardEdit).not.toHaveBeenCalled();
  });

  it('uses private settings from the connected node after moving a board away from Forge', async () => {
    testState.community = { ...remoteBoard, settings: { fetchThumbnailUrls: true } };
    testState.forgeBoardLookup.mockImplementation((address) => ({
      state: address ? { status: 'failed', error: 'no longer hosted' } : { status: 'off' },
    }));
    await render();
    expect(testState.forgeBoardLookup).toHaveBeenCalledWith(undefined);
    expect(JSON.parse(getEditor()?.value ?? '')).toMatchObject({ settings: { fetchThumbnailUrls: true } });
    expect(container.textContent).not.toContain('manage_on_forge');
  });

  it('offers a retry instead of silently switching a failed Forge connection to a public edit', async () => {
    testState.forgeBoardState = { status: 'failed', error: 'host unavailable' };
    await render();
    expect(getEditor()).toBeNull();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('host unavailable');
    await clickButton('refresh');
    expect(testState.forgeBoardRetry).toHaveBeenCalledOnce();
    expect(testState.publishCommunityEditMock).not.toHaveBeenCalled();
  });

  it('reports an edit the default host refused and keeps the draft', async () => {
    testState.forgeBoardState = { status: 'connected', community: { ...remoteBoard, settings: { challenges: [] } } };
    testState.forgeBoardEdit.mockRejectedValue(new Error('unavailable challenge "captcha"'));
    await render();

    const draft = JSON.stringify({ ...JSON.parse(getEditor()?.value ?? ''), settings: { challenges: [{ name: 'captcha' }] } });
    await setEditorValue(draft);
    await clickButton('save_changes');

    expect(container.textContent).toContain('board_settings_save_failed:unavailable challenge "captcha"');
    expect(getEditor()?.value).toBe(draft);
  });

  it('waits for the default host before showing the editor of a board it runs', async () => {
    testState.forgeBoardState = { status: 'connecting' };
    await render();

    expect(getEditor()).toBeNull();
    expect(container.textContent).toContain('loading');
  });

  it('sends moderators to the not-allowed page', async () => {
    testState.account = { author: { address: 'mod-address' } };
    await render();

    expect(container.textContent).toBe('navigate:/not-allowed');
  });

  it('waits for the board before deciding access', async () => {
    testState.community = undefined;
    await render();

    expect(container.textContent).not.toContain('navigate:');
    expect(getEditor()).toBeNull();
  });

  it('reports unknown fields, missing changes, and failed challenge verification without hiding the draft', async () => {
    await render();

    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_no_changes');

    await setEditorValue(JSON.stringify({ title: 'Tech', settings: {} }));
    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_unknown_field:settings');
    expect(testState.publishCommunityEditMock).not.toHaveBeenCalled();

    testState.challengeVerification = { challengeSuccess: false, reason: 'not allowed' };
    await setEditorValue(JSON.stringify({ title: 'New title' }));
    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_save_failed:not allowed');
    expect(getEditor()?.value).toBe(JSON.stringify({ title: 'New title' }));
  });

  it('lets an owner on a board hosted elsewhere publish an edit', async () => {
    testState.account = { author: { address: 'owner-address' } };
    await render();

    expect(container.textContent).toContain('board_settings_remote_notice');
    await setEditorValue(JSON.stringify({ title: 'Technology' }));
    await clickButton('save_changes');

    expect(testState.publishCommunityEditMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('board_settings_saved');
  });

  it('asks before replacing the board name, and publishes nothing when the owner declines', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    testState.account = { author: { address: 'owner-address' } };
    testState.community = { ...remoteBoard, address: 'tech.bso' };
    await render();
    await setEditorValue(JSON.stringify({ address: 'technology.bso' }));

    await clickButton('save_changes');
    expect(confirmSpy).toHaveBeenCalledExactlyOnceWith('change_address_confirm:tech.bso:technology.bso');
    expect(testState.publishCommunityEditMock).not.toHaveBeenCalled();
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
    expect(getEditor()?.value).toBe(JSON.stringify({ address: 'technology.bso' }));

    confirmSpy.mockReturnValue(true);
    await clickButton('save_changes');
    expect(testState.publishCommunityEditMock).toHaveBeenCalledTimes(1);
    expect((testState.publishCommunityEditMock.mock.calls[0][0] as PublishOptions).address).toBe('technology.bso');
    expect(container.textContent).toContain('board_settings_saved');
    confirmSpy.mockRestore();
  });

  it('asks about the current name when the board was named elsewhere while the draft was open', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    testState.account = { author: { address: 'owner-address' } };
    testState.community = { ...remoteBoard, address: PUBLIC_KEY };
    await render();
    await setEditorValue(JSON.stringify({ address: 'technology.bso' }));

    testState.community = { ...remoteBoard, address: 'tech.bso', updatedAt: 3 };
    await render();
    await clickButton('save_changes');
    expect(confirmSpy).toHaveBeenCalledExactlyOnceWith('change_address_confirm:tech.bso:technology.bso');
    expect(testState.publishCommunityEditMock).not.toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it('asks about the last saved name until the board record changes, then about the record', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);
    testState.account = { author: { address: 'owner-address' } };
    testState.community = { ...remoteBoard, address: 'tech.bso' };
    await render();
    await setEditorValue(JSON.stringify({ address: 'technology.bso' }));
    await clickButton('save_changes');
    await setEditorValue(JSON.stringify({ address: 'tech.bso' }));
    await clickButton('save_changes');
    expect(confirmSpy).toHaveBeenLastCalledWith('change_address_confirm:technology.bso:tech.bso');
    await setEditorValue(JSON.stringify({ address: 'technology.bso' }));
    await clickButton('save_changes');
    await setEditorValue(JSON.stringify({ address: 'science.bso' }));
    await clickButton('save_changes');
    expect(confirmSpy).toHaveBeenLastCalledWith('change_address_confirm:technology.bso:science.bso');

    testState.community = { ...remoteBoard, address: 'elsewhere.bso', updatedAt: 3 };
    await render();
    await setEditorValue(JSON.stringify({ address: 'tech.bso' }));
    await clickButton('save_changes');
    expect(confirmSpy).toHaveBeenLastCalledWith('change_address_confirm:elsewhere.bso:tech.bso');
    expect(testState.publishCommunityEditMock).toHaveBeenCalledTimes(5);
    confirmSpy.mockRestore();
  });

  it.each([
    ['adds a first name', PUBLIC_KEY, { address: 'tech.bso' }],
    ['drops the name', 'tech.bso', { address: PUBLIC_KEY }],
    ['keeps the name', 'tech.bso', { address: 'tech.bso', title: 'Technology' }],
  ])('saves without asking when the edit %s', async (_, address, edit) => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    testState.account = { author: { address: 'owner-address' } };
    testState.community = { ...remoteBoard, address };
    await render();
    await setEditorValue(JSON.stringify(edit));

    await clickButton('save_changes');
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(testState.publishCommunityEditMock).toHaveBeenCalledTimes(1);
    confirmSpy.mockRestore();
  });

  it('diffs the draft against the settings it was started from, not a board update that arrived later', async () => {
    await render();
    await setEditorValue(JSON.stringify({ title: 'Technology', rules: ['be nice'] }));

    testState.community = { ...remoteBoard, rules: ['be nice', 'added by another admin'], updatedAt: 3 };
    await render();
    await clickButton('save_changes');

    const options = testState.publishCommunityEditMock.mock.calls[0][0] as PublishOptions;
    expect(options.title).toBe('Technology');
    expect(options).not.toHaveProperty('rules');
    expect(container.textContent).toContain('board_settings_saved');

    // The saved draft becomes the new starting point, so saving it again has nothing to send.
    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_no_changes');
  });

  it('waits for a fresh fetch before denying access based on a cached board record', async () => {
    testState.account = { author: { address: 'mod-address' } };
    testState.community = { ...remoteBoard, syncState: 'loading', lastSuccessfulFetchAt: undefined };
    await render();

    expect(container.textContent).not.toContain('navigate:');

    testState.community = { ...remoteBoard, syncState: 'succeeded', lastSuccessfulFetchAt: 2 };
    await render();
    expect(container.textContent).toBe('navigate:/not-allowed');
  });

  it('stops loading when the board lookup fails without any board data', async () => {
    testState.community = { syncState: 'failed', state: 'failed' };
    await render();

    expect(container.textContent).toContain('community_offline_info');
    expect(container.textContent).not.toContain('navigate:');
  });

  it('rejects removals that a remote board would silently ignore', async () => {
    await render();

    await setEditorValue(JSON.stringify({ ...JSON.parse(getEditor()?.value ?? ''), rules: [] }));
    await clickButton('save_changes');

    expect(container.textContent).toContain('board_settings_remote_removal');
    expect(testState.publishCommunityEditMock).not.toHaveBeenCalled();
  });

  it('keeps saving through an error pkc-js recovers from and reports only a final one as a failed save', async () => {
    testState.respondWithChallenge = true;
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await render();

    await setEditorValue(JSON.stringify({ title: 'New title' }));
    await clickButton('save_changes');
    const options = testState.publishCommunityEditMock.mock.calls[0][0] as PublishOptions;

    await act(async () => {
      options.onError?.(new Error('could not decrypt the challenge'), { communityEdit: {} }, { final: false });
    });
    expect(container.textContent).toContain('board_settings_saving');
    expect(container.textContent).not.toContain('board_settings_save_failed');

    await act(async () => {
      options.onError?.(new Error('the board never answered'), { communityEdit: {} }, { final: true });
    });
    expect(container.textContent).not.toContain('board_settings_saving');
    expect(container.textContent).toContain('board_settings_save_failed:the board never answered');
    consoleWarnSpy.mockRestore();
  });

  it('reports a failed save and makes the form editable again when the challenge answers fail to publish', async () => {
    testState.respondWithChallenge = true;
    const { default: useChallengesStore } = await import('../../../stores/use-challenges-store');
    await render();

    await setEditorValue(JSON.stringify({ title: 'New title' }));
    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_saving');
    const { onAnswersFailed } = useChallengesStore.getState().challenges[0];
    act(() => useChallengesStore.getState().removeChallenge());

    await act(async () => {
      onAnswersFailed?.(new Error('could not publish the challenge answer'));
    });

    expect(container.textContent).not.toContain('board_settings_saving');
    expect(container.textContent).toContain('board_settings_save_failed:could not publish the challenge answer');
    const saveButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'save_changes');
    expect(saveButton?.disabled).toBe(false);
  });

  it('makes the form editable again when the user closes the challenge', async () => {
    testState.respondWithChallenge = true;
    const { default: useChallengesStore } = await import('../../../stores/use-challenges-store');
    await render();

    await setEditorValue(JSON.stringify({ title: 'New title' }));
    await clickButton('save_changes');
    expect(container.textContent).toContain('board_settings_saving');
    expect(useChallengesStore.getState().challenges).toHaveLength(1);

    await act(async () => {
      await useChallengesStore.getState().abandonCurrentChallenge();
    });

    expect(container.textContent).not.toContain('board_settings_saving');
    const saveButton = Array.from(container.querySelectorAll('button')).find((button) => button.textContent === 'save_changes');
    expect(saveButton?.disabled).toBe(false);
  });
});
