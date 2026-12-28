import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { Trans, useTranslation } from 'react-i18next';
import { useAccount, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { shouldShowSnow } from '../../stores/use-special-theme-store';
import { BottomButton, BracketedCatalogButton, CatalogButton, ReturnButton, TopButton } from '../../components/board-buttons';
import { PageFooterDesktop, PageFooterMobile, ThreadFooterStyleRow } from '../../components/footer';
import { BoardVerification } from '../../components/board-verification';
import LoadingEllipsis from '../../components/loading-ellipsis';
import Tooltip from '../../components/tooltip';
import { useDirectories } from '../../hooks/use-directories';
import useIsMobile from '../../hooks/use-is-mobile';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import { isDirectoryRoute } from '../../lib/utils/route-utils';
import type { DirectoryListBoard } from '../../lib/utils/directory-list-utils';
import { useDirectoryList } from '../../hooks/use-directory-list';
import { type CommunityFreshnessState, isCommunityKnownOffline } from '../../lib/utils/community-freshness-utils';
import getShortAddress from '../../lib/get-short-address';
import { get5chanDeveloperBadge } from '../../lib/utils/author-display-utils';
import useCommunityOfflineStore from '../../stores/use-community-offline-store';
import useIsCommunityOffline from '../../hooks/use-is-community-offline';
import { useNowSeconds } from '../../hooks/use-now-seconds';
import { useVoteTally } from '../../hooks/use-vote-tally';
import { type DirectoryVoteOutcome, useDirectoryVote } from '../../hooks/use-directory-vote';
import { rankDirectoryBoardsByVoteTally, type RankedDirectoryVoteBoard } from '../../lib/directory-vote-ranking';
import { isTestnetVotingChain, TESTNET_PASS_FAUCET_URL } from '../../lib/pubsub-voter';
import { useDirectoryBoardRequirements } from '../../hooks/use-directory-board-requirements';
import {
  getDirectoryBoardRequirementLabel,
  getDirectoryBoardRequirementSetting,
  getUnmetDirectoryBoardRequirements,
  type DirectoryBoardRequirement,
} from '../../lib/directory-board-requirements';
import postStyles from '../../components/post-styles';
import styles from '../../components/directory-layout';

const DIRECTORY_STATUS_CHECK_LIMIT = 5;
const DIRECTORY_STATUS_UNAVAILABLE_MARKER = '\u2014';

const computeBoardStatus = (
  communityState: CommunityFreshnessState | undefined,
  offlineState: CommunityFreshnessState | undefined,
  nowSeconds: number,
  isOffline: boolean,
  isOnlineStatusLoading: boolean,
): 'online' | 'offline' | 'loading' | 'unknown' => {
  const freshnessState = {
    state: communityState?.state ?? offlineState?.state,
    syncState: communityState?.syncState,
    updatedAt: communityState?.updatedAt ?? offlineState?.updatedAt,
    lastSuccessfulFetchAt: communityState?.lastSuccessfulFetchAt,
    lastRetriableError: communityState?.lastRetriableError,
  };

  if (isOffline || isCommunityKnownOffline(freshnessState, nowSeconds)) return 'offline';
  if (isOnlineStatusLoading) return 'loading';
  if (!freshnessState.updatedAt) return 'unknown';
  return 'online';
};

// Labels can contain commas in some languages, so a semicolon keeps the list readable.
const useRequirementList = () => {
  const { t } = useTranslation();
  return (requirements: DirectoryBoardRequirement[]) => requirements.map((requirement) => getDirectoryBoardRequirementLabel(t, requirement)).join('; ');
};

const PASS_LINK = '/pass';

const SUBMIT_BOARD_INPUT_ID = 'directory-submit-board';

const DirectoryDesktopTopControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.desktopNavLinks}>
    <div className={styles.navButtonGroup}>
      <span>
        [<ReturnButton address={communityAddress} />]
      </span>
      <BracketedCatalogButton address={communityAddress} />
      <span>
        [<BottomButton />]
      </span>
    </div>
  </div>
);

const DirectoryDesktopFooterControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.desktopFooterButtons}>
    <div className={styles.navButtonGroup}>
      <span>
        [<ReturnButton address={communityAddress} />]
      </span>
      <BracketedCatalogButton address={communityAddress} />
      <span>
        [<TopButton />]
      </span>
    </div>
  </div>
);

const DirectoryMobileTopControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.mobileNavLinks}>
    <div>
      <ReturnButton address={communityAddress} />
      <CatalogButton address={communityAddress} />
      <BottomButton />
    </div>
  </div>
);

const DirectoryMobileFooterControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.mobileFooterButtons}>
    <div>
      <ReturnButton address={communityAddress} />
      <CatalogButton address={communityAddress} />
      <TopButton />
    </div>
  </div>
);

/** What a board needs to host the directory; the record settings are what the submit form checks. */
const DirectoryRequirements = ({ boardIdentifier, requirements }: { boardIdentifier: string; requirements: DirectoryBoardRequirement[] }) => {
  const { t } = useTranslation();

  return (
    <div className={styles.requirements}>
      <div className={styles.requirementsTitle}>{t('directory_requirements_title', { boardIdentifier })}</div>
      <ul>
        {requirements.map((requirement) => {
          const setting = getDirectoryBoardRequirementSetting(requirement);
          return (
            <li key={setting}>
              {getDirectoryBoardRequirementLabel(t, requirement)} (<code className={styles.requirementSetting}>{setting}</code>)
              {/* The raw text the check compares against: /rules renders it as markdown, so text copied from there can differ. */}
              {requirement.type === 'rules' && (
                <ol>
                  {requirement.rules.map((rule, index) => (
                    <li key={index}>{rule}</li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
      <Trans i18nKey='directory_requirements_footnote' values={{ boardIdentifier }} components={{ rulesLink: <Link to={`/rules#${boardIdentifier}`} /> }} />
    </div>
  );
};

interface DirectorySubmitBoardFormProps {
  boardIdentifier: string;
  /** A board address to show in the open form, as the create board dialog links here. */
  initialAddress?: string;
  requirements: DirectoryBoardRequirement[];
  isBusy: boolean;
  isPending: boolean;
  onSubmit: (address: string) => Promise<boolean>;
}

/** Submitting a board is voting for it: the tally lists any board a Pass holder votes for. */
const DirectorySubmitBoardForm = ({ boardIdentifier, initialAddress, requirements, isBusy, isPending, onSubmit }: DirectorySubmitBoardFormProps) => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [isOpen, setIsOpen] = useState(Boolean(initialAddress));
  const [address, setAddress] = useState(initialAddress ?? '');

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!address.trim() || isBusy) return;
    if (await onSubmit(address)) setAddress('');
  };

  if (!isOpen) {
    const openButton = (
      <button type='button' className='button' onClick={() => setIsOpen(true)}>
        {t('directory_submit_board')}
      </button>
    );
    return <div className={styles.submitBoardToggle}>{isMobile ? openButton : <>[{openButton}]</>}</div>;
  }

  return (
    <>
      <form className={styles.submitBoardForm} onSubmit={handleSubmit}>
        <label htmlFor={SUBMIT_BOARD_INPUT_ID}>{t('directory_submit_board')}:</label>{' '}
        <input
          id={SUBMIT_BOARD_INPUT_ID}
          type='text'
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder='board.bso'
          autoComplete='off'
          autoCapitalize='off'
          autoCorrect='off'
          spellCheck={false}
          // The form mounts when the user opens it or a link brings an address, so take them straight to the field.
          autoFocus
        />{' '}
        [
        <button type='submit' className={styles.actionButton} disabled={isBusy} aria-label={t('upvote')} title={t('upvote')}>
          {isPending ? '...' : '+1'}
        </button>
        ]
      </form>
      <DirectoryRequirements boardIdentifier={boardIdentifier} requirements={requirements} />
    </>
  );
};

type VoteNotice = Exclude<DirectoryVoteOutcome, { status: 'voted' } | { status: 'withdrawn' } | { status: 'cancelled' }> & { boardAddress?: string };

const DirectoryVoteNotice = ({ notice, boardIdentifier, noContest }: { notice: VoteNotice; boardIdentifier: string; noContest: boolean }) => {
  const { t } = useTranslation();
  const formatRequirements = useRequirementList();

  let content;
  if (notice.status === 'ineligible') {
    content = (
      <Trans
        i18nKey={notice.testnet ? 'directory_vote_needs_test_pass' : 'directory_vote_needs_pass'}
        values={{ address: notice.address }}
        components={{
          address: <span className={styles.voteNoticeAddress} />,
          passLink: <Link to={PASS_LINK} />,
          faucetLink: <a href={TESTNET_PASS_FAUCET_URL} target='_blank' rel='noreferrer noopener' />,
        }}
      />
    );
  } else if (notice.status === 'unavailable') {
    content = noContest ? t('directory_voting_no_contest', { boardIdentifier }) : t('directory_voting_unavailable');
  } else if (notice.status === 'board-not-found') {
    content = t('directory_vote_board_not_found', { address: notice.boardAddress });
  } else if (notice.status === 'board-unreachable') {
    content = t('directory_vote_board_unreachable', { address: notice.boardAddress, interpolation: { escapeValue: false } });
  } else if (notice.status === 'board-ineligible') {
    content = t('directory_vote_board_ineligible', {
      address: notice.boardAddress,
      boardIdentifier,
      requirements: formatRequirements(notice.unmet),
      // React escapes the text; i18next escaping would show entities for apostrophes and slashes.
      interpolation: { escapeValue: false },
    });
  } else {
    content = t('directory_vote_failed', { error: notice.error.message });
  }

  return (
    <div className={styles.voteNotice} role='status'>
      {content}
    </div>
  );
};

interface DirectoryRowProps {
  rankedBoard: RankedDirectoryVoteBoard;
  requirements: DirectoryBoardRequirement[];
  nowSeconds: number;
  rank: number;
  isMobile: boolean;
  isVoted: boolean;
  isVotePending: boolean;
  isVotingBusy: boolean;
  onVote: () => void;
}

const DirectoryRow = ({ rankedBoard, requirements, nowSeconds, rank, isMobile, isVoted, isVotePending, isVotingBusy, onVote }: DirectoryRowProps) => {
  const { t } = useTranslation();
  const formatRequirements = useRequirementList();
  const { board, chainVerified, nameResolved, nominated, weight } = rankedBoard;
  const statusUnavailableReason = t('directory_status_unavailable_reason');
  const ownerAddress = board.owner;
  const ownerDisplay = ownerAddress ? getShortAddress(ownerAddress) || ownerAddress : undefined;
  const developerBadge = get5chanDeveloperBadge(ownerAddress);
  const shouldCheckStatus = rank <= DIRECTORY_STATUS_CHECK_LIMIT;
  // Beyond the status limit, only watch boards whose verification list the reader opens.
  const [showVerification, setShowVerification] = useState(false);
  // A name can move to a new key while a published list still has it under the old one, and the votes are for the key.
  const listedKey = useCommunityIdentifier(nominated ? board.address : undefined)?.publicKey;
  const address = listedKey && board.publicKey && listedKey !== board.publicKey ? board.publicKey : board.address;
  const communityIdentifier = useCommunityIdentifier(shouldCheckStatus || showVerification ? address : undefined);
  // Any wallet can sign a ballot, so a submitted board is not loaded before its votes are confirmed, unless the reader asks
  // for its verification list. A new vote has to be confirmed again, so the row shows whatever is loaded already.
  const onlyIfCached = Boolean(nominated) && !chainVerified && !showVerification;
  const community = useCommunity(communityIdentifier ? { community: communityIdentifier, onlyIfCached } : undefined);
  const isNotLoadedYet = onlyIfCached && !community?.updatedAt;
  const statusAddress = shouldCheckStatus && !isNotLoadedYet ? address : undefined;
  const { isOffline, isOnlineStatusLoading } = useIsCommunityOffline(statusAddress ? community : undefined, statusAddress);
  const offlineState = useCommunityOfflineStore((state) => (shouldCheckStatus ? state.communityOfflineState[address] : undefined));
  const onlineStatus = !shouldCheckStatus
    ? 'unavailable'
    : isNotLoadedYet
      ? 'unknown'
      : computeBoardStatus(community, offlineState, nowSeconds, isOffline, isOnlineStatusLoading);
  // An online board whose loaded record misses a requirement can't host the directory.
  const unmetRequirements =
    onlineStatus === 'online' && community?.updatedAt !== undefined
      ? getUnmetDirectoryBoardRequirements(requirements, { features: community.features, challenges: community.challenges, rules: community.rules })
      : [];
  const status = unmetRequirements.length > 0 ? 'ineligible' : onlineStatus;
  const ineligibleReason =
    unmetRequirements.length > 0
      ? t('directory_status_ineligible_reason', { requirements: formatRequirements(unmetRequirements), interpolation: { escapeValue: false } })
      : undefined;
  const boardLink = `/${address}`;
  const isVoteVerificationPending = weight !== undefined && (!chainVerified || nameResolved === false);
  const score = weight?.toString() ?? board.score ?? DIRECTORY_STATUS_UNAVAILABLE_MARKER;

  return (
    <tr className={`${styles.dirRow} ${rank % 2 === 1 ? styles.rowOdd : ''}`}>
      <td className={styles.numberCell}>{rank}</td>
      <td className={styles.boardCol}>
        {/* Mobile drops the View action, so the address itself opens the board. */}
        {isMobile ? (
          <Link to={boardLink} className={styles.viewLink}>
            {board.address}
          </Link>
        ) : (
          board.address
        )}
        <BoardVerification community={communityIdentifier ? community : undefined} disclosure={{ open: showVerification, onToggle: setShowVerification }} />
      </td>
      {!isMobile && (
        <td className={styles.ownerCell}>
          <span className={developerBadge ? `${styles.ownerName} ${postStyles.capcodeAdmin}` : undefined}>
            {ownerDisplay ?? t('directory_owner_anonymous')}
            {developerBadge && (
              <>
                {' '}
                <span className={styles.ownerCapcode}>
                  ## {developerBadge.label} <span className={`${postStyles.capcodeIcon} ${postStyles.capcodeAdminIcon}`} title={developerBadge.title} />
                </span>
              </>
            )}
          </span>
        </td>
      )}
      <td className={styles.statusCell}>
        {status === 'unavailable' ? (
          <span className={styles.statusUnavailable}>
            {DIRECTORY_STATUS_UNAVAILABLE_MARKER}
            <Tooltip content={statusUnavailableReason}>
              <button type='button' className={styles.statusUnavailableHelp} aria-label={statusUnavailableReason} tabIndex={0}>
                ?
              </button>
            </Tooltip>
          </span>
        ) : status === 'loading' ? (
          <span className={styles.statusLoading}>
            <LoadingEllipsis centered string={t('loading')} />
          </span>
        ) : status === 'unknown' ? (
          <span className={styles.statusUnavailable}>{DIRECTORY_STATUS_UNAVAILABLE_MARKER}</span>
        ) : status === 'ineligible' ? (
          <span className={styles.statusOffline}>
            {t('directory_status_ineligible')}
            <Tooltip content={ineligibleReason}>
              <button type='button' className={styles.statusUnavailableHelp} aria-label={ineligibleReason} tabIndex={0}>
                ?
              </button>
            </Tooltip>
          </span>
        ) : (
          <span className={status === 'offline' ? styles.statusOffline : styles.statusOnline}>
            {t(status === 'offline' ? 'directory_status_offline' : 'directory_status_online')}
          </span>
        )}
      </td>
      <td className={styles.scoreCell}>
        <span className={styles.scoreValue} data-score-verification={weight === undefined ? 'fallback' : isVoteVerificationPending ? 'pending' : 'verified'}>
          {score}
          {isVoteVerificationPending && (
            <sup className={styles.scorePending} title={t('pending')} aria-label={t('pending')}>
              ?
            </sup>
          )}
        </span>
      </td>
      <td className={styles.actionsCell}>
        [
        <button
          type='button'
          className={styles.actionButton}
          onClick={onVote}
          disabled={isVotingBusy}
          aria-pressed={isVoted}
          aria-label={isVoted ? t('directory_unvote') : t('upvote')}
          title={isVoted ? t('directory_unvote') : t('upvote')}
        >
          {isVotePending ? '...' : isVoted ? t('directory_unvote') : '+1'}
        </button>
        ]
        {!isMobile && (
          <>
            {' '}
            [
            <Link to={boardLink} className={styles.viewLink}>
              {t('view')}
            </Link>
            ]
          </>
        )}
      </td>
    </tr>
  );
};

const Directory = () => {
  const { t } = useTranslation();
  const params = useParams();
  const boardIdentifier = params.boardIdentifier;
  const directories = useDirectories();
  const [searchParams] = useSearchParams();
  const submitAddress = searchParams.get('submit')?.trim() || undefined;
  const isValidDirectoryCode = !!boardIdentifier && isDirectoryRoute(boardIdentifier, directories);
  // This page ranks the published boards by the live tally itself, and marks the submitted ones.
  const { list, loading } = useDirectoryList(isValidDirectoryCode ? boardIdentifier : undefined, { withVotes: false });
  const communityAddress = useResolvedCommunityAddress();
  const nowSeconds = useNowSeconds();
  const voteTally = useVoteTally(isValidDirectoryCode ? boardIdentifier : undefined);
  const tally = voteTally.state === 'ready' ? voteTally.tally : undefined;
  const isTestnetVote = !!voteTally.criteria && isTestnetVotingChain(voteTally.criteria.bucketChainId);
  const { votedCommunity, pendingVote, toggleVote, voteForAddress, submitBoard } = useDirectoryVote(voteTally);
  // By the account that cast the vote: the page stays open when the user switches accounts, and that one can vote meanwhile.
  const accountId = useAccount()?.id ?? '';
  const [voteNotices, setVoteNotices] = useState<Record<string, VoteNotice | undefined>>({});
  const voteNotice = voteNotices[accountId];
  const setVoteNotice = (notice: VoteNotice | undefined) => setVoteNotices((current) => ({ ...current, [accountId]: notice }));
  // Phones have no room for the owner column.
  const isMobile = useIsMobile();

  const ranked = useMemo(() => (list ? rankDirectoryBoardsByVoteTally(list.boards, tally, { orderByVotes: !isTestnetVote }) : []), [list, tally, isTestnetVote]);
  const requirements = useDirectoryBoardRequirements(list);
  const directoryTitle = list?.title || (boardIdentifier ? `/${boardIdentifier}/ - ${t('directory')}` : t('directory'));

  useEffect(() => {
    if (!isValidDirectoryCode) return;
    document.title = `${directoryTitle} - 5chan`;
  }, [directoryTitle, isValidDirectoryCode]);

  if (!isValidDirectoryCode) {
    return <Navigate to='/not-found' replace />;
  }

  const showVoteOutcome = (outcome: DirectoryVoteOutcome, boardAddress?: string) => {
    if (outcome.status === 'voted' || outcome.status === 'withdrawn') return true;
    if (outcome.status === 'cancelled') return false;
    setVoteNotice({ ...outcome, boardAddress });
    return false;
  };

  // A listed board may lack a public key; such rows match the stored vote by address (a name or the key itself) and resolve on click.
  const getRowKey = (board: DirectoryListBoard) => board.publicKey ?? board.address;
  const isVotedBoard = (board: DirectoryListBoard) =>
    !!votedCommunity && (board.publicKey ? board.publicKey === votedCommunity.publicKey : [votedCommunity.name, votedCommunity.publicKey].includes(board.address));

  const handleVote = async ({ board }: RankedDirectoryVoteBoard) => {
    setVoteNotice(undefined);
    if (votedCommunity && isVotedBoard(board)) return showVoteOutcome(await toggleVote(votedCommunity, getRowKey(board)));
    if (!board.publicKey) return showVoteOutcome(await voteForAddress(board.address, { source: 'row', key: getRowKey(board) }), board.address);
    return showVoteOutcome(await toggleVote({ name: board.address.includes('.') ? board.address : undefined, publicKey: board.publicKey }));
  };

  const handleSubmitBoard = async (address: string) => {
    setVoteNotice(undefined);
    return showVoteOutcome(await submitBoard(address, requirements), address.trim());
  };

  const isLoadingShell = loading && ranked.length === 0;
  const boardCount = ranked.length;
  // Not while the contest is being joined: until then the standing vote cannot be shown, and a click on its row would cast it again.
  const isVotingBusy = pendingVote !== undefined || voteTally.state === 'joining';

  return (
    <div id='top' className={`${styles.page} ${shouldShowSnow() ? styles.garland : ''}`} data-pubsub-vote-tally-state={voteTally.state}>
      <div className={styles.directoryNotice}>
        <Trans i18nKey='directory_footnote' components={{ passLink: <Link to={PASS_LINK} /> }} /> {t('directory_vote_lapse_notice')}
        {isTestnetVote && <> {t('directory_votes_testnet')}</>}
      </div>
      <DirectoryMobileTopControls communityAddress={communityAddress} />
      <hr className={styles.desktopDivider} />
      <DirectoryDesktopTopControls communityAddress={communityAddress} />
      <hr className={styles.divider} />
      {isLoadingShell ? (
        <h4 className={styles.directorySummary}>
          <LoadingEllipsis string={t('loading_directory')} />
        </h4>
      ) : ranked.length === 0 ? (
        <h4 className={styles.directorySummary}>{t('directory_empty')}</h4>
      ) : (
        <h4 className={styles.directorySummary}>{t('directory_heading', { boardIdentifier, count: boardCount })}</h4>
      )}
      {voteNotice && (
        <DirectoryVoteNotice notice={voteNotice} boardIdentifier={boardIdentifier!} noContest={voteTally.state === 'unavailable' && voteTally.reason === 'no-contest'} />
      )}

      {!isLoadingShell && ranked.length > 0 && (
        <>
          <table className={styles.flashListing}>
            <thead>
              <tr>
                <th className={styles.postblock} scope='col'>
                  No.
                </th>
                <th className={styles.postblock} scope='col'>
                  {t('directory_board')}
                </th>
                {!isMobile && (
                  <th className={styles.postblock} scope='col'>
                    {t('directory_owner')}
                  </th>
                )}
                <th className={styles.postblock} scope='col'>
                  {t('directory_status')}
                </th>
                <th className={styles.postblock} scope='col'>
                  {/* Testnet votes don't rank the list, so they must not read as its score. */}
                  {isTestnetVote ? t('directory_test_votes') : t('directory_score')}
                </th>
                <th className={styles.postblock} scope='col'>
                  {t('directory_vote')}
                </th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((rankedBoard, index) => (
                <DirectoryRow
                  key={rankedBoard.board.publicKey ?? rankedBoard.board.address}
                  rankedBoard={rankedBoard}
                  requirements={requirements}
                  nowSeconds={nowSeconds}
                  rank={index + 1}
                  isMobile={isMobile}
                  isVoted={isVotedBoard(rankedBoard.board)}
                  isVotePending={pendingVote?.source === 'row' && pendingVote.key === getRowKey(rankedBoard.board)}
                  isVotingBusy={isVotingBusy}
                  onVote={() => handleVote(rankedBoard)}
                />
              ))}
            </tbody>
          </table>
        </>
      )}

      {!isLoadingShell && (
        <DirectorySubmitBoardForm
          // Remounting opens the form again when a link brings another address.
          key={submitAddress}
          boardIdentifier={boardIdentifier!}
          initialAddress={submitAddress}
          requirements={requirements}
          isBusy={isVotingBusy}
          isPending={pendingVote?.source === 'form'}
          onSubmit={handleSubmitBoard}
        />
      )}

      <PageFooterDesktop firstRow={<DirectoryDesktopFooterControls communityAddress={communityAddress} />} styleRow={<ThreadFooterStyleRow />} />
      <PageFooterMobile>
        <DirectoryMobileFooterControls communityAddress={communityAddress} />
      </PageFooterMobile>
    </div>
  );
};

export default Directory;
