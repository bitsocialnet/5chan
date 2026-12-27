import { useCallback, useMemo, useState } from 'react';
import type { TFunction } from 'i18next';
import { Trans, useTranslation } from 'react-i18next';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ChallengeVerification, CommunitySyncState, useAccount, useCommunity, usePublishCommunityEdit } from '@bitsocial/bitsocial-react-hooks';
import { BOARD_MANAGER_URL } from '../../data/board-defaults';
import {
  BoardSettingsEditResult,
  EditableBoardSettings,
  getBoardSettingsEdit,
  getEditableBoardKeys,
  getEditableBoardSettings,
  replacesBoardName,
} from '../../lib/utils/board-settings-utils';
import { isCommunitySyncTerminal } from '../../lib/utils/community-freshness-utils';
import { isRecord } from '../../lib/utils/directory-list-utils';
import { canEditBoardSettings } from '../../lib/utils/mod-access';
import { getChallengeVerificationErrorMessages } from '../../lib/utils/challenge-utils';
import { onFinalPublishError } from '../../lib/utils/publish-error-utils';
import { getBoardPath } from '../../lib/utils/route-utils';
import useChallengesStore from '../../stores/use-challenges-store';
import { useDirectories } from '../../hooks/use-directories';
import { useForgeBoard, type ForgeBoardState } from '../../hooks/use-forge-hosting';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import ErrorDisplay from '../../components/error-display';
import ForgeBoardManagement from '../../components/forge-board-management';
import JsonEditor from '../../components/json-editor';
import LoadingEllipsis from '../../components/loading-ellipsis';
import styles from './board-settings.module.css';

type SaveStatus = { type: 'idle' } | { type: 'saving' } | { type: 'saved' } | { type: 'error'; message: string };
// The draft keeps the settings it was started from, so a board update that arrives while editing is
// neither reverted by the save nor reported as a removal the user never made.
// `renamedOver` is the address the board record had when the draft last saved a new one: until the record changes, it is
// behind that save.
type Draft = { text: string; baseline: EditableBoardSettings; renamedOver?: unknown };

type PageState = 'loading' | 'offline' | 'not-allowed' | 'editor';
// A cached record can predate a role change, so access is denied only after a fresh fetch or a settled lookup.
const getPageState = (
  community: { updatedAt?: number; syncState?: CommunitySyncState; lastSuccessfulFetchAt?: number } | undefined,
  isHosted: boolean,
  canEdit: boolean,
  hostState: ForgeBoardState,
): PageState => {
  if (hostState.status === 'connecting') return 'loading';
  const isLookupSettled = isCommunitySyncTerminal(community?.syncState);
  if (!isHosted && !community?.updatedAt) return isLookupSettled ? 'offline' : 'loading';
  if (canEdit) return 'editor';
  return isLookupSettled || community?.lastSuccessfulFetchAt !== undefined ? 'not-allowed' : 'loading';
};

const getEditErrorMessage = (editResult: Extract<BoardSettingsEditResult, { ok: false }>, t: TFunction) =>
  editResult.error === 'unknown_field'
    ? t('board_settings_unknown_field', { field: editResult.field, interpolation: { escapeValue: false } })
    : editResult.error === 'remote_removal'
      ? t('board_settings_remote_removal', { field: editResult.field, interpolation: { escapeValue: false } })
      : t('board_settings_invalid_json');

const BoardSettings = ({ boardIdentifier, communityAddress }: { boardIdentifier: string | undefined; communityAddress: string | undefined }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const directories = useDirectories();
  const account = useAccount();
  const communityIdentifier = useCommunityIdentifier(communityAddress);
  const community = useCommunity(communityIdentifier ? { community: communityIdentifier } : undefined);
  // Forge stores ownership under the anchor key, even when the route uses a board name.
  const forgeAddress = communityIdentifier?.publicKey ?? community?.publicKey ?? communityAddress;
  // Private settings prove the connected node hosts the board. An exported account
  // may still have its old Forge entry because it also holds the board's anchor key.
  const { state: hostState, edit: editOnHost, retry } = useForgeBoard(community?.settings ? undefined : forgeAddress);
  const editedCommunity = hostState.status === 'connected' ? hostState.community : community;

  const isForgeBoard = hostState.status !== 'off';
  // Boards created on earlier Forge previews did not opt into 5chan Board Manager.
  const usesBoardManager = isForgeBoard && isRecord(editedCommunity?.suggested) && editedCommunity.suggested.uiType === '5chan';
  const accountAddress = account?.author?.address;
  const accountRole = accountAddress ? community?.roles?.[accountAddress]?.role : undefined;
  // pkc-js only exposes private settings to the node that hosts the board.
  const isHostedOnConnectedNode = Boolean(editedCommunity?.settings);
  const pageState = getPageState(community, isHostedOnConnectedNode, canEditBoardSettings(accountRole, isHostedOnConnectedNode), hostState);
  const boardPath = communityAddress ? getBoardPath(communityAddress, directories) : boardIdentifier;

  const editableKeys = useMemo(() => {
    const keys = getEditableBoardKeys(isHostedOnConnectedNode);
    // Forge's edit contract ignores address changes. Do not report one as saved.
    return isForgeBoard ? keys.filter((key) => key !== 'address') : keys;
  }, [isHostedOnConnectedNode, isForgeBoard]);
  const baseline = useMemo(() => getEditableBoardSettings(editedCommunity, editableKeys), [editedCommunity, editableKeys]);
  const baselineText = useMemo(() => JSON.stringify(baseline, null, 2), [baseline]);
  // Until the user edits, the editor follows the live board so it never shows stale settings.
  const [draft, setDraft] = useState<Draft | undefined>();
  const text = draft?.text ?? baselineText;
  const editBaseline = draft?.baseline ?? baseline;
  const editResult = useMemo(
    () => getBoardSettingsEdit(editBaseline, text, editableKeys, isHostedOnConnectedNode),
    [editBaseline, text, editableKeys, isHostedOnConnectedNode],
  );
  const handleEditorChange = (nextText: string) => setDraft((current) => ({ ...current, text: nextText, baseline: current?.baseline ?? baseline }));
  const recordAddress = editedCommunity?.address ?? communityAddress;

  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ type: 'idle' });

  const showSaveFailed = useCallback(
    (error: unknown) =>
      setSaveStatus({
        type: 'error',
        message: t('board_settings_save_failed', { error: error instanceof Error ? error.message : String(error), interpolation: { escapeValue: false } }),
      }),
    [t],
  );
  // Closing the challenge without answering ends this save attempt, so the form becomes editable again. Answers that
  // could not be published reach no onError (pkc-js keeps waiting for answers), so they fail the save from here.
  const onChallenge = useCallback(
    async (...args: unknown[]) => useChallengesStore.getState().addChallenge(args, () => setSaveStatus({ type: 'idle' }), showSaveFailed),
    [showSaveFailed],
  );
  // The editor is read-only while saving, so the draft text is what was saved; later edits diff against it.
  const markSaved = useCallback(() => {
    setDraft((current) => {
      if (!current) return current;
      const saved: EditableBoardSettings = { ...current.baseline, ...JSON.parse(current.text) };
      return { text: current.text, baseline: saved, renamedOver: saved.address === current.baseline.address ? current.renamedOver : recordAddress };
    });
    setSaveStatus({ type: 'saved' });
  }, [recordAddress]);
  const onChallengeVerification = useCallback(
    async (challengeVerification: ChallengeVerification) => {
      if (challengeVerification?.challengeSuccess) {
        markSaved();
        return;
      }
      const message = getChallengeVerificationErrorMessages(challengeVerification).join(' ') || t('error');
      setSaveStatus({ type: 'error', message: t('board_settings_save_failed', { error: message, interpolation: { escapeValue: false } }) });
    },
    [markSaved, t],
  );
  const onError = useMemo(() => onFinalPublishError(showSaveFailed), [showSaveFailed]);

  const { publishCommunityEdit } = usePublishCommunityEdit({
    communityAddress,
    ...(editResult.ok ? editResult.edit : {}),
    onChallenge,
    onChallengeVerification,
    onError,
  });

  const handleSave = async () => {
    if (!editResult.ok) {
      setSaveStatus({ type: 'error', message: getEditErrorMessage(editResult, t) });
      return;
    }
    if (Object.keys(editResult.edit).length === 0) {
      setSaveStatus({ type: 'error', message: t('board_settings_no_changes') });
      return;
    }
    const newAddress = editResult.edit.address;
    // The board can be renamed elsewhere while the draft is open, so this is not always the address the draft began with.
    const oldAddress = draft?.renamedOver === recordAddress ? editBaseline.address : recordAddress;
    if (replacesBoardName(oldAddress, newAddress) && !window.confirm(t('change_address_confirm', { oldAddress, newAddress, interpolation: { escapeValue: false } }))) {
      setSaveStatus({ type: 'idle' });
      return;
    }
    setSaveStatus({ type: 'saving' });
    await (hostState.status === 'connected' ? editOnHost(editResult.edit).then(markSaved, showSaveFailed) : publishCommunityEdit());
  };

  const handleReset = () => {
    setDraft(undefined);
    setSaveStatus({ type: 'idle' });
  };

  if (hostState.status === 'failed') {
    return (
      <div className={styles.container}>
        <p role='alert' className={styles.error}>
          Forge RPC — {t('thread_update_connection_error')}: {hostState.error}
        </p>
        <button type='button' onClick={retry}>
          {t('refresh')}
        </button>
        <ForgeBoardManagement communityAddress={forgeAddress} />
      </div>
    );
  }

  if (pageState === 'offline') {
    return (
      <div className={styles.container}>
        <div className={styles.loadingMessage}>{t('community_offline_info')}</div>
        <ErrorDisplay error={community?.error} />
        {isForgeBoard && <ForgeBoardManagement communityAddress={forgeAddress} />}
      </div>
    );
  }

  if (pageState === 'not-allowed') {
    return <Navigate to='/not-allowed' replace />;
  }

  if (pageState === 'loading') {
    return (
      <div className={styles.container}>
        <div className={styles.loadingMessage}>
          <LoadingEllipsis string={t('loading')} />
        </div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <h1 className={styles.title}>{t('board_settings')}</h1>
        <div className={styles.boardName}>
          /{boardPath}/{community?.title ? ` - ${community.title}` : ''}
        </div>
      </div>
      <div className={styles.notice}>{isHostedOnConnectedNode ? t('board_settings_hosted_notice') : t('board_settings_remote_notice')}</div>
      <div className={styles.notice}>
        {isForgeBoard ? (
          <>
            {usesBoardManager && <p>{t('forge_board_hosting')}</p>}
            <ForgeBoardManagement communityAddress={forgeAddress} />
          </>
        ) : (
          <Trans
            i18nKey='board_manager_notice'
            components={{
              1: (
                <a href={BOARD_MANAGER_URL} target='_blank' rel='noopener noreferrer'>
                  5chan Board Manager
                </a>
              ),
            }}
          />
        )}
      </div>
      <JsonEditor value={text} onChange={handleEditorChange} ariaLabel={t('board_settings')} readOnly={saveStatus.type === 'saving'} />
      <div className={styles.controls}>
        <button type='button' onClick={handleSave} disabled={saveStatus.type === 'saving'}>
          {t('save_changes')}
        </button>
        <button type='button' onClick={handleReset} disabled={saveStatus.type === 'saving'}>
          {t('reset_changes')}
        </button>
        <button type='button' onClick={() => navigate(`/${boardPath}`)}>
          {t('return_to_board')}
        </button>
      </div>
      <div className={styles.status} role='status'>
        {saveStatus.type === 'saving' && <LoadingEllipsis string={t('board_settings_saving')} />}
        {saveStatus.type === 'saved' && t('board_settings_saved')}
        {saveStatus.type === 'error' && <span className={styles.error}>{saveStatus.message}</span>}
      </div>
    </div>
  );
};

// Keyed by the resolved board, not the URL: a directory URL such as /mu/ can switch to another board,
// and an unsaved draft must never be published to a board it was not written for.
const BoardSettingsRoute = () => {
  const { boardIdentifier } = useParams();
  const communityAddress = useResolvedCommunityAddress();
  return <BoardSettings key={communityAddress ?? boardIdentifier} boardIdentifier={boardIdentifier} communityAddress={communityAddress} />;
};

export default BoardSettingsRoute;
