import { FormEvent, useRef, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { Link, useLocation } from 'react-router-dom';
import { useAccount, usePkcRpcSettings } from '@bitsocial/bitsocial-react-hooks';
import type { PkcRpcChallengeSettings } from '@bitsocial/bitsocial-react-hooks';
import { accountsStore as useAccountsStore } from '../../lib/bitsocial-internals/stores';
import { BOARD_MANAGER_URL, SPAM_BLOCKER_CHALLENGE_NAME } from '../../data/board-defaults';
import {
  getDirectoryBoardRequirementLabel,
  getDirectoryBoardRequirements,
  getUnmetDirectoryBoardRequirements,
  type DirectoryBoardRequirement,
} from '../../lib/directory-board-requirements';
import { ForgeBoardLimitError, ForgeRefusalError } from '../../lib/forge-hosting';
import { BoardStaffRole, buildCreateBoardOptions, CreateBoardFormValues, getDirectoryBoardTemplate } from '../../lib/utils/board-settings-utils';
import { getBoardNameFromDirectoryTitle, getBoardPath, getSettingsSectionPath, isDirectoryRoute } from '../../lib/utils/route-utils';
import { isRpcUrlBlockedAsMixedContent } from '../../lib/utils/url-utils';
import { useDirectories, useDirectoryDefaults } from '../../hooks/use-directories';
import { useForgeHosting } from '../../hooks/use-forge-hosting';
import useCreateBoardModalStore from '../../stores/use-create-board-modal-store';
import ForgeBoardManagement from '../forge-board-management';
import LoadingEllipsis from '../loading-ellipsis';
import styles from './create-board-modal.module.css';

type CreatedCommunity = { address?: string; startError?: string; start?: () => Promise<void> };
type CreateCommunityAction = (createCommunityOptions: Record<string, unknown>, accountName?: string) => Promise<CreatedCommunity | undefined>;
type SubscribeAction = (communityAddress: string, accountName?: string) => Promise<void>;

type CreateStatus = { type: 'idle' } | { type: 'creating' } | { type: 'error'; message: string; limitReached?: boolean; loginHelps?: boolean };
type CreatedBoardResult = { address: string; startError?: string; hostedOnForge?: boolean; directoryCode?: string };

type BoardType = 'directory' | 'own';
type RuleRow = { id: number; text: string };
type ModeratorRow = { id: number; address: string; role: BoardStaffRole };
type FormState = Omit<CreateBoardFormValues, 'title' | 'challengeName' | 'rules' | 'moderators' | 'directory'> & {
  boardType: BoardType;
  directoryCode: string;
  // undefined until the user edits it, so a directory board starts with the directory's board name
  title?: string;
  // undefined until the user picks one, so the default follows the node's challenge list even when it loads late
  challengeName?: string;
  rules: RuleRow[];
  moderators: ModeratorRow[];
};

let nextRowId = 0;
const createRowId = () => nextRowId++;

const BoardManagerNotice = () => (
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
);

const NodeRequiredNotice = ({ isRpcBlockedAsMixedContent }: { isRpcBlockedAsMixedContent: boolean }) => {
  const { t } = useTranslation();
  const { pathname, search } = useLocation();
  const settingsPath = getSettingsSectionPath(`${pathname.replace(/\/$/, '')}/settings`, 'advanced-settings', search);

  return (
    <div className={styles.section}>
      <p>
        <Trans i18nKey='create_board_requires_node' components={{ 1: <Link to={settingsPath} /> }} />
      </p>
      {isRpcBlockedAsMixedContent && <p className={styles.error}>{t('rpc_mixed_content_warning')}</p>}
    </div>
  );
};

const CreatedBoard = ({ address, startError, hostedOnForge, directoryCode }: CreatedBoardResult) => {
  const { t } = useTranslation();
  const directories = useDirectories();
  const closeCreateBoardModal = useCreateBoardModalStore((state) => state.closeCreateBoardModal);

  return (
    <div className={styles.section}>
      <p>
        <strong>{t('create_board_created')}</strong> <span className={styles.address}>{address}</span>
      </p>
      {startError && <p className={styles.error}>{t('create_board_start_failed', { error: startError, interpolation: { escapeValue: false } })}</p>}
      {/* Subscriptions are hidden from the boards bar by default, so say where the board's own link is. */}
      <p>{t('create_board_find_it')}</p>
      {/* A directory without a page to vote on takes boards through the directories list instead. */}
      {directoryCode && isDirectoryRoute(directoryCode, directories) ? (
        <p>
          <Trans
            i18nKey='create_board_submit_to_directory'
            values={{ boardIdentifier: directoryCode }}
            components={{
              // The app closes the dialog on a new page, but not when only the query changes, as on that directory's page.
              1: <Link to={`/${directoryCode}/directory?submit=${encodeURIComponent(address)}`} onClick={closeCreateBoardModal} />,
              passLink: <Link to='/pass' />,
            }}
          />
        </p>
      ) : (
        !directoryCode && <p>{t('create_board_share_link')}</p>
      )}
      {hostedOnForge ? (
        <ForgeBoardManagement communityAddress={address} />
      ) : (
        <>
          <p>{t('create_board_keep_online')}</p>
          <p>
            <BoardManagerNotice />
          </p>
          {/* The app already applied (or the user declined) the 5chan defaults; without a defaults flag `board add` fails outside a TTY. */}
          <pre className={styles.command}>5chan board add {address} --skip-apply-defaults</pre>
        </>
      )}
      <p>
        [<Link to={`/${getBoardPath(address, directories)}`}>{t('go_to_board')}</Link>]
        {hostedOnForge && (
          <>
            {' '}
            [<Link to={`/${address}/board-settings`}>{t('board_settings')}</Link>]
          </>
        )}
      </p>
    </div>
  );
};

const ChallengeOptionInputs = ({
  challenge,
  values,
  onChange,
}: {
  challenge: PkcRpcChallengeSettings | undefined;
  values: Record<string, string>;
  onChange: (option: string, value: string) => void;
}) => (
  <>
    {challenge?.description && <div className={styles.fieldTip}>{challenge.description}</div>}
    {challenge?.optionInputs?.map((input) => (
      <label key={input.option} className={styles.challengeOption}>
        <span>
          {input.label}
          {input.required && ' *'}
        </span>
        <input
          type='text'
          value={values[input.option] ?? ''}
          placeholder={input.placeholder || input.default}
          required={input.required}
          onChange={(e) => onChange(input.option, e.target.value)}
        />
        {input.description && <span className={styles.fieldTip}>{input.description}</span>}
      </label>
    ))}
  </>
);

type DirectoryDefaultsEntries = ReturnType<typeof useDirectoryDefaults>['directories'];

const BoardTypeField = ({
  isCreating,
  isDirectoryBoard,
  directoryCode,
  directories,
  onTypeChange,
  onDirectoryChange,
}: {
  isCreating: boolean;
  isDirectoryBoard: boolean;
  directoryCode: string;
  directories: DirectoryDefaultsEntries;
  onTypeChange: (boardType: BoardType) => void;
  onDirectoryChange: (directoryCode: string) => void;
}) => {
  const { t } = useTranslation();
  const directoryOptions = Object.entries(directories)
    .map(([code, entry]) => ({ code, title: entry.title ?? `/${code}/` }))
    .sort((a, b) => a.code.localeCompare(b.code));

  return (
    <tr>
      <td id='create-board-type-label'>{t('create_board_type_field')}</td>
      <td>
        <div role='radiogroup' aria-labelledby='create-board-type-label'>
          <label className={styles.checkboxLabel}>
            <input type='radio' name='create-board-type' checked={isDirectoryBoard} onChange={() => onTypeChange('directory')} />
            {t('create_board_type_directory')}
          </label>
          <label className={styles.checkboxLabel}>
            <input type='radio' name='create-board-type' checked={!isDirectoryBoard} onChange={() => onTypeChange('own')} />
            {t('create_board_type_own')}
          </label>
        </div>
        {isDirectoryBoard ? (
          <>
            <select
              id='create-board-directory'
              aria-label={t('create_board_directory_field')}
              required
              value={directoryCode}
              onChange={(e) => onDirectoryChange(e.target.value)}
            >
              <option value=''>{t('create_board_directory_placeholder')}</option>
              {directoryOptions.map(({ code, title }) => (
                <option key={code} value={code}>
                  {title}
                </option>
              ))}
            </select>
            <div className={styles.fieldTip}>
              {t('create_board_directory_tip')} <Trans i18nKey='directory_footnote' components={{ passLink: isCreating ? <span /> : <Link to='/pass' /> }} />
            </div>
          </>
        ) : (
          <div className={styles.fieldTip}>{t('create_board_custom_tip')}</div>
        )}
      </td>
    </tr>
  );
};

/** The node's challenges, for a board on the user's own node; the default host takes 5chan's preset instead. */
const ChallengeField = ({
  availableChallenges,
  challengeName,
  challengeOptions,
  onChallengeChange,
  onOptionChange,
}: {
  availableChallenges: Record<string, PkcRpcChallengeSettings>;
  challengeName: string;
  challengeOptions: Record<string, string>;
  onChallengeChange: (challengeName: string) => void;
  onOptionChange: (option: string, value: string) => void;
}) => {
  const { t } = useTranslation();

  return (
    <tr>
      <td>
        <label htmlFor='create-board-challenge'>{t('create_board_challenge_field')}</label>
      </td>
      <td>
        <select id='create-board-challenge' value={challengeName} onChange={(e) => onChallengeChange(e.target.value)}>
          <option value=''>{t('none')}</option>
          {Object.keys(availableChallenges).map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>
        {challengeName ? (
          <ChallengeOptionInputs challenge={availableChallenges[challengeName]} values={challengeOptions} onChange={onOptionChange} />
        ) : (
          <div className={styles.fieldTip}>{t('create_board_no_challenge_tip')}</div>
        )}
      </td>
    </tr>
  );
};

/** The default host always applies the 5chan board defaults; the user's own node lets the owner skip them. */
const DefaultsField = ({ isDefaultHost, checked, onChange }: { isDefaultHost: boolean; checked: boolean; onChange: (checked: boolean) => void }) => {
  const { t } = useTranslation();

  return (
    <tr>
      <td>{t('create_board_defaults_field')}</td>
      <td>
        {isDefaultHost ? (
          t('create_board_defaults_tip_forge')
        ) : (
          <>
            <label className={styles.checkboxLabel}>
              <input type='checkbox' checked={checked} onChange={(e) => onChange(e.target.checked)} />
              {t('create_board_defaults_label')}
            </label>
            <div className={styles.fieldTip}>{t('create_board_defaults_tip')}</div>
          </>
        )}
      </td>
    </tr>
  );
};

/** What the board must publish to compete for the directory; its rules show in the rules field instead. */
const DirectoryRequirementsField = ({
  boardIdentifier,
  requirements,
  unmetRequirements,
}: {
  boardIdentifier: string;
  requirements: DirectoryBoardRequirement[];
  unmetRequirements: DirectoryBoardRequirement[];
}) => {
  const { t } = useTranslation();

  return (
    <tr>
      <td>{t('create_board_requirements_field')}</td>
      <td>
        <ul className={styles.requirements}>
          {requirements
            .filter((requirement) => requirement.type !== 'rules')
            .map((requirement) => (
              <li key={requirement.type}>{getDirectoryBoardRequirementLabel(t, requirement)}</li>
            ))}
        </ul>
        {/* Always present, so a screen reader announces the warning when a challenge change brings it. */}
        <div role='status'>
          {unmetRequirements.length > 0 && (
            // Labels can contain commas in some languages, so a semicolon keeps the list readable.
            <span className={`${styles.fieldTip} ${styles.error}`}>
              {t('create_board_directory_unmet', {
                boardIdentifier,
                requirements: unmetRequirements.map((requirement) => getDirectoryBoardRequirementLabel(t, requirement)).join('; '),
                interpolation: { escapeValue: false },
              })}
            </span>
          )}
        </div>
      </td>
    </tr>
  );
};

/** What the form creates, and what a directory board would still miss to compete for its directory. */
const getCreateBoardDraft = ({
  formState,
  directories,
  challengeNames,
  isDefaultHost,
  ownerAddress,
}: {
  formState: FormState;
  directories: DirectoryDefaultsEntries;
  challengeNames: string[];
  isDefaultHost: boolean;
  ownerAddress: string | undefined;
}) => {
  const isDirectoryBoard = formState.boardType === 'directory';
  const directoryCode = isDirectoryBoard ? formState.directoryCode : '';
  const directoryEntry = directoryCode ? directories[directoryCode] : undefined;
  const directoryTemplate = directoryEntry ? getDirectoryBoardTemplate(directoryCode, directoryEntry) : undefined;
  const defaultChallengeName = challengeNames.includes(SPAM_BLOCKER_CHALLENGE_NAME) ? SPAM_BLOCKER_CHALLENGE_NAME : '';
  const form: CreateBoardFormValues = {
    ...formState,
    title: formState.title ?? (directoryEntry?.title ? getBoardNameFromDirectoryTitle(directoryEntry.title) : ''),
    rules: formState.rules.map(({ text }) => text),
    moderators: formState.moderators.map(({ address, role }) => ({ address, role })),
    // The default host always takes 5chan's preset, which every directory requires too: the board defaults
    // and the spam blocker sending new posters to the mod queue.
    challengeName: isDefaultHost ? SPAM_BLOCKER_CHALLENGE_NAME : (formState.challengeName ?? defaultChallengeName),
    challengeOptions: isDefaultHost ? {} : formState.challengeOptions,
    useBoardDefaults: isDefaultHost || isDirectoryBoard || formState.useBoardDefaults,
    directory: directoryTemplate,
  };
  const createOptions = buildCreateBoardOptions(form, ownerAddress);
  const directoryRequirements = directoryEntry ? getDirectoryBoardRequirements(directoryEntry.features, directoryEntry.rules) : [];
  // The same check the directory runs on the published board, here on the options the board is created with.
  const unmetDirectoryRequirements = getUnmetDirectoryBoardRequirements(directoryRequirements, {
    features: createOptions.features,
    rules: createOptions.rules,
    challenges: (createOptions.settings as { challenges?: unknown }).challenges,
  });
  return { isDirectoryBoard, directoryCode, directoryEntry, directoryTemplate, form, createOptions, directoryRequirements, unmetDirectoryRequirements };
};

const CreateBoardForm = ({
  availableChallenges = {},
  initialDirectoryCode,
  onCreated,
  onCreatingChange,
  createOnForge,
}: {
  /** The node's challenges for the picker. The default host takes 5chan's spam protection preset instead. */
  availableChallenges?: Record<string, PkcRpcChallengeSettings>;
  /** The directory to compete for when the dialog opens from it. */
  initialDirectoryCode?: string;
  onCreated: (result: CreatedBoardResult) => void;
  onCreatingChange: (isCreating: boolean) => void;
  /** Creates the board on the default host (Forge RPC) instead of the connected node. */
  createOnForge?: CreateCommunityAction;
}) => {
  const { t, i18n } = useTranslation();
  const account = useAccount();
  const accountAddress: string | undefined = account?.author?.address;
  const createOnNode = useAccountsStore((state) => state.accountsActions.createCommunity) as CreateCommunityAction;
  const createCommunity = createOnForge ?? createOnNode;
  const subscribe = useAccountsStore((state) => state.accountsActions.subscribe) as SubscribeAction;
  const challengeNames = Object.keys(availableChallenges);
  const isDefaultHost = Boolean(createOnForge);
  const directoryDefaults = useDirectoryDefaults().directories;

  const [formState, setForm] = useState<FormState>(() => {
    const directoryCode = initialDirectoryCode && directoryDefaults[initialDirectoryCode] ? initialDirectoryCode : '';
    return {
      boardType: Object.keys(directoryDefaults).length ? 'directory' : 'own',
      directoryCode,
      description: '',
      rules: [{ id: createRowId(), text: '' }],
      moderators: [],
      challengeOptions: {},
      useBoardDefaults: true,
    };
  });
  const { isDirectoryBoard, directoryCode, directoryEntry, directoryTemplate, form, createOptions, directoryRequirements, unmetDirectoryRequirements } =
    getCreateBoardDraft({ formState, directories: directoryDefaults, challengeNames, isDefaultHost, ownerAddress: accountAddress });
  const directoryRuleCount = directoryTemplate?.rules.length ?? 0;
  const [status, setStatus] = useState<CreateStatus>({ type: 'idle' });
  const setField = <K extends keyof FormState>(field: K, value: FormState[K]) => setForm((current) => ({ ...current, [field]: value }));

  // A row added with the button gets focus once its input mounts.
  const rowIdToFocusRef = useRef<number | null>(null);
  const focusIfAdded = (rowId: number) => (element: HTMLInputElement | null) => {
    if (element && rowIdToFocusRef.current === rowId) {
      rowIdToFocusRef.current = null;
      element.focus();
    }
  };
  const addRule = () => {
    const id = createRowId();
    rowIdToFocusRef.current = id;
    setForm((current) => ({ ...current, rules: [...current.rules, { id, text: '' }] }));
  };
  const updateRule = (id: number, text: string) =>
    setForm((current) => ({ ...current, rules: current.rules.map((rule) => (rule.id === id ? { ...rule, text } : rule)) }));
  const removeRule = (id: number) => setForm((current) => ({ ...current, rules: current.rules.filter((rule) => rule.id !== id) }));
  const addModerator = () => {
    const id = createRowId();
    rowIdToFocusRef.current = id;
    setForm((current) => ({ ...current, moderators: [...current.moderators, { id, address: '', role: 'moderator' }] }));
  };
  const updateModerator = (id: number, changes: Partial<Omit<ModeratorRow, 'id'>>) =>
    setForm((current) => ({ ...current, moderators: current.moderators.map((moderator) => (moderator.id === id ? { ...moderator, ...changes } : moderator)) }));
  const removeModerator = (id: number) => setForm((current) => ({ ...current, moderators: current.moderators.filter((moderator) => moderator.id !== id) }));

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (status.type === 'creating' || (isDirectoryBoard && !directoryEntry)) return;
    setStatus({ type: 'creating' });
    onCreatingChange(true);
    try {
      const community = await createCommunity(createOptions);
      if (!community?.address) {
        throw new Error('missing board address');
      }
      // Creating only writes the board to the node; it publishes and accepts posts once started, and the node
      // restarts started boards on boot. A failed start must not hide the board that now exists.
      let startError = community.startError;
      try {
        await community.start?.();
      } catch (error) {
        startError = error instanceof Error ? error.message : String(error);
      }
      // Subscribe so the new board shows in the subscriptions feed; a failure here must not hide the new board.
      await subscribe(community.address).catch((error: unknown) => console.warn('Failed to subscribe to the new board:', error));
      onCreated({ address: community.address, startError, hostedOnForge: isDefaultHost, directoryCode: directoryCode || undefined });
    } catch (error) {
      if (isDefaultHost && error instanceof ForgeBoardLimitError) {
        setStatus({ type: 'error', message: t('forge_board_limit'), limitReached: true });
        return;
      }
      // Forge gives the first UTC midnight with room. A local calendar day after it is never too early.
      const roomAt = isDefaultHost && error instanceof ForgeRefusalError && error.code === 'address_limit' && error.retryAt ? new Date(error.retryAt * 1000) : undefined;
      if (roomAt && !isNaN(roomAt.getTime())) {
        const date = roomAt.toLocaleDateString(i18n.language, { dateStyle: 'long' });
        setStatus({ type: 'error', message: t('forge_address_limit', { date, interpolation: { escapeValue: false } }), loginHelps: true });
        return;
      }
      // Forge starts no free board for a new key over these connections, but a login the user already has may host one.
      if (isDefaultHost && error instanceof ForgeRefusalError && error.code === 'connection_restricted') {
        setStatus({ type: 'error', message: t('forge_connection_restricted'), loginHelps: true });
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      setStatus({ type: 'error', message: t('create_board_failed', { error: message, interpolation: { escapeValue: false } }) });
    } finally {
      onCreatingChange(false);
    }
  };

  const isCreating = status.type === 'creating';

  return (
    <form className={styles.section} onSubmit={handleSubmit}>
      <table className={styles.formTable}>
        <tbody>
          <BoardTypeField
            isCreating={isCreating}
            isDirectoryBoard={isDirectoryBoard}
            directoryCode={formState.directoryCode}
            directories={directoryDefaults}
            onTypeChange={(boardType) => setField('boardType', boardType)}
            onDirectoryChange={(code) => setField('directoryCode', code)}
          />
          <tr>
            <td>
              <label htmlFor='create-board-title'>{t('create_board_title_field')}</label>
            </td>
            <td>
              <input id='create-board-title' type='text' value={form.title} onChange={(e) => setField('title', e.target.value)} />
            </td>
          </tr>
          <tr>
            <td>
              <label htmlFor='create-board-description'>{t('create_board_description_field')}</label>
            </td>
            <td>
              <textarea id='create-board-description' rows={3} value={form.description} onChange={(e) => setField('description', e.target.value)} />
            </td>
          </tr>
          <tr>
            <td id='create-board-rules-label'>{t('create_board_rules_field')}</td>
            <td>
              <div role='group' aria-labelledby='create-board-rules-label'>
                {directoryTemplate && directoryRuleCount > 0 && (
                  <>
                    <ol className={styles.directoryRules}>
                      {directoryTemplate.rules.map((rule) => (
                        <li key={rule}>{rule}</li>
                      ))}
                    </ol>
                    <span className={styles.fieldTip}>{t('create_board_directory_rules_tip', { boardIdentifier: directoryCode })}</span>
                  </>
                )}
                {formState.rules.map((rule, index) => {
                  const ruleLabel = t('create_board_rule_label', { number: directoryRuleCount + index + 1 });
                  return (
                    <div key={rule.id} className={styles.listRow}>
                      <input
                        type='text'
                        ref={focusIfAdded(rule.id)}
                        value={rule.text}
                        aria-label={ruleLabel}
                        placeholder={ruleLabel}
                        onChange={(e) => updateRule(rule.id, e.target.value)}
                      />
                      <button
                        type='button'
                        className={styles.removeRowButton}
                        aria-label={t('create_board_remove_item', { item: ruleLabel })}
                        title={t('create_board_remove_item', { item: ruleLabel })}
                        onClick={() => removeRule(rule.id)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                <button type='button' className={styles.addRowButton} onClick={addRule}>
                  {t('create_board_add_rule')}
                </button>
              </div>
            </td>
          </tr>
          <tr>
            <td id='create-board-moderators-label'>{t('create_board_moderators_field')}</td>
            <td>
              <div role='group' aria-labelledby='create-board-moderators-label'>
                <span id='create-board-moderator-help' className={styles.fieldTip}>
                  {t('create_board_moderator_help')}
                </span>
                <span id='create-board-admin-help' className={styles.fieldTip}>
                  {t('create_board_admin_help')}
                </span>
                {formState.moderators.map((moderator, index) => {
                  const moderatorLabel = t('create_board_moderator_label', { number: index + 1 });
                  return (
                    <div key={moderator.id} className={styles.listRow}>
                      <input
                        type='text'
                        ref={focusIfAdded(moderator.id)}
                        value={moderator.address}
                        aria-label={moderatorLabel}
                        placeholder={t('create_board_moderator_address_placeholder')}
                        autoCapitalize='off'
                        autoCorrect='off'
                        spellCheck={false}
                        onChange={(e) => updateModerator(moderator.id, { address: e.target.value })}
                      />
                      <select
                        value={moderator.role}
                        aria-label={t('create_board_moderator_role_label', { number: index + 1 })}
                        aria-describedby='create-board-moderator-help create-board-admin-help'
                        onChange={(e) => updateModerator(moderator.id, { role: e.target.value as BoardStaffRole })}
                      >
                        <option value='moderator'>{t('create_board_role_moderator')}</option>
                        <option value='admin'>{t('create_board_role_admin')}</option>
                      </select>
                      <button
                        type='button'
                        className={styles.removeRowButton}
                        aria-label={t('create_board_remove_item', { item: moderatorLabel })}
                        title={t('create_board_remove_item', { item: moderatorLabel })}
                        onClick={() => removeModerator(moderator.id)}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
                <button type='button' className={styles.addRowButton} onClick={addModerator}>
                  {t('create_board_add_moderator')}
                </button>
                {accountAddress && (
                  <span className={styles.fieldTip}>{t('create_board_owner_notice', { address: accountAddress, interpolation: { escapeValue: false } })}</span>
                )}
              </div>
            </td>
          </tr>
          {directoryEntry && (
            <DirectoryRequirementsField boardIdentifier={directoryCode} requirements={directoryRequirements} unmetRequirements={unmetDirectoryRequirements} />
          )}
          {isDefaultHost ? (
            <tr>
              <td>{t('create_board_spam_protection_field')}</td>
              <td>{t('create_board_spam_protection_on')}</td>
            </tr>
          ) : (
            <ChallengeField
              availableChallenges={availableChallenges}
              challengeName={form.challengeName}
              challengeOptions={form.challengeOptions}
              onChallengeChange={(challengeName) => setForm((current) => ({ ...current, challengeName, challengeOptions: {} }))}
              onOptionChange={(option, value) => setForm((current) => ({ ...current, challengeOptions: { ...current.challengeOptions, [option]: value } }))}
            />
          )}
          {/* A directory board takes the directory's settings, which its requirements above describe. */}
          {!isDirectoryBoard && (
            <DefaultsField isDefaultHost={isDefaultHost} checked={form.useBoardDefaults} onChange={(checked) => setField('useBoardDefaults', checked)} />
          )}
        </tbody>
      </table>
      {isDefaultHost ? (
        <p className={styles.fieldTip}>
          {t('create_board_change_later')} {t('forge_board_hosting')}
        </p>
      ) : (
        <p>
          <BoardManagerNotice />
        </p>
      )}
      <div className={styles.submitRow}>
        {isCreating && <LoadingEllipsis string={t('create_board_creating')} />}
        {status.type === 'error' && (
          <span role='alert' className={styles.error}>
            {status.message}
          </span>
        )}
        {status.type === 'error' && status.limitReached && <ForgeBoardManagement />}
        {status.type === 'error' && status.loginHelps && <ForgeBoardManagement forNewKey />}
        <button type='submit' disabled={isCreating || (isDirectoryBoard && !directoryEntry)}>
          {t('create_board')}
        </button>
      </div>
    </form>
  );
};

/** The node address the app itself configures (the desktop app's own node), which is not a node the user chose. */
const isAppDefaultRpcUrl = (rpcUrl: string) => {
  const appRpcUrls = window.defaultPkcOptions?.pkcRpcClientsOptions;
  return Array.isArray(appRpcUrls) && appRpcUrls.includes(rpcUrl);
};

const CreateBoardDialog = ({ directoryCode, onClose }: { directoryCode?: string; onClose: () => void }) => {
  const { t } = useTranslation();
  const account = useAccount();
  const { pkcRpcSettings, state: rpcState } = usePkcRpcSettings();
  // The desktop app runs a full node and connects to it over RPC, so one check covers both setups.
  const isConnectedToNode = rpcState === 'connected';
  // The hook reports 'initializing' until it attaches to an RPC client, and forever when none is configured.
  const rpcUrls: string[] = account?.pkcOptions?.pkcRpcClientsOptions ?? [];
  // A ws:// address on another computer never connects from an https page, so it must not count as connecting.
  const isRpcBlockedAsMixedContent = rpcUrls.some((rpcUrl) => isRpcUrlBlockedAsMixedContent(rpcUrl, window.location.protocol));
  const hasUsableNodeRpc = rpcUrls.some((rpcUrl) => !isRpcUrlBlockedAsMixedContent(rpcUrl, window.location.protocol));
  const isConnectingToNode = hasUsableNodeRpc && !isConnectedToNode && rpcState !== 'failed';
  // Boards go to the default host without asking, also from the desktop app, whose own node goes offline with the
  // computer. Someone who set an RPC address meant their own node, so a node that fails must not send their board elsewhere.
  const choseNode = account && 'useConfiguredNodeForBoards' in account && account.useConfiguredNodeForBoards;
  const createOnForge = useForgeHosting(!rpcUrls.some((rpcUrl) => choseNode || !isAppDefaultRpcUrl(rpcUrl)));
  const [createdBoard, setCreatedBoard] = useState<CreatedBoardResult>();
  // Creation can't be cancelled, so the dialog stays open until it reports the new board's address or an error.
  const [isCreating, setIsCreating] = useState(false);

  return (
    <div className={styles.backdrop}>
      <button type='button' className={styles.backdropButton} aria-label='Close create board modal' onClick={onClose} disabled={isCreating} />
      <dialog open className={styles.createBoardDialog} aria-modal='true' aria-labelledby='create-board-modal-title'>
        <div className={styles.hd}>
          <h2 id='create-board-modal-title'>{t('create_a_board')}</h2>
          <button type='button' className={styles.closeButton} onClick={onClose} title={t('close')} aria-label={t('close')} disabled={isCreating} />
        </div>
        <div className={styles.bd}>
          {createdBoard ? (
            <CreatedBoard {...createdBoard} />
          ) : createOnForge || isConnectedToNode ? (
            <CreateBoardForm
              createOnForge={createOnForge}
              availableChallenges={createOnForge ? {} : (pkcRpcSettings?.challenges ?? {})}
              initialDirectoryCode={directoryCode}
              onCreated={setCreatedBoard}
              onCreatingChange={setIsCreating}
            />
          ) : isConnectingToNode ? (
            <div className={styles.section}>
              <LoadingEllipsis string={t('create_board_connecting_node')} />
            </div>
          ) : (
            <NodeRequiredNotice isRpcBlockedAsMixedContent={isRpcBlockedAsMixedContent} />
          )}
        </div>
        <div className={styles.createBoardFooter}>
          <button type='button' onClick={onClose} disabled={isCreating}>
            {t('close')}
          </button>
        </div>
      </dialog>
    </div>
  );
};

const CreateBoardModal = () => {
  const { showModal, directoryCode, closeCreateBoardModal } = useCreateBoardModalStore();

  // Mounting the dialog only while open resets the form each time the modal opens.
  return showModal ? <CreateBoardDialog directoryCode={directoryCode} onClose={closeCreateBoardModal} /> : null;
};

export default CreateBoardModal;
