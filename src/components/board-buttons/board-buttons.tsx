import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAccount, useAccountComment, useComment, useSubscribe } from '@bitsocial/bitsocial-react-hooks';
import { isAllView, isCatalogView, isModView, isModQueueView, isPendingPostView, isPostPageView, isSubscriptionsView } from '../../lib/utils/view-utils';
import { usePostPageNumber } from '../../hooks/use-post-page-number';
import { useDirectories, useDirectoryByAddress, type DirectoryCommunity } from '../../hooks/use-directories';
import { useAccountCommunityAddresses } from '../../hooks/use-account-community-addresses';
import { useFilteredDirectoryAddresses } from '../../hooks/use-filtered-directory-addresses';
import { getBoardPath, getDirectoryCode, isDirectoryRoute } from '../../lib/utils/route-utils';
import {
  BOARD_CATEGORIES,
  getBoardCategoryFromSearch,
  getBoardListEntryLabel,
  getSavedMultiboardSlug,
  getSearchWithBoardCategory,
} from '../../lib/utils/board-category-utils';
import { canFilterBoardCategoryByNsfw } from '../../lib/utils/board-category-communities';
import { useBoardCategoryFromSearch, useSavedMultiboards } from '../../hooks/use-saved-multiboards';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import { useBoardHasArchive } from '../../hooks/use-board-has-archive';
import { useBoardSortType } from '../../hooks/use-board-sort-type';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import { useActiveAccountField } from '../../hooks/use-active-account-field';
import { useCommunityField } from '../../hooks/use-stable-community';
import { useIsBumpLimitReached } from '../../hooks/use-is-bump-limit-reached';
import { canEditBoardSettings } from '../../lib/utils/mod-access';
import { BUMP_ORDER_SORT_TYPE } from '../../lib/utils/board-sort-utils';
import type { CatalogSortType } from '../../lib/utils/catalog-sort';
import { normalizeAccountCommentIndex } from '../../lib/utils/account-comment-index-utils';
import useHiddenCatalogThreads from '../../hooks/use-hidden-catalog-threads';
import useCatalogFiltersStore from '../../stores/use-catalog-filters-store';
import useCatalogStyleStore from '../../stores/use-catalog-style-store';
import useFeedResetStore from '../../stores/use-feed-reset-store';
import useHiddenCatalogThreadsStore from '../../stores/use-hidden-catalog-threads-store';
import useSortingStore from '../../stores/use-sorting-store';
import useAllFeedFilterStore from '../../stores/use-all-feed-filter-store';
import useMultiboardModalStore from '../../stores/use-multiboard-modal-store';
import useModQueueStore from '../../stores/use-mod-queue-store';
import useFeedViewSettingsStore from '../../stores/use-feed-view-settings-store';
import useThreadLiveUpdatesStore, { type ThreadUpdaterStatus } from '../../stores/use-thread-live-updates-store';
import useCountLinksInReplies from '../../hooks/use-count-links-in-replies';
import useOptimisticReplyCount from '../../hooks/use-optimistic-reply-count';
import useIsMobile from '../../hooks/use-is-mobile';
import useTimeFilter from '../../hooks/use-time-filter';
import CatalogFilters from '../catalog-filters';
import CatalogSearch from '../catalog-search';
import CopyErrorLabel from '../copy-error-label';
import Tooltip from '../tooltip';
import { ModQueueButton } from '../mod-queue-button';
import { isCommentArchived } from '../../lib/utils/comment-moderation-utils';
import { getExplicitTimeFilterValueFromSearch, getSearchWithTimeFilter, getTimeFilterOptionLabel } from '../../lib/utils/time-filter-utils';
import { shouldShowCatalogButton } from './catalog-button-utils';
import styles from './board-buttons.module.css';
import capitalize from 'lodash/capitalize';

interface BoardButtonsProps {
  address?: string | undefined;
  isInAllView?: boolean;
  isInCatalogView?: boolean;
  isInSubscriptionsView?: boolean;
  isInModView?: boolean;
  isInModQueueView?: boolean;
  isTopbar?: boolean;
}

const EMPTY_COMMUNITY_ADDRESSES: string[] = [];

const getMultiboardPath = ({
  isInAllView,
  isInCatalogView,
  isInSubscriptionsView,
  isInModView,
}: Pick<BoardButtonsProps, 'isInAllView' | 'isInCatalogView' | 'isInSubscriptionsView' | 'isInModView'>) => {
  if (isInAllView) {
    return isInCatalogView ? '/all/catalog' : '/all';
  }
  if (isInSubscriptionsView) {
    return isInCatalogView ? '/subs/catalog' : '/subs';
  }
  if (isInModView) {
    return isInCatalogView ? '/mod/catalog' : '/mod';
  }

  return null;
};

export const CatalogButton = ({ address, isInAllView, isInSubscriptionsView, isInModView }: BoardButtonsProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const params = useParams();
  const directories = useDirectories();

  if (!shouldShowCatalogButton(params.boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView })) {
    return null;
  }

  const createCatalogLink = () => {
    const multiboardPath = getMultiboardPath({ isInAllView, isInCatalogView: true, isInSubscriptionsView, isInModView });
    if (multiboardPath) {
      return {
        pathname: multiboardPath,
        // A default window stays out of the URL, so it can change with the category.
        search: getSearchWithTimeFilter(location.search, getExplicitTimeFilterValueFromSearch(location.search)),
      };
    }
    let boardPath = '';
    if (address) {
      boardPath = getBoardPath(address, directories);
    } else if (Array.isArray(directories) && directories.length > 0 && directories[0]?.address) {
      boardPath = getBoardPath(directories[0].address, directories);
    }
    return `/${boardPath}/catalog`;
  };

  return (
    <Link className='button' to={createCatalogLink()}>
      {t('catalog')}
    </Link>
  );
};

export const BracketedCatalogButton = ({ address, isInAllView, isInSubscriptionsView, isInModView }: BoardButtonsProps) => {
  const params = useParams();
  const directories = useDirectories();
  if (!shouldShowCatalogButton(params.boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView })) {
    return null;
  }

  return (
    <span>
      [<CatalogButton address={address} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
    </span>
  );
};

export const ArchiveButton = ({ address, isInAllView, isInSubscriptionsView, isInModView }: BoardButtonsProps) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const directories = useDirectories();
  const boardHasArchive = useBoardHasArchive(address);

  const isInvalidArchiveContext = isInAllView || isInSubscriptionsView || isInModView;
  const boardIdentifier = params.boardIdentifier;
  const archiveBoardIdentifier = address ? getBoardPath(address, directories) : boardIdentifier ? getBoardPath(boardIdentifier, directories) : '';
  const archivePath = archiveBoardIdentifier ? `/${archiveBoardIdentifier}/archive` : '';

  if (isInvalidArchiveContext || !archivePath || !boardHasArchive) {
    return null;
  }

  return (
    <button type='button' className='button' onClick={() => navigate(archivePath)}>
      {t('archive')}
    </button>
  );
};

const getDirectoryCodeOfAddress = (address: string | undefined, directories: DirectoryCommunity[]) => {
  const directory = address ? directories.find((entry) => entry.address === address) : undefined;
  return directory ? (getDirectoryCode(directory) ?? undefined) : undefined;
};

const SubscribeButton = ({ address }: BoardButtonsProps) => {
  const { t } = useTranslation();
  const { subscribed, subscribe, unsubscribe } = useSubscribe({ communityAddress: address });

  return (
    <button type='button' className='button' onClick={subscribed ? unsubscribe : subscribe}>
      {subscribed ? t('unsubscribe') : t('subscribe')}
    </button>
  );
};

// Saves the board in a multiboard: by its code on a directory board's route, so the multiboard follows the
// directory's winner, else by its address. A multiboard holding the board by its other identifier counts too.
const AddToMultiboardButton = ({ address }: BoardButtonsProps) => {
  const { t } = useTranslation();
  const params = useParams();
  const directories = useDirectories();
  const openAddToMultiboard = useMultiboardModalStore((state) => state.openAddToMultiboard);
  const boardIdentifier = params.boardIdentifier;
  const code = boardIdentifier && isDirectoryRoute(boardIdentifier, directories) ? boardIdentifier : undefined;
  const board = code ?? address;
  if (!board) return null;
  const aliases = [code ? address : getDirectoryCodeOfAddress(address, directories)].filter((alias): alias is string => !!alias && alias !== board);

  return (
    <button type='button' className='button' onClick={() => openAddToMultiboard(board, getBoardListEntryLabel(board), aliases)}>
      {t('add_to_multiboard')}
    </button>
  );
};

const BoardSettingsButton = ({ address, isMobile = false }: { address?: string; isMobile?: boolean }) => {
  const { t } = useTranslation();
  const directories = useDirectories();
  const accountAddress = useActiveAccountField((account) => account?.author?.address);
  const accountRole = useCommunityField(address, (community) => (accountAddress ? community?.roles?.[accountAddress]?.role : undefined));
  // pkc-js only exposes private settings to the node that hosts the board.
  const isHostedOnConnectedNode = useCommunityField(address, (community) => Boolean(community?.settings));

  if (!address || !canEditBoardSettings(accountRole, Boolean(isHostedOnConnectedNode))) {
    return null;
  }

  const link = (
    <Link className='button' to={`/${getBoardPath(address, directories)}/board-settings`}>
      {t('board_settings')}
    </Link>
  );
  return isMobile ? link : <> [{link}]</>;
};

export const ReturnButton = ({ address, isInAllView, isInSubscriptionsView, isInModView, isInModQueueView }: BoardButtonsProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const params = useParams();
  const directories = useDirectories();

  const createReturnLink = () => {
    if (isInModQueueView) {
      // If in mod queue view, return to /mod or /:boardIdentifier
      if (params?.boardIdentifier) {
        return `/${params.boardIdentifier}`;
      }
      return `/mod`;
    }
    const multiboardPath = getMultiboardPath({ isInAllView, isInCatalogView: false, isInSubscriptionsView, isInModView });
    if (multiboardPath) {
      return {
        pathname: multiboardPath,
        search: getSearchWithTimeFilter(location.search, getExplicitTimeFilterValueFromSearch(location.search), { removeKeys: ['q'] }),
      };
    }
    let boardPath = '';
    if (address) {
      boardPath = getBoardPath(address, directories);
    } else if (Array.isArray(directories) && directories.length > 0 && directories[0]?.address) {
      boardPath = getBoardPath(directories[0].address, directories);
    }
    return `/${boardPath}`;
  };

  return (
    <Link className='button' to={createReturnLink()}>
      {t('return')}
    </Link>
  );
};

const DirectoryButton = () => {
  const { t } = useTranslation();
  const params = useParams();
  const directories = useDirectories();
  const boardIdentifier = params.boardIdentifier;

  if (!boardIdentifier || !isDirectoryRoute(boardIdentifier, directories)) {
    return null;
  }

  return (
    <Link className='button' to={`/${boardIdentifier}/directory`}>
      {t('directory')}
    </Link>
  );
};

export const RefreshButton = () => {
  const { t } = useTranslation();
  const reset = useFeedResetStore((state) => state.reset);
  return (
    <button type='button' className='button' onClick={() => reset && reset()}>
      {t('refresh')}
    </button>
  );
};

const HiddenCatalogThreadsToggle = ({
  address,
  isInAllView = false,
  isInCatalogView = false,
  isInSubscriptionsView = false,
  isInModView = false,
  isMobilePlacement = false,
}: BoardButtonsProps & { isMobilePlacement?: boolean }) => {
  const account = useAccount();
  const accountCommunityAddresses = useAccountCommunityAddresses();
  const filteredDirectoryAddresses = useFilteredDirectoryAddresses(getBoardCategoryFromSearch(useLocation().search)?.slug);
  const sortType = useSortingStore((state) => state.sortType);
  const toggleShownScopeKey = useHiddenCatalogThreadsStore((state) => state.toggleShownScopeKey);
  let communityAddresses: string[];
  if (isInAllView) {
    communityAddresses = filteredDirectoryAddresses;
  } else if (isInSubscriptionsView) {
    communityAddresses = account?.subscriptions?.filter(Boolean) || EMPTY_COMMUNITY_ADDRESSES;
  } else if (isInModView) {
    communityAddresses = accountCommunityAddresses;
  } else {
    communityAddresses = address ? [address] : EMPTY_COMMUNITY_ADDRESSES;
  }
  const { hiddenCatalogThreads, isLoadingHiddenCatalogThreads, scopeKey } = useHiddenCatalogThreads({
    communityAddresses,
    sortType,
  });
  const storedHiddenThreadsCount = useHiddenCatalogThreadsStore((state) => state.scopeHiddenThreadsCounts[scopeKey] || 0);
  const hiddenThreadsCount = Math.max(hiddenCatalogThreads.length, storedHiddenThreadsCount);
  const requestedShowHiddenThreads = useHiddenCatalogThreadsStore((state) => state.shownScopeKey === scopeKey);
  const showHiddenThreads = requestedShowHiddenThreads && (hiddenThreadsCount > 0 || isLoadingHiddenCatalogThreads);

  if (!isInCatalogView || hiddenThreadsCount === 0) {
    return null;
  }

  return (
    <span
      className={`${styles.hiddenCatalogThreadsToggle} ${isMobilePlacement ? styles.mobileHiddenCatalogThreadsToggle : styles.desktopHiddenCatalogThreadsToggle}`}
      data-testid='hidden-threads-control'
      data-placement={isMobilePlacement ? 'mobile' : 'desktop'}
    >
      &mdash; Hidden threads: <strong>{hiddenThreadsCount}</strong> [
      <button type='button' className={styles.hiddenCatalogThreadsToggleAction} data-testid='hidden-threads-toggle' onClick={() => toggleShownScopeKey(scopeKey)}>
        {showHiddenThreads ? 'Back' : 'Show'}
      </button>
      ]
    </span>
  );
};

export const UpdateButton = () => {
  const { t } = useTranslation();
  const forceUpdate = useThreadLiveUpdatesStore((state) => state.forceUpdate);
  return (
    <button type='button' className='button' onClick={forceUpdate}>
      {t('update')}
    </button>
  );
};

export const AutoButton = () => {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const autoUpdateEnabled = useThreadLiveUpdatesStore((state) => state.enabled);
  const setAutoUpdateEnabled = useThreadLiveUpdatesStore((state) => state.setEnabled);
  return (
    <label className={isMobile ? 'button' : undefined}>
      <input
        type='checkbox'
        aria-label={t('Auto')}
        title={t('fetch_new_replies_automatically')}
        className={styles.autoCheckbox}
        checked={autoUpdateEnabled}
        onChange={(event) => setAutoUpdateEnabled(event.target.checked)}
      />{' '}
      {t('Auto')}
    </label>
  );
};

const getThreadUpdateStatusText = (status: ThreadUpdaterStatus, t: TFunction): string => {
  switch (status.type) {
    case 'countdown':
      return String(status.seconds);
    case 'updating':
      return t('thread_update_updating');
    case 'no-new-posts':
      return t('thread_update_no_new_posts');
    case 'new-posts':
      return status.count === 1 ? t('thread_update_new_post') : t('thread_update_new_posts', { count: status.count });
    case 'error':
      if (status.reason === 'archived') return t('thread_update_thread_archived');
      if (status.reason === 'deleted') return t('thread_update_thread_deleted');
      return t('thread_update_connection_error');
    default:
      return '';
  }
};

/** The Update/Auto result shown next to the controls: a countdown, progress, or the last outcome. */
export const ThreadUpdateStatus = ({ isMobile = false }: { isMobile?: boolean }) => {
  const { t } = useTranslation();
  const status = useThreadLiveUpdatesStore((state) => state.status);
  const isThreadDead = useThreadLiveUpdatesStore((state) => state.deadReason !== undefined);
  const text = getThreadUpdateStatusText(status, t);
  // Mobile reserves the line so the controls do not jump while the status changes; a dead thread has no controls.
  if (!text && (!isMobile || isThreadDead)) return null;

  let content: React.ReactNode = text;
  if (status.type === 'error' && status.reason === 'connection') {
    const { error } = status;
    content = <CopyErrorLabel label={text} getError={() => error} />;
  } else if (status.type === 'error') {
    content = <span className={styles.threadUpdateError}>{text}</span>;
  }
  if (isMobile)
    return (
      <div className={`${styles.threadUpdateStatus} ${styles.mobileThreadUpdateStatus}`} data-testid='thread-update-status'>
        {content}
      </div>
    );
  return (
    <span className={styles.threadUpdateStatus} data-testid='thread-update-status'>
      {content}
    </span>
  );
};

const scrollToBottom = () => {
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
};

export const BottomButton = () => {
  const { t } = useTranslation();
  return (
    <button type='button' className='button' onClick={scrollToBottom}>
      {t('bottom')}
    </button>
  );
};

const scrollToTop = () => {
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
};

export const TopButton = () => {
  const { t } = useTranslation();
  return (
    <button type='button' className='button' onClick={scrollToTop}>
      {t('top')}
    </button>
  );
};

/** `address` is the single board shown; the first option is that board's own thread order. */
const SortOptions = ({ address }: { address?: string }) => {
  const { t } = useTranslation();
  const { sortType, setSortType } = useSortingStore();
  const boardSortType = useBoardSortType(address);

  const handleSortChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    const type = event.target.value as CatalogSortType;
    setSortType(type);
  };
  return (
    <>
      <span>{t('sort_by')}:</span>&nbsp;
      <select className='capitalize' value={sortType} onChange={handleSortChange}>
        <option value='active'>{boardSortType === BUMP_ORDER_SORT_TYPE ? t('bump_order') : boardSortType}</option>
        <option value='lastReply'>{t('last_reply')}</option>
        <option value='new'>{t('creation_date')}</option>
        <option value='replyCount'>{t('reply_count')}</option>
      </select>
    </>
  );
};

const ImageSizeOptions = () => {
  const { t } = useTranslation();
  const { imageSize, setImageSize } = useCatalogStyleStore();

  return (
    <>
      <span>{t('image_size')}:</span>&nbsp;
      <select className='capitalize' value={imageSize} onChange={(e) => setImageSize(e.target.value as 'Small' | 'Large')}>
        <option value='Small'>{t('small')}</option>
        <option value='Large'>{t('large')}</option>
      </select>
    </>
  );
};

const MAX_ALERT_THRESHOLD = 10000; // Maximum threshold value in minutes (~166 hours)

const ModQueueAlertThreshold = () => {
  const { t } = useTranslation();
  const { alertThresholdValue, alertThresholdUnit, setAlertThreshold } = useModQueueStore();

  const handleThresholdChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const inputValue = e.target.value.trim();

    // Handle empty input - allow it temporarily for better UX
    if (inputValue === '') {
      return;
    }

    // Parse safely
    const parsedValue = parseInt(inputValue, 10);

    // Default to 1 if invalid or NaN
    if (isNaN(parsedValue) || parsedValue < 1) {
      setAlertThreshold(1, alertThresholdUnit);
      return;
    }

    // Convert to minutes for clamping, then convert back to current unit
    const valueInMinutes = alertThresholdUnit === 'hours' ? parsedValue * 60 : parsedValue;
    const clampedMinutes = Math.min(valueInMinutes, MAX_ALERT_THRESHOLD);
    const finalValue = alertThresholdUnit === 'hours' ? Math.round(clampedMinutes / 60) : clampedMinutes;

    setAlertThreshold(finalValue, alertThresholdUnit);
  };

  const handleThresholdBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    const inputValue = e.target.value.trim();

    // If empty or invalid, restore to current value or default to 1
    if (inputValue === '' || isNaN(parseInt(inputValue, 10))) {
      const safeValue = alertThresholdValue >= 1 ? alertThresholdValue : 1;
      setAlertThreshold(safeValue, alertThresholdUnit);
    }
  };

  return (
    <div className={styles.modQueueControls}>
      <label>
        {t('alert_threshold')}:
        <input
          type='number'
          aria-label={t('alert_threshold')}
          min='1'
          step='1'
          value={alertThresholdValue}
          onChange={handleThresholdChange}
          onBlur={handleThresholdBlur}
          className={styles.alertThresholdInput}
        />
        <select
          value={alertThresholdUnit}
          onChange={(e) => {
            const newUnit = e.target.value as 'hours' | 'minutes';
            const newValue =
              alertThresholdUnit === 'hours' && newUnit === 'minutes'
                ? alertThresholdValue * 60
                : alertThresholdUnit === 'minutes' && newUnit === 'hours'
                  ? Math.round(alertThresholdValue / 60)
                  : alertThresholdValue;
            setAlertThreshold(Math.max(1, newValue), newUnit);
          }}
        >
          <option value='minutes'>{t('minutes')}</option>
          <option value='hours'>{t('hours')}</option>
        </select>
      </label>
    </div>
  );
};

const ModQueueViewSelector = () => {
  const { t } = useTranslation();
  const { viewMode, setViewMode } = useModQueueStore();
  return (
    <div className={styles.modQueueControls}>
      <label>
        {t('modQueue.viewLabel')}:
        <select value={viewMode} onChange={(e) => setViewMode(e.target.value as 'compact' | 'feed')}>
          <option value='compact'>{t('modQueue.compact')}</option>
          <option value='feed'>{t('modQueue.feed')}</option>
        </select>
      </label>
    </div>
  );
};

const ShowOPCommentOption = () => {
  const { t } = useTranslation();
  const { showOPComment, setShowOPComment } = useCatalogStyleStore();

  return (
    <>
      <span>{t('show_op_comment')}:</span>&nbsp;
      <select className='capitalize' value={showOPComment ? 'On' : 'Off'} onChange={(e) => setShowOPComment(e.target.value === 'On')}>
        <option value='Off'>{t('off')}</option>
        <option value='On'>{t('on')}</option>
      </select>
    </>
  );
};

const TimeFilter = ({ isInAllView, isInCatalogView, isInSubscriptionsView, isInModView, isTopbar = false }: BoardButtonsProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { lastVisitTimeFilterName, timeFilterValue, timeFilterValues } = useTimeFilter();
  const multiboardPath = getMultiboardPath({ isInAllView, isInCatalogView, isInSubscriptionsView, isInModView });

  if (!multiboardPath) {
    return null;
  }

  const changeTimeFilter = (event: React.ChangeEvent<HTMLSelectElement>) => {
    navigate({
      pathname: multiboardPath,
      search: getSearchWithTimeFilter(location.search, event.target.value),
    });
  };

  return (
    <>
      {!isTopbar && (
        <>
          <span>{t('filter')}:</span>&nbsp;
        </>
      )}
      <select onChange={changeTimeFilter} className={[styles.feedName, styles.menuItem, 'capitalize'].join(' ')} value={timeFilterValue}>
        {timeFilterValues.map((value) => (
          <option key={value} value={value}>
            {getTimeFilterOptionLabel(value, lastVisitTimeFilterName)}
          </option>
        ))}
      </select>
    </>
  );
};

// The category select's entry that opens the board picker. Never a category slug or a valid board list.
const CUSTOM_CATEGORY_OPTION = '__custom__';

const AllFeedFilter = () => {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { filter, setFilter } = useAllFeedFilterStore();
  const openMultiboardEditor = useMultiboardModalStore((state) => state.openMultiboardEditor);
  const savedMultiboards = useSavedMultiboards();
  const directories = useDirectories();
  const category = useBoardCategoryFromSearch(location.search);
  // An unsaved board list shows as Add Custom…; [Edit] under the title reopens its picker.
  const categoryValue = category?.custom ? CUSTOM_CATEGORY_OPTION : (category?.slug ?? '');

  return (
    <>
      <span>{t('show')}:</span>&nbsp;
      {canFilterBoardCategoryByNsfw(directories, category) && (
        <>
          <select className='capitalize' value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'nsfw' | 'sfw')}>
            <option value='all'>{t('all_boards')}</option>
            <option value='nsfw'>{t('nsfw_boards_only')}</option>
            <option value='sfw'>{t('worksafe_boards_only')}</option>
          </select>{' '}
        </>
      )}
      <select
        aria-label='Board category'
        value={categoryValue}
        onChange={(e) => {
          // The select stays on the current category until the picker navigates.
          if (e.target.value === CUSTOM_CATEGORY_OPTION) {
            openMultiboardEditor();
            return;
          }
          navigate({ pathname: location.pathname, search: getSearchWithBoardCategory(location.search, e.target.value || undefined) });
        }}
      >
        <option value=''>All Categories</option>
        {BOARD_CATEGORIES.map((boardCategory) => (
          <option key={boardCategory.slug} value={boardCategory.slug}>
            {boardCategory.name}
            {boardCategory.nsfw ? ' (NSFW)' : ''}
          </option>
        ))}
        {category?.savedId && !savedMultiboards.some((multiboard) => multiboard.id === category.savedId) && <option value={category.slug}>{category.name}</option>}
        {savedMultiboards.length > 0 && (
          <optgroup label='Custom Multiboards'>
            {savedMultiboards.map((multiboard) => (
              <option key={multiboard.id} value={getSavedMultiboardSlug(multiboard.id)}>
                {multiboard.name}
              </option>
            ))}
          </optgroup>
        )}
        <option value={CUSTOM_CATEGORY_OPTION}>Add Custom…</option>
      </select>
    </>
  );
};

export const MobileAllFeedFilter = () => (
  <div className={styles.mobileBoardButtons}>
    <hr />
    <div className={`${styles.options} ${styles.mobileAllFeedFilterPadding}`}>
      <AllFeedFilter />
    </div>
  </div>
);

export const MobileBoardButtons = () => {
  const params = useParams();
  const location = useLocation();
  const isInAllView = isAllView(location.pathname);
  const isInCatalogView = isCatalogView(location.pathname, params);
  const isInPendingPostPage = isPendingPostView(location.pathname, params);
  const isInPostView = isPostPageView(location.pathname, params);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, useParams());
  const isInModView = isModView(location.pathname);
  const isInModQueueView = isModQueueView(location.pathname);
  const isThreadDead = useThreadLiveUpdatesStore((state) => state.deadReason !== undefined);

  const accountComment = useAccountComment({ commentIndex: normalizeAccountCommentIndex(params?.accountCommentIndex) });
  const resolvedAddress = useResolvedCommunityAddress();
  const communityAddress = resolvedAddress || accountComment?.communityAddress;

  const enableInfiniteScroll = useFeedViewSettingsStore((state) => state.enableInfiniteScroll);
  const isMultiboard = isInAllView || isInSubscriptionsView || isInModView;
  const showTimeFilter = isMultiboard;
  const effectiveInfiniteScroll = isMultiboard || enableInfiniteScroll;
  const showBottomButton = !effectiveInfiniteScroll;

  const directories = useDirectories();
  const boardIdentifier = params.boardIdentifier;
  const showDirectoryButton = boardIdentifier && isDirectoryRoute(boardIdentifier, directories);
  const showCatalogButton = shouldShowCatalogButton(boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView });

  return (
    <div className={`${styles.mobileBoardButtons} ${!isInCatalogView ? styles.addMargin : ''}`}>
      {isInPostView || isInPendingPostPage ? (
        <>
          <ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          {showCatalogButton && (
            <CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          )}
          {showBottomButton && <BottomButton />}
          {isThreadDead ? (
            <ThreadUpdateStatus isMobile={true} />
          ) : (
            <div className={`${styles.secondRow} ${styles.threadSecondRow}`}>
              <UpdateButton />
              <AutoButton />
              <ThreadUpdateStatus isMobile={true} />
            </div>
          )}
        </>
      ) : isInModQueueView ? (
        <>
          <ReturnButton
            address={communityAddress}
            isInAllView={isInAllView}
            isInSubscriptionsView={isInSubscriptionsView}
            isInModView={isInModView}
            isInModQueueView={isInModQueueView}
          />
          <RefreshButton />
          <ModQueueAlertThreshold />
          <ModQueueViewSelector />
        </>
      ) : isInCatalogView ? (
        <>
          <ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          <ArchiveButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          {showBottomButton && <BottomButton />}
          <RefreshButton />
          <HiddenCatalogThreadsToggle
            address={communityAddress}
            isInAllView={isInAllView}
            isInCatalogView={isInCatalogView}
            isInSubscriptionsView={isInSubscriptionsView}
            isInModView={isInModView}
            isMobilePlacement={true}
          />
          <CatalogSearchResultsLabel />
          {(isInAllView || showTimeFilter || isInCatalogView) && (
            <>
              <hr />
              <div className={styles.options}>
                {(isInAllView || showTimeFilter) && (
                  <div>
                    {isInAllView && <AllFeedFilter />}{' '}
                    {showTimeFilter && (
                      <TimeFilter isInAllView={isInAllView} isInCatalogView={isInCatalogView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
                    )}
                  </div>
                )}
                {isInCatalogView && (
                  <div className={styles.mobileCatalogOptionsPadding}>
                    <SortOptions address={isMultiboard ? undefined : communityAddress} /> <ImageSizeOptions />
                    <ShowOPCommentOption /> <CatalogFilters /> <CatalogSearch />
                  </div>
                )}
              </div>
            </>
          )}
        </>
      ) : (
        <>
          {showBottomButton && <BottomButton />}
          {showCatalogButton && (
            <CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          )}
          <RefreshButton />
          <div className={styles.secondRow}>
            {showDirectoryButton && <DirectoryButton />}
            {!(isInAllView || isInSubscriptionsView || isInModView) && <SubscribeButton address={communityAddress} />}
            {!(isInAllView || isInSubscriptionsView || isInModView) && <AddToMultiboardButton address={communityAddress} />}
            {!(isInAllView || isInSubscriptionsView) && <ModQueueButton boardIdentifier={boardIdentifier} isMobile={true} />}
            {!isMultiboard && <BoardSettingsButton address={communityAddress} isMobile={true} />}
          </div>
          {showTimeFilter && (
            <>
              <hr />
              <div className={styles.options}>
                <div>
                  <TimeFilter isInAllView={isInAllView} isInCatalogView={isInCatalogView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
                </div>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
};

export const PostPageStats = () => {
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const commentCid = params?.commentCid as string | undefined;
  const resolvedAddress = useResolvedCommunityAddress();
  const accountComment = useAccountComment({ commentIndex: normalizeAccountCommentIndex(params?.accountCommentIndex) });
  const communityAddress = resolvedAddress || accountComment?.communityAddress;
  const communityIdentifier = useCommunityIdentifier(communityAddress);

  const comment = useComment({ commentCid, autoUpdate: false, community: communityIdentifier });
  const postCid = comment?.postCid ?? commentCid;
  const fetchedPost = useComment({ commentCid: postCid, autoUpdate: false, community: communityIdentifier });
  // Show the thread page's copy so the stats change with Update and Auto, not on their own.
  const threadPost = useThreadLiveUpdatesStore((state) => (postCid && state.threadPost?.cid === postCid ? state.threadPost : undefined));
  const post = threadPost ?? fetchedPost;

  const archived = isCommentArchived(post);
  const { closed, pinned } = post || {};
  const replyCount = useOptimisticReplyCount(post);
  const linkCount = useCountLinksInReplies(post);
  const directoryEntry = useDirectoryByAddress(communityAddress);
  const requirePostLinkIsMedia = directoryEntry?.features?.requirePostLinkIsMedia === true;
  const isBumpLimitReached = useIsBumpLimitReached(communityAddress, replyCount);

  const isThreadView = isPostPageView(location.pathname, params);
  const pageNumber = usePostPageNumber({
    communityAddress,
    postCid,
    enabled: isThreadView,
  });

  const displayReplyCount = replyCount !== undefined ? replyCount.toString() : '?';
  const replyCountLabel = isBumpLimitReached ? `${capitalize(t('replies'))} (${t('bump_limit_reached')})` : capitalize(t('replies'));
  const replyCountTooltip = replyCount !== undefined ? replyCountLabel : t('loading');

  return (
    <span>
      {pinned && `${capitalize(t('sticky'))} / `}
      {archived && `${capitalize(t('archived'))} / `}
      {closed && `${capitalize(t('closed'))} / `}
      {/* Italic past the bump limit, like 4chan's thread stats. */}
      <Tooltip content={replyCountTooltip}>{isBumpLimitReached ? <em>{displayReplyCount}</em> : displayReplyCount}</Tooltip> /{' '}
      <Tooltip content={capitalize(requirePostLinkIsMedia ? t('images') : t('links'))}>{linkCount?.toString()}</Tooltip>
      {isThreadView && (
        <>
          {' '}
          / <Tooltip content={pageNumber != null ? t('pagination.pageLabel') : t('loading')}>{pageNumber?.toString() ?? '?'}</Tooltip>
        </>
      )}
    </span>
  );
};

export const CatalogSearchResultsLabel = () => {
  const { t } = useTranslation();
  const { filteredCount, searchText } = useCatalogFiltersStore();

  if (searchText) {
    return (
      <span className={styles.filteredThreadsCount}>
        {' '}
        ({t('search_results_for')}: <strong>{searchText}</strong>)
      </span>
    );
  }

  if (filteredCount > 0) {
    return (
      <span className={styles.filteredThreadsCount}>
        {' '}
        ({t('filtered_threads')}: <strong>{filteredCount}</strong>)
      </span>
    );
  }

  return null;
};

export const DesktopBoardButtons = () => {
  const params = useParams();
  const location = useLocation();
  const accountComment = useAccountComment({ commentIndex: normalizeAccountCommentIndex(params?.accountCommentIndex) });
  const resolvedAddress = useResolvedCommunityAddress();
  const communityAddress = resolvedAddress || accountComment?.communityAddress;
  const isInCatalogView = isCatalogView(location.pathname, params);
  const isInAllView = isAllView(location.pathname);
  const isInPendingPostPage = isPendingPostView(location.pathname, params);
  const isInPostView = isPostPageView(location.pathname, params);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, useParams());
  const isInModView = isModView(location.pathname);
  const isInModQueueView = isModQueueView(location.pathname);
  const isThreadDead = useThreadLiveUpdatesStore((state) => state.deadReason !== undefined);

  const enableInfiniteScroll = useFeedViewSettingsStore((state) => state.enableInfiniteScroll);
  const isMultiboard = isInAllView || isInSubscriptionsView || isInModView;
  const showTimeFilter = isMultiboard;
  const effectiveInfiniteScroll = isMultiboard || enableInfiniteScroll;
  const showBottomButton = (isInCatalogView || isInPostView || isInPendingPostPage) && !effectiveInfiniteScroll;

  const directories = useDirectories();
  const boardIdentifier = params.boardIdentifier;
  const showDirectoryButton = boardIdentifier && isDirectoryRoute(boardIdentifier, directories);
  const showCatalogButton = shouldShowCatalogButton(boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView });
  const boardHasArchive = useBoardHasArchive(communityAddress);
  // Decided here because a hidden ArchiveButton would leave the brackets drawn around it empty
  const showArchiveButton = !isMultiboard && boardHasArchive;

  return (
    <>
      <hr />
      <div className={`${styles.desktopBoardButtons} ${isInCatalogView ? styles.catalogBoardButtons : ''}`}>
        {isInPostView || isInPendingPostPage ? (
          <>
            [<ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
            {showCatalogButton && (
              <>
                {' '}
                [<CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
              </>
            )}
            {showBottomButton && (
              <>
                {' '}
                [<BottomButton />]
              </>
            )}{' '}
            {!isThreadDead && (
              <>
                [<UpdateButton />] [<AutoButton />]{' '}
              </>
            )}
            <ThreadUpdateStatus />
            <span className={styles.rightSideButtons}>
              <PostPageStats />
            </span>
          </>
        ) : isInModQueueView ? (
          <>
            [
            <ReturnButton
              address={communityAddress}
              isInAllView={isInAllView}
              isInSubscriptionsView={isInSubscriptionsView}
              isInModView={isInModView}
              isInModQueueView={isInModQueueView}
            />
            ] [<RefreshButton />]
            <span className={styles.rightSideButtons}>
              <ModQueueAlertThreshold />
              <ModQueueViewSelector />
            </span>
          </>
        ) : (
          <>
            {isInCatalogView ? (
              <>
                [<ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
                {showArchiveButton && (
                  <>
                    {' '}
                    [<ArchiveButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
                  </>
                )}{' '}
              </>
            ) : (
              <>
                <SearchOPsBar />
                {showCatalogButton && (
                  <>
                    {' '}
                    [<CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
                  </>
                )}
                {showArchiveButton && (
                  <>
                    {' '}
                    [<ArchiveButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
                  </>
                )}{' '}
              </>
            )}
            {showBottomButton && (
              <>
                {' '}
                [<BottomButton />]
              </>
            )}{' '}
            [<RefreshButton />]
            {isInCatalogView && (
              <>
                {' '}
                <HiddenCatalogThreadsToggle
                  address={communityAddress}
                  isInAllView={isInAllView}
                  isInCatalogView={isInCatalogView}
                  isInSubscriptionsView={isInSubscriptionsView}
                  isInModView={isInModView}
                />
              </>
            )}
            {!(isInAllView || isInSubscriptionsView) && (
              <>
                {' '}
                <ModQueueButton boardIdentifier={boardIdentifier} isMobile={false} />
              </>
            )}
            {!isMultiboard && <BoardSettingsButton address={communityAddress} />}
            {isInCatalogView && <CatalogSearchResultsLabel />}
            <span className={styles.rightSideButtons}>
              {isInCatalogView && (
                <>
                  <SortOptions address={isMultiboard ? undefined : communityAddress} />
                  <ImageSizeOptions />
                  <ShowOPCommentOption />
                </>
              )}
              {isInAllView && <AllFeedFilter />}
              {showTimeFilter && (
                <TimeFilter isInAllView={isInAllView} isInCatalogView={isInCatalogView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
              )}
              {showDirectoryButton && (
                <>
                  [<DirectoryButton />]
                </>
              )}
              {showDirectoryButton && !(isInAllView || isInSubscriptionsView || isInModView) && ' '}
              {!(isInAllView || isInSubscriptionsView || isInModView) && (
                <>
                  [<SubscribeButton address={communityAddress} />] [<AddToMultiboardButton address={communityAddress} />]
                </>
              )}{' '}
              {isInCatalogView && (
                <>
                  [<CatalogFilters />] <CatalogSearch />
                </>
              )}
            </span>
          </>
        )}
      </div>
    </>
  );
};

const SearchOPsBar = () => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const params = useParams();
  const location = useLocation();
  const isInAllView = isAllView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, useParams());
  const isInModView = isModView(location.pathname);
  const directories = useDirectories();
  const resolvedAddress = useResolvedCommunityAddress();
  const boardPath = resolvedAddress ? getBoardPath(resolvedAddress, directories) : params?.boardIdentifier || params?.communityAddress;

  if (!shouldShowCatalogButton(params.boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView })) {
    return null;
  }

  const handleSearch = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      const searchQuery = (event.target as HTMLInputElement).value.trim();
      if (searchQuery) {
        const params = new URLSearchParams(location.search);
        params.set('q', searchQuery);
        const search = `?${params.toString()}`;

        if (isInAllView) {
          navigate({ pathname: '/all/catalog', search });
        } else if (isInSubscriptionsView) {
          navigate({ pathname: '/subs/catalog', search });
        } else if (isInModView) {
          navigate({ pathname: '/mod/catalog', search });
        } else {
          navigate(`/${boardPath}/catalog?q=${encodeURIComponent(searchQuery)}`);
        }
      }
    }
  };

  return (
    <input
      type='text'
      aria-label={t('search_ops_placeholder', 'Search OPs...')}
      placeholder={t('search_ops_placeholder', 'Search OPs...')}
      onKeyDown={handleSearch}
      className={styles.searchOPsInput}
    />
  );
};
