import { useTranslation } from 'react-i18next';
import { useLocation, useParams } from 'react-router-dom';
import { useComment } from '@bitsocial/bitsocial-react-hooks';
import BoardsBar from '../boards-bar';
import SiteLegalMeta from '../site-legal-meta';
import StyleSelector from '../style-selector';
import {
  CatalogSearchResultsLabel,
  ReturnButton,
  CatalogButton,
  TopButton,
  UpdateButton,
  AutoButton,
  ThreadUpdateStatus,
  PostPageStats,
  RefreshButton,
  shouldShowCatalogButton,
} from '../board-buttons';
import { isAllView, isSubscriptionsView, isModView } from '../../lib/utils/view-utils';
import useReplyModalStore from '../../stores/use-reply-modal-store';
import usePersistentBoardsBarStore from '../../stores/use-persistent-boards-bar-store';
import { getPageDraftKey } from '../../lib/utils/location-draft-utils';
import useThreadLiveUpdatesStore from '../../stores/use-thread-live-updates-store';
import { shouldShowSnow } from '../../stores/use-special-theme-store';
import useCountLinksInReplies from '../../hooks/use-count-links-in-replies';
import useOptimisticReplyCount from '../../hooks/use-optimistic-reply-count';
import { useIsBumpLimitReached } from '../../hooks/use-is-bump-limit-reached';
import { usePostPageNumber } from '../../hooks/use-post-page-number';
import { useDirectories, useDirectoryByAddress } from '../../hooks/use-directories';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import capitalize from 'lodash/capitalize';
import styles from './footer.module.css';

/* -----------------------------------------------------------------------------
 * PageFooterDesktop
 * Main page footer wrapper: hr, first row slot, BoardsBar, SiteLegalMeta.
 * -------------------------------------------------------------------------- */

interface PageFooterDesktopProps {
  /** Mode-specific first row content (e.g. board pagination or thread controls) */
  firstRow?: React.ReactNode;
  /** Optional row between first row and BoardsBar (e.g. style selector on thread page) */
  styleRow?: React.ReactNode;
  /** Catalog pages omit the default footer top margin */
  variant?: 'catalog';
}

export const PageFooterDesktop = ({ firstRow, styleRow, variant }: PageFooterDesktopProps) => {
  // Like 4chan, the bottom board list goes away while the top one is pinned.
  const persistentBoardsBar = usePersistentBoardsBarStore((state) => state.persistentBoardsBar);

  return (
    <footer className={variant === 'catalog' ? `${styles.footer} ${styles.footerCatalog}` : styles.footer}>
      <hr />
      {firstRow != null ? <div className={styles.firstRow}>{firstRow}</div> : null}
      {styleRow != null ? <div className={styles.styleRow}>{styleRow}</div> : null}
      {!persistentBoardsBar && (
        <div className={styles.boardsBarRow}>
          <BoardsBar />
        </div>
      )}
      <div className={styles.legalMeta}>
        <SiteLegalMeta order='license-first' />
      </div>
    </footer>
  );
};

/* -----------------------------------------------------------------------------
 * StyleOnlyFooterFirstRow
 * Footer first row with only the style selector (right-aligned). Used by mod queue.
 * -------------------------------------------------------------------------- */

export const StyleOnlyFooterFirstRow = () => {
  const { t } = useTranslation();
  return (
    <div className={`${styles.footerRow} ${styles.footerRowRightOnly}`}>
      <div className={styles.footerRight}>
        <span className={styles.styleLabel}>{t('style')}:</span>
        <StyleSelector />
      </div>
    </div>
  );
};

/* -----------------------------------------------------------------------------
 * CatalogFooterFirstRow
 * Catalog footer nav row: Return, Catalog, Top, Refresh, plus search/filter label.
 * -------------------------------------------------------------------------- */

interface CatalogFooterFirstRowProps {
  communityAddress?: string;
  isInAllView?: boolean;
  isInSubscriptionsView?: boolean;
  isInModView?: boolean;
}

export const CatalogFooterFirstRow = ({ communityAddress, isInAllView = false, isInSubscriptionsView = false, isInModView = false }: CatalogFooterFirstRowProps) => {
  const params = useParams();
  const directories = useDirectories();
  const showCatalogButton = shouldShowCatalogButton(params.boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView });

  return (
    <div className={styles.footerRow}>
      <div className={styles.footerLeft}>
        <span className={styles.bracketed}>
          [<ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
        </span>
        {showCatalogButton && (
          <span className={styles.bracketed}>
            [<CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
          </span>
        )}
        <span className={styles.bracketed}>
          [<TopButton />]
        </span>
        <span className={styles.bracketed}>
          [<RefreshButton />]
        </span>
        <CatalogSearchResultsLabel />
      </div>
    </div>
  );
};

/* -----------------------------------------------------------------------------
 * CatalogFooterStyleRow
 * Catalog style selector on its own row (below nav, above BoardsBar).
 * -------------------------------------------------------------------------- */

export const CatalogFooterStyleRow = () => {
  const { t } = useTranslation();
  return (
    <span className={styles.styleRowContent}>
      <span className={styles.styleLabel}>{t('style')}:</span>
      <StyleSelector />
    </span>
  );
};

/* -----------------------------------------------------------------------------
 * ThreadFooterStyleRow
 * Style selector on its own row (thread page only, below first row, above BoardsBar).
 * -------------------------------------------------------------------------- */

export const ThreadFooterStyleRow = () => {
  const { t } = useTranslation();
  return (
    <span className={styles.styleRowContent}>
      <span className={styles.styleLabel}>{t('style')}:</span>
      <StyleSelector />
    </span>
  );
};

/* -----------------------------------------------------------------------------
 * ThreadFooterFirstRow
 * Thread page footer first row: Return, Catalog, Top, Update, Auto, Post a Reply, stats.
 * -------------------------------------------------------------------------- */

interface ThreadFooterFirstRowProps {
  postCid: string;
  threadNumber: number | undefined;
  communityAddress: string;
  /** Thread closed - disable Post a Reply */
  isThreadClosed?: boolean;
}

export const ThreadFooterFirstRow = ({ postCid, threadNumber, communityAddress, isThreadClosed = false }: ThreadFooterFirstRowProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const params = useParams();
  const openReplyModalEmpty = useReplyModalStore((state) => state.openReplyModalEmpty);
  const isThreadDead = useThreadLiveUpdatesStore((state) => state.deadReason !== undefined);

  const isInAllView = isAllView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, params);
  const isInModView = isModView(location.pathname);
  const directories = useDirectories();
  const showCatalogButton = shouldShowCatalogButton(params.boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView });

  const handlePostReplyClick = () => {
    if (isThreadClosed) return;
    openReplyModalEmpty(getPageDraftKey(location), postCid, threadNumber, communityAddress);
  };

  return (
    <div className={`${styles.threadRow} ${shouldShowSnow() ? styles.garland : ''}`}>
      <div className={styles.threadLeft}>
        <span className={styles.bracketed}>
          [<ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
        </span>
        {showCatalogButton && (
          <span className={styles.bracketed}>
            [<CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />]
          </span>
        )}
        <span className={styles.bracketed}>
          [<TopButton />]
        </span>
        {!isThreadDead && (
          <>
            <span className={styles.bracketed}>
              [<UpdateButton />]
            </span>
            <span className={styles.bracketed}>
              [<AutoButton />]
            </span>
          </>
        )}
        <ThreadUpdateStatus />
      </div>
      <div className={styles.threadCenter}>
        <span className={styles.bracketed}>
          [
          <button type='button' className={styles.button} onClick={handlePostReplyClick} disabled={isThreadClosed} aria-label={t('post_a_reply')}>
            {t('post_a_reply')}
          </button>
          ]
        </span>
      </div>
      <div className={styles.threadRight}>
        <PostPageStats />
      </div>
    </div>
  );
};

/* -----------------------------------------------------------------------------
 * PageFooterMobile
 * Mobile-only page footer with content slot and footer links.
 * -------------------------------------------------------------------------- */

export const PageFooterMobile = ({ children }: { children: React.ReactNode }) => (
  <footer className={styles.mobileFooter}>
    <hr />
    {children}
    <hr />
    <div className={styles.mobileFooterLinks}>
      <SiteLegalMeta order='license-first' />
    </div>
  </footer>
);

/* -----------------------------------------------------------------------------
 * ThreadFooterMobile
 * Mobile thread page footer: Post a Reply, Return/Catalog/Top, Update/Auto, stats.
 * -------------------------------------------------------------------------- */

interface ThreadFooterMobileProps {
  postCid: string;
  threadNumber: number | undefined;
  communityAddress: string;
  isThreadClosed?: boolean;
}

export const ThreadFooterMobile = ({ postCid, threadNumber, communityAddress, isThreadClosed = false }: ThreadFooterMobileProps) => {
  const { t } = useTranslation();
  const location = useLocation();
  const params = useParams();
  const openReplyModalEmpty = useReplyModalStore((state) => state.openReplyModalEmpty);
  const isThreadDead = useThreadLiveUpdatesStore((state) => state.deadReason !== undefined);

  const isInAllView = isAllView(location.pathname);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, params);
  const isInModView = isModView(location.pathname);
  const directories = useDirectories();
  const showCatalogButton = shouldShowCatalogButton(params.boardIdentifier, directories, { isInAllView, isInSubscriptionsView, isInModView });
  const communityIdentifier = useCommunityIdentifier(communityAddress);

  const fetchedPost = useComment({ commentCid: postCid, autoUpdate: false, community: communityIdentifier });
  // Show the thread page's copy so the stats change with Update and Auto, not on their own.
  const threadPost = useThreadLiveUpdatesStore((state) => (state.threadPost?.cid === postCid ? state.threadPost : undefined));
  const post = threadPost ?? fetchedPost;
  const replyCount = useOptimisticReplyCount(post);
  const linkCount = useCountLinksInReplies(post);
  const directoryEntry = useDirectoryByAddress(communityAddress);
  const requirePostLinkIsMedia = directoryEntry?.features?.requirePostLinkIsMedia === true;
  const isBumpLimitReached = useIsBumpLimitReached(communityAddress, replyCount);
  const pageNumber = usePostPageNumber({ communityAddress: communityAddress, postCid, enabled: true });

  const handlePostReplyClick = () => {
    if (isThreadClosed) return;
    openReplyModalEmpty(getPageDraftKey(location), postCid, threadNumber, communityAddress);
  };

  return (
    <PageFooterMobile>
      <div className={styles.threadMobileFooterContent}>
        <div className={styles.mobileFooterButtons}>
          <button type='button' className='button' onClick={handlePostReplyClick} disabled={isThreadClosed}>
            {t('post_a_reply')}
          </button>
        </div>
        <div className={styles.mobileFooterButtons}>
          <ReturnButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          {showCatalogButton && (
            <CatalogButton address={communityAddress} isInAllView={isInAllView} isInSubscriptionsView={isInSubscriptionsView} isInModView={isInModView} />
          )}
          <TopButton />
        </div>
        {!isThreadDead && (
          <div className={styles.mobileFooterButtons}>
            <UpdateButton />
            <AutoButton />
          </div>
        )}
        <ThreadUpdateStatus isMobile={true} />
        <div className={styles.mobileFooterStats}>
          {/* Spelled out because touch screens have no tooltip to explain the italic count. */}
          {capitalize(t('replies'))}:{' '}
          {isBumpLimitReached ? (
            <>
              <em>{replyCount}</em> ({t('bump_limit_reached')})
            </>
          ) : (
            (replyCount ?? '?')
          )}{' '}
          / {capitalize(requirePostLinkIsMedia ? t('images') : t('links'))}: {linkCount ?? '?'} / {t('pagination.pageLabel')}: {pageNumber ?? '?'}
        </div>
      </div>
    </PageFooterMobile>
  );
};
