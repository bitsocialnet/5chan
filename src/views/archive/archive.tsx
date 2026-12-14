import { useEffect, useMemo } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { useFeed, useCommunity } from '@bitsocial/bitsocial-react-hooks';
import { useTranslation } from 'react-i18next';
import { shouldShowSnow } from '../../stores/use-special-theme-store';
import { BottomButton, BracketedCatalogButton, CatalogButton, ReturnButton, TopButton } from '../../components/board-buttons';
import CommunityLoadFailed from '../../components/community-load-failed';
import ErrorDisplay from '../../components/error-display';
import { PageFooterDesktop, PageFooterMobile, ThreadFooterStyleRow } from '../../components/footer';
import LoadingEllipsis from '../../components/loading-ellipsis';
import { useResolvedCommunityAddress } from '../../hooks/use-resolved-community-address';
import { useCommunityField } from '../../hooks/use-stable-community';
import { useBoardHasArchive } from '../../hooks/use-board-has-archive';
import { useBoardSortType } from '../../hooks/use-board-sort-type';
import { getBoardPath } from '../../lib/utils/route-utils';
import { isCommentArchived } from '../../lib/utils/comment-moderation-utils';
import { removeMarkdown } from '../../lib/utils/post-utils';
import { stripPostOptionMarkers } from '../../lib/utils/post-option-markers';
import { stripBbcode } from '../../lib/utils/bbcode-utils';
import { hasModQueueAccessRole } from '../../lib/utils/mod-access';
import { getDirectoryCodeForIdentifier } from '../../lib/code-tags';
import { type DirectoryCommunity, useDirectories } from '../../hooks/use-directories';
import { useCommunityIdentifier, useCommunityIdentifiers } from '../../hooks/use-community-identifiers';
import styles from './archive.module.css';

type BoardFeedComment = {
  author?: { address?: string };
  cid?: string;
  [key: string]: unknown;
  threadCid?: string;
  link?: string;
  content?: string;
  title?: string;
  timestamp?: number;
  number?: number | string;
  archived?: boolean;
  commentModeration?: {
    archived?: boolean;
  };
};

const ARCHIVE_FILTER_KEY = 'archived-only';
const SECONDS_PER_DAY = 60 * 60 * 24;

const getThreadLink = (boardPath: string | undefined, comment: BoardFeedComment): string | null => {
  const threadCid = comment.threadCid || comment.cid;
  if (!boardPath || !threadCid) {
    return null;
  }
  return `/${boardPath}/thread/${threadCid}`;
};

// Excerpts are capped so every archive row stays a single line, matching the
// classic archive listing: a hard character budget followed by one ellipsis.
const ARCHIVE_EXCERPT_MAX_LENGTH = 100;
const ARCHIVE_EXCERPT_ELLIPSIS = '…';
const ARCHIVE_EXCERPT_SEPARATOR = ': ';

const collapseWhitespace = (value: string) => value.replace(/\s+/g, ' ').trim();

// The board whose fortune and dice markers the excerpts hide; the route stands in until the address resolves.
const getArchiveDirectoryCode = (communityAddress: string | undefined, boardIdentifier: string | undefined, directories: DirectoryCommunity[]) =>
  getDirectoryCodeForIdentifier(communityAddress ?? boardIdentifier, directories);

const getArchiveExcerpt = (
  { content, title, link, timestamp }: Pick<BoardFeedComment, 'content' | 'title' | 'link' | 'timestamp'>,
  directoryCode: string | undefined,
  isStaffAuthor: boolean,
  t: (key: string) => string,
) => {
  const cleanTitle = typeof title === 'string' ? collapseWhitespace(removeMarkdown(title)) : '';
  const markerFreeContent = typeof content === 'string' ? stripPostOptionMarkers(content, { directoryCode, timestamp }) : '';
  // A staff post renders its BBCode in the thread, so the excerpt keeps only the tagged text.
  const cleanContent = collapseWhitespace(removeMarkdown(isStaffAuthor ? stripBbcode(markerFreeContent) : markerFreeContent));
  const cleanLink = typeof link === 'string' ? collapseWhitespace(link) : '';
  const cleanBody = cleanTitle || cleanContent ? cleanContent : cleanLink || t('no_content');
  const separator = cleanTitle && cleanBody ? ARCHIVE_EXCERPT_SEPARATOR : '';
  const fullText = `${cleanTitle}${separator}${cleanBody}`;

  if (fullText.length <= ARCHIVE_EXCERPT_MAX_LENGTH) {
    return { body: cleanBody, fullText, isTruncated: false, title: cleanTitle };
  }

  // A title that already fills the budget leaves no room for the body at all.
  const remainingLength = ARCHIVE_EXCERPT_MAX_LENGTH - cleanTitle.length - separator.length;
  if (remainingLength <= 0) {
    return { body: '', fullText, isTruncated: true, title: cleanTitle.slice(0, ARCHIVE_EXCERPT_MAX_LENGTH) };
  }

  return { body: cleanBody.slice(0, remainingLength), fullText, isTruncated: true, title: cleanTitle };
};

const normalizeTimestamp = (timestamp: BoardFeedComment['timestamp']) => {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) {
    return null;
  }

  return timestamp > 1_000_000_000_000 ? Math.floor(timestamp / 1000) : Math.floor(timestamp);
};

// A board that failed to load non-retriably (useFeed().state is 'failed') has no threads left to load.
const getArchiveLoadState = (threadCount: number, hasMore: boolean, feedState: string | undefined) => {
  const hasLoadFailed = feedState === 'failed';
  const hasMoreToLoad = hasMore && !hasLoadFailed;
  return { hasLoadFailed, hasMoreToLoad, isLoading: threadCount === 0 && hasMoreToLoad, isEmpty: threadCount === 0 && !hasMoreToLoad };
};

const getArchiveWindowInDays = (comments: BoardFeedComment[]) => {
  const oldestTimestamp = comments.reduce<number | null>((oldest, comment) => {
    const normalizedTimestamp = normalizeTimestamp(comment.timestamp);
    if (normalizedTimestamp === null) {
      return oldest;
    }

    if (oldest === null) {
      return normalizedTimestamp;
    }

    return Math.min(oldest, normalizedTimestamp);
  }, null);

  if (oldestTimestamp === null) {
    return null;
  }

  const currentTimestamp = Math.floor(Date.now() / 1000);
  const elapsedSeconds = Math.max(0, currentTimestamp - oldestTimestamp);

  return Math.max(1, Math.ceil(elapsedSeconds / SECONDS_PER_DAY));
};

const ArchiveFooter = ({ hasMore, onLoadMore }: { hasMore: boolean; onLoadMore: () => void }) => {
  const { t } = useTranslation();

  if (!hasMore) {
    return null;
  }

  return (
    <div className={styles.footerState}>
      <span className={styles.loadMoreBracket}>[</span>
      <button type='button' className='button' onClick={onLoadMore}>
        {t('load_more')}
      </button>
      <span className={styles.loadMoreBracket}>]</span>
    </div>
  );
};

const ArchiveDesktopTopControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.desktopNavLinks}>
    <span>
      [<ReturnButton address={communityAddress} />]
    </span>
    <BracketedCatalogButton address={communityAddress} />
    <span>
      [<BottomButton />]
    </span>
  </div>
);

const ArchiveDesktopFooterControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.desktopFooterButtons}>
    <span>
      [<ReturnButton address={communityAddress} />]
    </span>
    <BracketedCatalogButton address={communityAddress} />
    <span>
      [<TopButton />]
    </span>
  </div>
);

const ArchiveMobileTopControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.mobileNavLinks}>
    <ReturnButton address={communityAddress} />
    <CatalogButton address={communityAddress} />
    <BottomButton />
  </div>
);

const ArchiveMobileFooterControls = ({ communityAddress }: { communityAddress: string | undefined }) => (
  <div className={styles.mobileFooterButtons}>
    <ReturnButton address={communityAddress} />
    <CatalogButton address={communityAddress} />
    <TopButton />
  </div>
);

const ArchiveListing = ({ boardIdentifier, communityAddress }: { boardIdentifier: string | undefined; communityAddress: string | undefined }) => {
  const { t } = useTranslation();
  const directories = useDirectories();

  const boardPath = useMemo(() => {
    if (!communityAddress) {
      return boardIdentifier;
    }
    return getBoardPath(communityAddress, directories);
  }, [boardIdentifier, directories, communityAddress]);

  const directoryCode = getArchiveDirectoryCode(communityAddress, boardIdentifier, directories);
  const boardTitle = useCommunityField(communityAddress, (community) => community?.title) || `/${boardIdentifier || communityAddress || t('archive')}/`;
  const roles = useCommunityField(communityAddress, (community) => community?.roles);

  const archiveFilter = useMemo(
    () => ({
      filter: (comment: BoardFeedComment) => isCommentArchived(comment),
      key: ARCHIVE_FILTER_KEY,
    }),
    [],
  );

  const communityAddresses = useMemo(() => (communityAddress ? [communityAddress] : []), [communityAddress]);
  const communities = useCommunityIdentifiers(communityAddresses);
  const communityIdentifier = useCommunityIdentifier(communityAddress);
  const boardSortType = useBoardSortType(communityAddress);

  const feedOptions = useMemo(
    () => ({
      communities,
      sortType: boardSortType,
      filter: archiveFilter,
    }),
    [communities, boardSortType, archiveFilter],
  );

  const { feed, hasMore, loadMore, state: feedState } = useFeed(feedOptions);
  const community = useCommunity(communityIdentifier ? { community: communityIdentifier } : undefined);
  const { error: communityError, firstLoadFailed: hasCommunityLoadFailed } = community || {};
  const archiveWindowInDays = useMemo(() => getArchiveWindowInDays(feed), [feed]);
  const { hasLoadFailed, hasMoreToLoad, isLoading, isEmpty } = getArchiveLoadState(feed.length, hasMore, feedState);
  const summaryText = isEmpty
    ? t('no_archived_threads')
    : archiveWindowInDays === null
      ? t('displaying_x_archived_threads', { count: feed.length })
      : t('displaying_x_archived_threads_from_past_x_days', {
          count: feed.length,
          days: archiveWindowInDays,
        });

  useEffect(() => {
    document.title = `${boardTitle} / ${t('archive')} - 5chan`;
  }, [boardTitle, t]);

  if (isLoading) {
    return (
      <div id='top' className={`${styles.page} ${shouldShowSnow() ? styles.garland : ''}`}>
        <ArchiveMobileTopControls communityAddress={communityAddress} />
        <hr className={styles.desktopDivider} />
        <ArchiveDesktopTopControls communityAddress={communityAddress} />
        <hr className={styles.divider} />
        {/* an unreachable board is retried for good, so its failed first load shows beside the loading status */}
        {hasCommunityLoadFailed && (
          <div className={styles.archiveSummary}>
            <CommunityLoadFailed communityIdentifier={communityIdentifier} showOfflineHint />
          </div>
        )}
        <h4 className={styles.archiveSummary}>
          <LoadingEllipsis string={t('loading_archive')} />
        </h4>
        <PageFooterDesktop firstRow={<ArchiveDesktopFooterControls communityAddress={communityAddress} />} styleRow={<ThreadFooterStyleRow />} />
        <PageFooterMobile>
          <ArchiveMobileFooterControls communityAddress={communityAddress} />
        </PageFooterMobile>
      </div>
    );
  }

  return (
    <div id='top' className={`${styles.page} ${shouldShowSnow() ? styles.garland : ''}`}>
      <ArchiveMobileTopControls communityAddress={communityAddress} />
      <hr className={styles.desktopDivider} />
      <ArchiveDesktopTopControls communityAddress={communityAddress} />
      <hr className={styles.divider} />
      {hasLoadFailed ? (
        <div className={styles.archiveSummary}>
          <CommunityLoadFailed communityIdentifier={communityIdentifier} />
        </div>
      ) : (
        <h4 className={styles.archiveSummary}>{summaryText}</h4>
      )}

      {communityError && (
        <div className={styles.error}>
          <ErrorDisplay error={communityError} />
        </div>
      )}

      {!isEmpty && (
        <table id='arc-list' className={styles.flashListing}>
          <thead>
            <tr>
              <td className={styles.postblock}>No.</td>
              <td className={styles.postblock}>Excerpt</td>
              <td className={styles.postblock} aria-label='Actions'></td>
            </tr>
          </thead>
          <tbody>
            {feed.map((comment, index) => {
              const threadLink = getThreadLink(boardPath, comment);
              const threadNumber = comment.threadCid || comment.number || comment.cid;
              const excerpt = getArchiveExcerpt(comment, directoryCode, hasModQueueAccessRole(roles?.[comment.author?.address ?? '']?.role), t);

              return (
                <tr key={comment.cid || `archive-${index}`} className={`${styles.arcRow} ${index % 2 === 0 ? styles.rowOdd : ''}`}>
                  <td className={styles.numberCell}>{threadNumber || '—'}</td>
                  <td className={styles.teaserCol} title={excerpt.fullText}>
                    {excerpt.title ? (
                      <>
                        <b>{excerpt.title}</b>
                        {excerpt.body ? ': ' : ''}
                        {excerpt.body || null}
                      </>
                    ) : (
                      excerpt.body
                    )}
                    {excerpt.isTruncated ? ARCHIVE_EXCERPT_ELLIPSIS : null}
                  </td>
                  <td className={styles.viewCell}>
                    {threadLink ? (
                      <>
                        [
                        <Link to={threadLink} className={styles.viewLink}>
                          {t('view')}
                        </Link>
                        ]
                      </>
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      <ArchiveFooter hasMore={hasMoreToLoad} onLoadMore={loadMore} />

      <PageFooterDesktop firstRow={<ArchiveDesktopFooterControls communityAddress={communityAddress} />} styleRow={<ThreadFooterStyleRow />} />
      <PageFooterMobile>
        <ArchiveMobileFooterControls communityAddress={communityAddress} />
      </PageFooterMobile>
    </div>
  );
};

const Archive = () => {
  const boardIdentifier = useParams().boardIdentifier;
  const communityAddress = useResolvedCommunityAddress(boardIdentifier);
  const boardHasArchive = useBoardHasArchive(communityAddress);

  // Like 4chan's /b/archive, a board without an archive has no archive page
  if (!boardHasArchive) {
    return <Navigate to='/not-found' replace />;
  }

  return <ArchiveListing boardIdentifier={boardIdentifier} communityAddress={communityAddress} />;
};

export default Archive;
