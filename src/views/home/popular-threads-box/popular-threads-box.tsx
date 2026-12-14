import { memo, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Comment, useCommunities } from '@bitsocial/bitsocial-react-hooks';
import styles from '../home.module.css';
import { useActiveAccountField } from '../../../hooks/use-active-account-field';
import usePopularPosts, { getRevealedPopularPosts } from '../../../hooks/use-popular-posts';
import { useFeedStateString } from '../../../hooks/use-state-string';
import usePopularThreadsOptionsStore from '../../../stores/use-popular-threads-options-store';
import useStatsProvidersStore from '../../../stores/use-stats-providers-store';
import { getProviderPopularPosts, getStatsProviderSnapshot } from '../../../lib/stats-provider-snapshot';
import { verifyProviderThread } from '../../../lib/stats-provider-verification';
import { getCommentCoverMediaInfo } from '../../../lib/utils/media-utils';
import { CatalogPostMedia } from '../../../components/catalog-post-media';
import LoadingEllipsis from '../../../components/loading-ellipsis';
import BoxModal from '../box-modal';
import { DirectoryCommunity, findDirectoryByAddress } from '../../../hooks/use-directories';
import { useCommunityIdentifiers } from '../../../hooks/use-community-identifiers';
import { getCommentCommunityAddress } from '../../../lib/utils/comment-utils';
import { getBoardPath } from '../../../lib/utils/route-utils';
import usePrefetchIntent from '../../../hooks/use-prefetch-intent';
import usePrefetchStore from '../../../stores/use-prefetch-store';
import { usePromiseResult } from '../../../hooks/use-promise-result';
import { CATALOG_PREVIEW_MARKDOWN_OPTIONS, removeMarkdown } from '../../../lib/utils/post-utils';
import { stripPostOptionMarkers } from '../../../lib/utils/post-option-markers';
import { stripBbcode } from '../../../lib/utils/bbcode-utils';
import { hasModQueueAccessRole } from '../../../lib/utils/mod-access';
import { useCommunityField } from '../../../hooks/use-stable-community';
import { getDirectoryCodeForIdentifier } from '../../../lib/code-tags';

interface PopularThreadProps {
  deferMedia: boolean;
  post: Comment;
  boardTitle: string;
  boardPath: string;
  directoryCode: string | undefined;
}

const PopularThreadsLoading = ({ boardAddresses }: { boardAddresses: string[] }) => {
  const { t } = useTranslation();
  const loadingStateString = useFeedStateString(boardAddresses) || t('loading');

  return <LoadingEllipsis string={loadingStateString} />;
};

const getContentPreview = (content: string, directoryCode: string | undefined, timestamp: number | undefined, stripsBbcode: boolean, maxLength = 99) => {
  const markerFreeContent = stripPostOptionMarkers(content, { directoryCode, timestamp });
  const plainText = removeMarkdown(stripsBbcode ? stripBbcode(markerFreeContent) : markerFreeContent, CATALOG_PREVIEW_MARKDOWN_OPTIONS)
    .trim()
    .replaceAll('&nbsp;', '')
    .replace(/\n\n/g, '\n')
    .replaceAll('\n\n', '');
  const truncatedText = plainText.length > maxLength ? `${plainText.substring(0, maxLength).trim()}...` : plainText;

  return truncatedText;
};

const PopularThreadCard = memo(
  ({ post, boardTitle, boardPath, directoryCode, deferMedia }: PopularThreadProps) => {
    const { author, cid, content, timestamp, title } = post || {};
    const communityAddress = getCommentCommunityAddress(post);
    // Undefined until the board is in the store, which a stats provider's list never waits for; null once its roles
    // show the author has none.
    const authorRole = useCommunityField(communityAddress, (community) => community?.roles?.[author?.address]?.role ?? null);
    // A staff post renders its BBCode in the thread, so the preview keeps only the tagged text. Unknown roles strip
    // the tags too: a short preview loses little from a user's literal tags, while raw staff markup reads as broken.
    const stripsBbcode = authorRole === undefined || hasModQueueAccessRole(authorRole ?? undefined);
    // A body that is only a fortune or dice marker has no preview, so the title gets no `: ` after it.
    const contentPreview = content ? getContentPreview(content, directoryCode, timestamp, stripsBbcode, 99) : '';
    const commentMediaInfo = getCommentCoverMediaInfo(post);
    const prefetchThread = usePrefetchIntent({ commentCid: cid, communityAddress });

    return (
      <div className={styles.popularThread} key={cid}>
        <div className={styles.title}>{boardTitle}</div>
        <div className={styles.mediaContainer}>
          <Link to={`/${boardPath}/thread/${cid}`} aria-label={title?.trim() || contentPreview || boardTitle} {...prefetchThread}>
            <CatalogPostMedia
              commentMediaInfo={deferMedia ? undefined : commentMediaInfo}
              isOutOfFeed={true}
              cid={cid}
              linkWidth={commentMediaInfo?.linkWidth}
              linkHeight={commentMediaInfo?.linkHeight}
            />
          </Link>
        </div>
        <div className={styles.threadContent}>
          {title && (
            <>
              <b>{title.trim()}</b>
              {contentPreview && ': '}
            </>
          )}
          {contentPreview}
        </div>
      </div>
    );
  },
  (prevProps, nextProps) =>
    prevProps.deferMedia === nextProps.deferMedia &&
    prevProps.post?.cid === nextProps.post?.cid &&
    prevProps.boardTitle === nextProps.boardTitle &&
    prevProps.boardPath === nextProps.boardPath &&
    prevProps.directoryCode === nextProps.directoryCode,
);

const getPopularThreadBoardTitle = (directoryTitle: string | undefined): string => directoryTitle?.replace(/^\/[^/]+\/\s*-\s*/, '').replace(/\s+Directory$/, '') || '';

interface PopularThreadsSourceProps {
  boardAddresses: string[];
  directories: DirectoryCommunity[];
}

const PopularThreadsLoadingContent = ({ children }: { children: ReactNode }) => (
  <div className={`${styles.boxContent} ${styles.popularThreads} ${styles.popularThreadsLoading}`}>{children}</div>
);

// Both provider and P2P results release optional downloads when the cards can start loading media.
const onThreadsShown = (element: HTMLDivElement | null) => {
  if (element && !usePrefetchStore.getState().popularThreadsReady) usePrefetchStore.setState({ popularThreadsReady: true });
};

const PopularThreadsList = ({ directories, posts, deferMedia = false }: { directories: DirectoryCommunity[]; posts: Comment[]; deferMedia?: boolean }) => (
  <div ref={posts.length && !deferMedia ? onThreadsShown : undefined} className={`${styles.boxContent} ${styles.popularThreads}`}>
    {posts.map((post) => {
      const communityAddress = getCommentCommunityAddress(post);
      const directoryEntry = findDirectoryByAddress(directories, communityAddress);
      const boardTitle = getPopularThreadBoardTitle(directoryEntry?.title);
      const boardPath = communityAddress ? getBoardPath(communityAddress, directories) : '';
      const directoryCode = getDirectoryCodeForIdentifier(communityAddress, directories);
      return <PopularThreadCard key={post.cid} post={post} deferMedia={deferMedia} boardTitle={boardTitle} boardPath={boardPath} directoryCode={directoryCode} />;
    })}
  </div>
);

/** Loads every board over P2P and ranks their threads in the browser: the fallback when no stats provider answers. */
const P2PPopularThreads = ({ boardAddresses, directories }: PopularThreadsSourceProps) => {
  const revealedPopularPosts = getRevealedPopularPosts(boardAddresses);
  const shouldLoadPopularPosts = !revealedPopularPosts;
  const directoryCommunities = useCommunityIdentifiers(shouldLoadPopularPosts ? boardAddresses : []);
  const { communities } = useCommunities({ communities: directoryCommunities });

  const { popularPosts, isLoading } = usePopularPosts(shouldLoadPopularPosts ? communities : [], boardAddresses);

  if (isLoading) {
    return (
      <PopularThreadsLoadingContent>
        <PopularThreadsLoading boardAddresses={boardAddresses} />
      </PopularThreadsLoadingContent>
    );
  }
  return <PopularThreadsList directories={directories} posts={popularPosts} />;
};

/** Ranks the threads a stats provider sent, so the box does not wait for every board to load. */
const ProviderPopularThreads = ({ boardAddresses, directories }: PopularThreadsSourceProps) => {
  const { t } = useTranslation();
  // Directory addresses are never empty, so the identifiers line up with the addresses.
  const communityIdentifiers = useCommunityIdentifiers(boardAddresses);
  const boardRefs = useMemo(
    () => boardAddresses.map((address, index) => ({ address, publicKey: communityIdentifiers[index]?.publicKey })),
    [boardAddresses, communityIdentifiers],
  );
  const snapshot = usePromiseResult(getStatsProviderSnapshot('boards'))?.value;
  // validateComment verifies signatures and CIDs offline, while the account starts in parallel.
  const posts = usePromiseResult(snapshot ? getProviderPopularPosts(snapshot, boardRefs, verifyProviderThread) : undefined)?.value;

  // Show links and text immediately. Full-size previews compete with the account download
  // on slow connections. Keep their space reserved, but never wait indefinitely for an account.
  const hasAccount = useActiveAccountField((account) => Boolean(account));
  const [mediaWaitExpired, setMediaWaitExpired] = useState(false);
  const deferMedia = Boolean(posts?.length) && !hasAccount && !mediaWaitExpired;
  useEffect(() => {
    if (!deferMedia) return;
    const timer = setTimeout(() => setMediaWaitExpired(true), 3000);
    return () => clearTimeout(timer);
  }, [deferMedia]);

  if (snapshot === null || posts?.length === 0) {
    return <P2PPopularThreads boardAddresses={boardAddresses} directories={directories} />;
  }
  if (!posts) {
    return (
      <PopularThreadsLoadingContent>
        <LoadingEllipsis string={t('loading')} />
      </PopularThreadsLoadingContent>
    );
  }
  return <PopularThreadsList directories={directories} posts={posts} deferMedia={deferMedia} />;
};

const PopularThreadsBox = ({ directories, directoryAddresses }: { directories: DirectoryCommunity[]; directoryAddresses: string[] }) => {
  const { t } = useTranslation();
  const contentFilter = usePopularThreadsOptionsStore((state) => state.contentFilter);
  const usePureP2PStats = useStatsProvidersStore((state) => state.usePureP2PStats);

  const filteredBoardAddresses = useMemo(() => {
    return directoryAddresses.flatMap((address) => {
      const directoryEntry = findDirectoryByAddress(directories, address);
      if (contentFilter === 'worksafe' && directoryEntry?.nsfw) {
        return [];
      }
      if (contentFilter === 'nsfw' && !directoryEntry?.nsfw) {
        return [];
      }

      return [address];
    });
  }, [contentFilter, directories, directoryAddresses]);

  return (
    <div className={styles.box}>
      <div className={`${styles.boxBar} ${styles.color2ColorBar}`}>
        <h2 className='capitalize'>{t('popular_threads')}</h2>
        <BoxModal />
      </div>
      {usePureP2PStats ? (
        <P2PPopularThreads boardAddresses={filteredBoardAddresses} directories={directories} />
      ) : (
        <ProviderPopularThreads boardAddresses={filteredBoardAddresses} directories={directories} />
      )}
    </div>
  );
};

export default PopularThreadsBox;
