import { memo, useState } from 'react';
import capitalize from 'lodash/capitalize';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { useAccountComment, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { accountsStore as useAccountsStore } from '../../lib/bitsocial-internals/stores';
import getShortAddress from '../../lib/get-short-address';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import { useStableCommunity } from '../../hooks/use-stable-community';
import { isAllView, isSubscriptionsView, isModView } from '../../lib/utils/view-utils';
import { getDirectoryCode, isArchiveRoute, isDirectoryListRoute, isDirectoryRoute, isSearchDirectoryRoute, isSearchRoute } from '../../lib/utils/route-utils';
import { type BoardCategory, filterByBoardCategory, getBoardCategoryBoards, getBoardListEntryLabel } from '../../lib/utils/board-category-utils';
import { getSpecialBoardByAddress } from '../../lib/special-boards';
import { takeStaticShellBanner } from '../../lib/static-shell-banner';
import { getSearchPostStatus, MAX_SEARCH_QUERY_LENGTH, type SearchPostStatus } from '../../lib/search-navigation';
import { getSearchProvider } from '../../lib/search-providers';
import useSearchProviderStore from '../../stores/use-search-provider-store';
import useSearchSummaryStore from '../../stores/use-search-summary-store';
import useMultiboardModalStore from '../../stores/use-multiboard-modal-store';
import styles from './board-header.module.css';
import { useDirectories } from '../../hooks/use-directories';
import { useBoardCategoryFromSearch } from '../../hooks/use-saved-multiboards';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import { normalizeAccountCommentIndex } from '../../lib/utils/account-comment-index-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getPendingPostRoutePost } from '../../lib/utils/pending-post-route-state';
import useIsMobile from '../../hooks/use-is-mobile';
import useIsCommunityOffline from '../../hooks/use-is-community-offline';
import { shouldShowSnow } from '../../stores/use-special-theme-store';
import Tooltip from '../tooltip';
import { BANNERS } from '../../generated/asset-manifest';

// Production already ships the banner list in index.html for the first board frame.
// The dev server and the build-time renderer run without that script.
const banners = import.meta.env.DEV || import.meta.env.SSR ? BANNERS : (window.__FIVECHAN_BANNERS__ ?? []);

const ImageBanner = () => {
  const [banner] = useState(() => takeStaticShellBanner() ?? banners[Math.floor(Math.random() * banners.length)]);

  return <img src={banner} alt='' width={300} height={100} loading='eager' decoding='async' />;
};

// Separate component for offline indicator to isolate rerenders from sync lifecycle changes.
const OfflineIndicator = ({ communityAddress }: { communityAddress: string | undefined }) => {
  const communityIdentifier = useCommunityIdentifier(communityAddress);
  const community = useCommunity(communityIdentifier ? { community: communityIdentifier } : undefined);
  const { isOffline, isOnlineStatusLoading, offlineIconClass, offlineTitle } = useIsCommunityOffline(community, communityAddress);

  if (!isOffline && !isOnlineStatusLoading) {
    return null;
  }

  return (
    <span className={styles.offlineIconWrapper}>
      <Tooltip content={offlineTitle}>
        <span className={`${styles.offlineIcon} ${offlineIconClass}`} />
      </Tooltip>
    </span>
  );
};

/** ``5chan Search `query` N comments``, mirroring the hardcoded titles of the other multiboard views. */
const getSearchTitle = (query: string, total: number | null): string => {
  if (!query) return '5chan Search';
  if (total === null) return `5chan Search \`${query}\``;
  return `5chan Search \`${query}\` ${total} comments`;
};

const SearchProviderSubtitle = ({ query, postStatus }: { query: string; postStatus: SearchPostStatus }) => {
  const { t } = useTranslation();
  const selectedProviderId = useSearchProviderStore((state) => state.selectedProviderId);
  // Credit whoever answered: a failed indexer hands the query to the next one in the directory.
  const summary = useSearchSummaryStore((state) => (state.query === query && state.postStatus === postStatus ? state : undefined));
  const provider = getSearchProvider(summary?.providerId ?? selectedProviderId);

  // Nothing answered, so nothing to credit: the page is showing the unavailable-indexer error.
  if (summary?.status === 'failed') return null;

  // Plain text like the board address subtitle: the directory button is how you change indexer.
  return <span>{`${t('results_provided_by')} ${provider.name}`}</span>;
};

// A category multiboard's subtitle: its boards as the bracketed link row a boards bar uses, so each is one click away.
// A board listed by code links by code, so it follows the directory's winner; one listed by address stays on that
// board. A board list or saved multiboard adds [Edit], which opens the picker on its boards.
const BoardCategorySubtitle = ({ category }: { category: BoardCategory }) => {
  const { t } = useTranslation();
  const directories = useDirectories();
  const openMultiboardEditor = useMultiboardModalStore((state) => state.openMultiboardEditor);
  if (category.pending) return null;
  if (category.missing) return <span>{t('multiboard_not_saved')}</span>;

  const codeBoards = filterByBoardCategory(directories, category, getDirectoryCode);
  const listedAddresses = new Set(codeBoards.map((board) => board.address));
  const links = [
    ...codeBoards.map((board) => ({ key: board.address, to: `/${getDirectoryCode(board)}`, label: getDirectoryCode(board), title: board.title })),
    ...(category.addresses ?? [])
      .filter((address) => !listedAddresses.has(address))
      .map((address) => ({ key: address, to: `/${address}`, label: getBoardListEntryLabel(address), title: address })),
  ];
  const edit = () => (category.savedId ? openMultiboardEditor({ multiboardId: category.savedId }) : openMultiboardEditor({ boards: getBoardCategoryBoards(category) }));

  return (
    <span className={styles.boardCategoryList}>
      [
      {links.map((link, index) => (
        <span key={link.key}>
          {index > 0 && ' / '}
          <Link to={link.to} title={link.title}>
            {link.label}
          </Link>
        </span>
      ))}
      ]
      {(category.custom || category.savedId) && (
        <>
          {' '}
          [
          <button type='button' onClick={edit}>
            {capitalize(t('edit'))}
          </button>
          ]
        </>
      )}
    </span>
  );
};

// No props, so parent rerenders never change its output.
const BoardHeader = memo(() => {
  const { t } = useTranslation();
  const location = useLocation();
  const params = useParams();
  const navigate = useNavigate();
  const isInAllView = isAllView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, useParams());
  const isInModView = isModView(location.pathname);
  const isInArchiveView = isArchiveRoute(location.pathname);
  const isInDirectoryListView = isDirectoryListRoute(location.pathname);
  const isInSearchView = isSearchRoute(location.pathname);
  const isInSearchDirectoryView = isSearchDirectoryRoute(location.pathname);
  const [searchParams] = useSearchParams();
  const searchQuery = (searchParams.get('q') ?? '').trim().slice(0, MAX_SEARCH_QUERY_LENGTH);
  const searchPostStatus = getSearchPostStatus(searchParams.get('status'));
  const searchSummary = useSearchSummaryStore((state) => (state.query === searchQuery && state.postStatus === searchPostStatus ? state.total : null));
  const bannerKey = isInAllView ? 'all' : isInSubscriptionsView ? 'subscriptions' : isInModView ? 'mod' : isInSearchView ? 'search' : params.boardIdentifier || 'board';
  const accountComment = useAccountComment({ commentIndex: normalizeAccountCommentIndex(params?.accountCommentIndex) });
  const resolvedAddress = useResolvedCommunityAddress();
  const communityAddress = resolvedAddress || getCommentCommunityAddress(accountComment) || getCommentCommunityAddress(getPendingPostRoutePost(location.state));

  // Use stable community for display fields to avoid rerenders from updatingState
  const stableCommunity = useStableCommunity(communityAddress);
  const { address, shortAddress } = stableCommunity || {};

  const directories = useDirectories();

  // Directory-code routes (e.g. /biz) serve whichever board currently wins that directory,
  // so the subtitle explains that relationship instead of showing a bare address.
  const isDirectoryCodeRoute = !!params.boardIdentifier && isDirectoryRoute(params.boardIdentifier, directories);

  // Find matching community from default list to get its title
  const defaultCommunity = communityAddress ? directories.find((s) => s.address === communityAddress) : null;
  const specialBoard = getSpecialBoardByAddress(communityAddress);

  // Use accounts store with selector to only subscribe to subscriptions count
  const subscriptionsCount = useAccountsStore((state) => {
    const activeAccountId = state.activeAccountId;
    const activeAccount = activeAccountId ? state.accounts[activeAccountId] : undefined;
    return activeAccount?.subscriptions?.length || 0;
  });
  const subscriptionsSubtitle = t('subscriptions_subtitle', { count: subscriptionsCount });

  const allViewCategory = useBoardCategoryFromSearch(location.search);
  const boardCategory = isInAllView ? allViewCategory : undefined;

  const title = isInAllView
    ? boardCategory
      ? `/all/ - ${boardCategory.name}`
      : '/all/ - All 5chan Directories'
    : isInSubscriptionsView
      ? '/subs/ - Subscriptions'
      : isInModView
        ? '/mod/ - Boards You Moderate'
        : isInSearchDirectoryView
          ? '/search/ - 5chan Search'
          : isInSearchView
            ? getSearchTitle(searchQuery, searchSummary)
            : defaultCommunity?.title || specialBoard?.title || stableCommunity?.title;
  const subtitle = boardCategory ? (
    <BoardCategorySubtitle category={boardCategory} />
  ) : isInAllView ? (
    t('all_subtitle')
  ) : isInSubscriptionsView ? (
    subscriptionsSubtitle
  ) : isInModView ? (
    ''
  ) : isInSearchDirectoryView ? (
    t('search_provider_directory_subtitle')
  ) : isInSearchView ? (
    <SearchProviderSubtitle query={searchQuery} postStatus={searchPostStatus} />
  ) : isInDirectoryListView ? (
    t('directory_subtitle', { boardIdentifier: params.boardIdentifier })
  ) : (
    `${specialBoard?.address || address || communityAddress || ''}`
  );

  return (
    <div className={`${styles.content} ${shouldShowSnow() ? styles.garland : ''}`}>
      {!useIsMobile() && (
        <div className={styles.bannerCnt}>
          <ImageBanner key={bannerKey} />
        </div>
      )}
      <div className={styles.boardTitle}>
        {title || (shortAddress ? (shortAddress.endsWith('.bso') ? shortAddress.slice(0, -4) : shortAddress) : communityAddress && getShortAddress(communityAddress))}
        {!isInAllView && !isInSubscriptionsView && !isInModView && !isInSearchView && !isInDirectoryListView && <OfflineIndicator communityAddress={communityAddress} />}
      </div>
      <div className={styles.boardSubtitle}>
        {isInSubscriptionsView ? (
          <button
            type='button'
            className={styles.clickableSubtitle}
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                navigate('/subs/settings?section=subscriptions-settings');
              }
            }}
            onClick={() => navigate('/subs/settings?section=subscriptions-settings')}
          >
            {subtitle}
          </button>
        ) : isInDirectoryListView || isInAllView || isInSearchView ? (
          <span>{subtitle}</span>
        ) : isDirectoryCodeRoute && subtitle ? (
          <span title={t('directory_subtitle', { boardIdentifier: params.boardIdentifier })}>
            {t('directory_winner_subtitle', { boardIdentifier: params.boardIdentifier, address: subtitle })}
          </span>
        ) : !isInModView && subtitle ? (
          <span title={t('board_address_tooltip')}>{subtitle}</span>
        ) : (
          subtitle
        )}
      </div>
      {!isInArchiveView && <hr />}
    </div>
  );
});
BoardHeader.displayName = 'BoardHeader';

export default BoardHeader;
