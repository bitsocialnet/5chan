import { useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import capitalize from 'lodash/capitalize';
import { type Comment, type CommunityIdentifier, useAccountComment, useComment, useCommunity, useReplies, resolveReplySortType } from '@bitsocial/bitsocial-react-hooks';
import { communitiesPagesStore as useCommunitiesPagesStore } from '../../lib/bitsocial-internals/stores';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { isAllView } from '../../lib/utils/view-utils';
import { useResolvedCommunityAddress, useResolvedDirectoryBoardPath } from '../../hooks/use-resolved-community-address';
import { useDirectories } from '../../hooks/use-directories';
import { useCommunityIdentifier } from '../../hooks/use-community-identifiers';
import { useCommentCidPayload } from '../../hooks/use-comment-cid-payload';
import { isCommentArchived } from '../../lib/utils/comment-moderation-utils';
import { stripPostOptionMarkers } from '../../lib/utils/post-option-markers';
import { getDirectoryCodeForIdentifier } from '../../lib/code-tags';
import { isArchiveDirectoryIdentifier, isLegacyEnsBoardAddress } from '../../lib/utils/directory-list-lookup-utils';
import { areSameBoardAddress, getBoardPath, isDirectoryBoard } from '../../lib/utils/route-utils';
import { type CommentWithRefresh, getCommentCommunityAddress, hasAuthoritativeCommentPayload, mergeCommentFallback } from '../../lib/utils/comment-utils';
import ErrorDisplay from '../../components/error-display';
import { PageFooterDesktop, ThreadFooterFirstRow, ThreadFooterStyleRow, ThreadFooterMobile } from '../../components/footer';
import { Post } from '../../components/post';
import { getRequestedThreadTopCid, scrollThreadContainerToTop } from '../../lib/utils/thread-scroll-utils';
import { evictThreadRefreshCaches } from '../../lib/utils/thread-refresh-cache-utils';
import { REPLIES_PER_PAGE } from '../../lib/constants';
import { preservePublishedUserID } from '../../lib/utils/comment-user-id-utils';
import useThreadUpdater from '../../hooks/use-thread-updater';
import useMarkPinnedThreadRead from '../../hooks/use-mark-pinned-thread-read';
import useThreadLiveUpdatesStore, { type RefreshThread } from '../../stores/use-thread-live-updates-store';
import { shouldShowSnow } from '../../stores/use-special-theme-store';
import type { QueuedCommentRouteState } from '../../lib/utils/mod-queue-utils';
import styles from '../../components/post-styles';
import ArchiveFallbackLink from './archive-fallback-link';

const getRouteUserState = (state: unknown): QueuedCommentRouteState | undefined => {
  if (!state || typeof state !== 'object') return undefined;
  if ('queuedComment' in state || 'scrollThreadContainerCid' in state) {
    return state as QueuedCommentRouteState;
  }

  const wrappedState = (state as { usr?: unknown }).usr;
  if (!wrappedState || typeof wrappedState !== 'object') return undefined;
  if (!('queuedComment' in wrappedState) && !('scrollThreadContainerCid' in wrappedState)) return undefined;
  return wrappedState as QueuedCommentRouteState;
};

const getEffectiveRouteUserState = (state: unknown): QueuedCommentRouteState | undefined => {
  const routeState = getRouteUserState(state);
  if (routeState) return routeState;
  if (typeof window === 'undefined') return undefined;
  return getRouteUserState(window.history.state);
};

const getQueuedCommentFromRouteState = (state: unknown, commentCid: string | undefined): CommentWithRefresh | undefined => {
  if (!commentCid) return undefined;

  const queuedComment = getRouteUserState(state)?.queuedComment;
  if (!queuedComment || typeof queuedComment !== 'object') return undefined;
  return queuedComment.cid === commentCid ? queuedComment : undefined;
};

const mergeDefinedFields = <T extends object>(base: T | undefined, override: T | undefined): T | undefined => {
  if (!override) return base;

  const merged = { ...base } as Record<string, unknown>;
  for (const [key, value] of Object.entries(override)) {
    if (value !== undefined) {
      merged[key] = value;
    }
  }

  return merged as T;
};

const mergeLocalCommentAuthor = (comment: CommentWithRefresh | undefined, localComment: CommentWithRefresh | undefined): CommentWithRefresh | undefined => {
  if (!localComment?.author) return comment;
  if (!comment) return localComment;
  if (comment.cid && localComment.cid && comment.cid !== localComment.cid) return comment;

  const mergedAuthor = mergeDefinedFields(comment.author, localComment.author);

  return preservePublishedUserID(
    {
      ...comment,
      ...(mergedAuthor ? { author: mergedAuthor } : {}),
    },
    comment,
  );
};

const mergeLocalAccountComment = (comment: CommentWithRefresh | undefined, accountComment: CommentWithRefresh | undefined): CommentWithRefresh | undefined => {
  if (!accountComment) return comment;
  if (!comment) return accountComment;
  if (comment.cid && accountComment.cid && comment.cid !== accountComment.cid) return comment;

  // Use the persisted account copy only while the canonical comment is a loading
  // shell, then retain only its author identity once canonical data is renderable.
  return mergeLocalCommentAuthor(mergeCommentFallback(comment, accountComment), accountComment);
};

// useComment may not return cached feed data immediately due to its updatedAt comparison logic.
// This hook falls back to the communities pages store and then overlays a matching
// local account author so author controls keep working after publish navigation.
// The thread stays as loaded until Update or Auto refreshes it, like a 4chan thread page.
const useCommentWithFeedCache = (options: { commentCid: string | undefined; community?: CommunityIdentifier }) => {
  const comment = useComment({ ...options, autoUpdate: false });
  const cachedComment = useCommunitiesPagesStore((state) => state.comments[options?.commentCid || '']);
  const resolvedAccountComment = useAccountComment({ commentCid: options.commentCid }) as CommentWithRefresh | undefined;
  const accountComment = options.commentCid && resolvedAccountComment?.cid === options.commentCid ? resolvedAccountComment : undefined;

  const commentWithFeedCache = useMemo(() => {
    if (!cachedComment || comment?.timestamp) return comment;
    return {
      ...cachedComment,
      refresh: comment?.refresh,
      state: comment?.state,
      error: comment?.error,
      errors: comment?.errors,
    } as CommentWithRefresh;
  }, [comment, cachedComment]);

  const mergedComment = useMemo(() => mergeLocalAccountComment(commentWithFeedCache, accountComment), [commentWithFeedCache, accountComment]);
  return {
    comment: mergedComment,
    // The immutable IPFS payload arrives before the community's moderation update.
    // Only local publications may be previewed before that update is available.
    isReady: typeof mergedComment?.updatedAt === 'number' || !!accountComment,
  };
};

const mergeRepliesWithQueuedReply = (replies: Comment[], queuedReply: CommentWithRefresh | undefined): Comment[] => {
  if (!queuedReply?.cid) {
    return replies;
  }

  const queuedReplyIndex = replies.findIndex((reply) => reply?.cid === queuedReply.cid);
  if (queuedReplyIndex === -1) {
    return [...replies, queuedReply];
  }

  const nextReplies = [...replies];
  const feedReply = replies[queuedReplyIndex];
  // The linked reply loads once, so after Update or Auto its copy in the refreshed reply pages is newer.
  const isFeedReplyNewer = typeof feedReply?.updatedAt === 'number' && feedReply.updatedAt > (queuedReply.updatedAt ?? 0);
  nextReplies[queuedReplyIndex] = isFeedReplyNewer ? { ...queuedReply, ...feedReply } : { ...feedReply, ...queuedReply };
  return nextReplies;
};

const PostPage = () => {
  const { t } = useTranslation();
  const { hash, key: locationKey, pathname, search, state: locationState } = useLocation();
  const { boardIdentifier, commentCid } = useParams();
  const unreadCount = useThreadLiveUpdatesStore((state) => state.unreadCount);
  const resolvedCommunityAddress = useResolvedCommunityAddress();
  const isInAllView = isAllView(pathname);
  const routeState = useMemo(() => {
    // locationKey/pathname are intentional deps: getEffectiveRouteUserState falls back to the
    // non-reactive window.history.state, so the memo must re-run on every navigation to re-read it.
    void locationKey;
    void pathname;
    return getEffectiveRouteUserState(locationState);
  }, [locationKey, pathname, locationState]);

  const { communityAddress: cidCommunityAddress, state: cidPayloadState } = useCommentCidPayload(commentCid);
  const commentCommunityIdentifier = useCommunityIdentifier(cidCommunityAddress ?? resolvedCommunityAddress);
  const { comment: resolvedComment, isReady: isResolvedCommentReady } = useCommentWithFeedCache({ commentCid, community: commentCommunityIdentifier });
  const queuedComment = useMemo(() => getQueuedCommentFromRouteState(routeState, commentCid), [routeState, commentCid]);
  const comment = useMemo(() => mergeLocalCommentAuthor(mergeCommentFallback(resolvedComment, queuedComment), queuedComment), [resolvedComment, queuedComment]);
  const isCommentReady = isResolvedCommentReady || !!queuedComment;
  const commentCommunityAddress = getCommentCommunityAddress(comment);
  const authoritativeCommentCommunityAddress = hasAuthoritativeCommentPayload(comment) ? commentCommunityAddress : undefined;
  const communityAddress = authoritativeCommentCommunityAddress ?? resolvedCommunityAddress;
  const communityIdentifier = useCommunityIdentifier(authoritativeCommentCommunityAddress ?? cidCommunityAddress ?? resolvedCommunityAddress);
  const directories = useDirectories();
  const { boardPath: resolvedCommentBoardPath, isDirectoryCandidate: isCommentDirectoryCandidate } = useResolvedDirectoryBoardPath(authoritativeCommentCommunityAddress);
  const canonicalCommentBoardPath = authoritativeCommentCommunityAddress
    ? (resolvedCommentBoardPath ?? (isCommentDirectoryCandidate ? authoritativeCommentCommunityAddress : getBoardPath(authoritativeCommentCommunityAddress, directories)))
    : undefined;
  const consumedThreadTopScrollRef = useRef<string | null>(null);
  const previousThreadCidRef = useRef<string>(undefined);
  const threadRefreshCommentsRef = useRef<Array<CommentWithRefresh | undefined>>([]);

  const community = useCommunity(communityIdentifier ? { community: communityIdentifier } : undefined);
  const { error: communityError, shortAddress, title } = community || {};

  // if the comment is a reply, return the post comment instead, then the reply will be highlighted in the thread
  const { comment: postComment, isReady: isPostCommentReady } = useCommentWithFeedCache({
    commentCid: comment?.parentCid ? comment.postCid : undefined,
    community: authoritativeCommentCommunityAddress ? communityIdentifier : undefined,
  });
  const post = useMemo(() => (comment?.parentCid ? mergeCommentFallback(postComment, comment) : comment), [comment, postComment]);
  const isPostReady = comment?.parentCid ? isPostCommentReady : isCommentReady;

  const navigate = useNavigate();
  useEffect(() => {
    if (!canonicalCommentBoardPath || !authoritativeCommentCommunityAddress || isLegacyEnsBoardAddress(authoritativeCommentCommunityAddress)) return;
    if (boardIdentifier) {
      if (!resolvedCommunityAddress || areSameBoardAddress(authoritativeCommentCommunityAddress, resolvedCommunityAddress)) return;
    } else if (!isPostReady || !pathname.startsWith('/all/thread/')) {
      // A retired-name permalink starts on the CID-only route until the live thread establishes its board.
      return;
    }

    const routePrefix = `/${boardIdentifier ?? 'all'}`;
    if (!pathname.startsWith(`${routePrefix}/`)) return;
    const canonicalPathname = `/${canonicalCommentBoardPath}${pathname.slice(routePrefix.length)}`;
    if (canonicalPathname === pathname) return;
    navigate(`${canonicalPathname}${search}${hash}`, { replace: true, ...(locationState != null && { state: locationState }) });
  }, [
    authoritativeCommentCommunityAddress,
    boardIdentifier,
    canonicalCommentBoardPath,
    hash,
    isPostReady,
    locationState,
    navigate,
    pathname,
    resolvedCommunityAddress,
    search,
  ]);

  const displayPost = useMemo(
    () =>
      isPostReady || !post
        ? post
        : ({
            cid: post.cid,
            communityAddress: post.communityAddress,
            // A recent immutable payload can already have state="succeeded".
            state: post.state === 'succeeded' ? 'fetching-update-ipns' : post.state,
            error: post.error,
            errors: post.errors,
          } as CommentWithRefresh),
    [isPostReady, post],
  );
  threadRefreshCommentsRef.current = [comment, post];
  const requestedThreadTopCid = getRequestedThreadTopCid(routeState);

  const { error } = post || {};

  // These two effects split normal opens from explicit OP-top intents:
  // the first keeps ordinary thread visits on `window.scrollTo(0, 0)`, while the
  // second consumes `requestedThreadTopCid` once per `locationKey` via
  // `consumedThreadTopScrollRef` so `scrollThreadContainerToTop(commentCid)` only
  // replays for deliberate OP-link clicks and never for route-driven thread opens.
  useEffect(() => {
    if (!comment?.cid || comment.parentCid) return;
    if (requestedThreadTopCid === comment.cid) return;
    window.scrollTo(0, 0);
  }, [comment?.cid, comment?.parentCid, requestedThreadTopCid]);

  useEffect(() => {
    if (!commentCid || post?.cid !== commentCid) return;
    if (requestedThreadTopCid !== commentCid) return;

    const consumedKey = `${locationKey}:${commentCid}`;
    if (consumedThreadTopScrollRef.current === consumedKey) return;

    if (scrollThreadContainerToTop(commentCid)) {
      consumedThreadTopScrollRef.current = consumedKey;
    }
  }, [commentCid, locationKey, post?.cid, requestedThreadTopCid]);

  useEffect(() => {
    const isDirectory = boardIdentifier ? isDirectoryBoard(boardIdentifier, directories) : false;

    let boardTitle: string;
    if (isInAllView) {
      boardTitle = t('all');
    } else if (isDirectory) {
      boardTitle = `/${boardIdentifier}/`;
    } else {
      boardTitle = title ? title : shortAddress || communityAddress || '';
    }

    const postTitle =
      displayPost?.title?.slice(0, 30) ||
      (displayPost?.content &&
        stripPostOptionMarkers(displayPost.content, {
          directoryCode: getDirectoryCodeForIdentifier(communityAddress ?? boardIdentifier, directories),
          timestamp: displayPost.timestamp,
        }).slice(0, 30));
    const postTitlePart = postTitle ? ` - ${postTitle.trim()}...` : '';
    const unreadCountPart = unreadCount > 0 ? `(${unreadCount}) ` : '';
    document.title = `${unreadCountPart}${boardTitle}${postTitlePart} - 5chan`;
  }, [
    title,
    shortAddress,
    communityAddress,
    displayPost?.title,
    displayPost?.content,
    displayPost?.timestamp,
    isInAllView,
    t,
    boardIdentifier,
    directories,
    unreadCount,
  ]);

  // The thread's post failed to load and none of it can show: an empty post would only read as a
  // failed publication, so the page shows why it failed instead.
  const hasThreadLoadFailed = !isPostReady && post?.state === 'failed';
  // Historical public links can retry indefinitely when peers no longer serve the CID.
  const hasLiveLookupError = hasThreadLoadFailed || cidPayloadState === 'failed' || !!post?.error;
  const archiveBoardAddress: unknown = locationState?.archiveBoardAddress;
  const archiveIdentifier = authoritativeCommentCommunityAddress ?? boardIdentifier ?? (typeof archiveBoardAddress === 'string' ? archiveBoardAddress : undefined);
  const mayNeedArchive = !isPostReady && isArchiveDirectoryIdentifier(archiveIdentifier);
  const shouldShowCommentError = comment?.error?.message && !comment?.cid && !hasThreadLoadFailed;
  const shouldShowPostError = post?.error && post?.replyCount > 0 && post?.replies?.length === 0;
  const shouldShowCommunityError = communityError?.message && !post?.cid;

  const targetReplyCid = comment?.parentCid ? comment?.cid : undefined;
  const queuedReply = isCommentReady && comment?.parentCid && post?.cid && comment.cid !== post.cid ? comment : undefined;
  const queuedReplyRepliesResult = useReplies({
    comment: queuedReply && post?.cid ? post : undefined,
    sortType: resolveReplySortType(post, 'old'),
    flat: true,
    repliesPerPage: REPLIES_PER_PAGE,
    accountComments: { newerThan: Infinity, append: true },
  });
  const queuedReplyHasMore = queuedReplyRepliesResult.hasMore;
  const queuedReplyLoadMore = queuedReplyRepliesResult.loadMore;
  const queuedReplyReset = (queuedReplyRepliesResult as { reset?: () => Promise<void> }).reset;
  const replyPaginationOverride = useMemo(() => {
    if (!queuedReply || !post?.cid) return undefined;
    const queuedReplyReplies = (queuedReplyRepliesResult.updatedReplies?.length ? queuedReplyRepliesResult.updatedReplies : queuedReplyRepliesResult.replies) || [];
    return {
      hasMore: queuedReplyHasMore,
      loadMore: queuedReplyLoadMore,
      replies: mergeRepliesWithQueuedReply(queuedReplyReplies, queuedReply),
      reset: queuedReplyReset,
    };
  }, [post?.cid, queuedReply, queuedReplyHasMore, queuedReplyLoadMore, queuedReplyRepliesResult.replies, queuedReplyRepliesResult.updatedReplies, queuedReplyReset]);

  useEffect(() => {
    if (!post?.cid) return;
    if (previousThreadCidRef.current && previousThreadCidRef.current !== post.cid) {
      consumedThreadTopScrollRef.current = null;
    }
    previousThreadCidRef.current = post.cid;
  }, [post?.cid]);

  // Only the post needs a refresh: replies, including a linked one, come from its reply pages.
  const postCidForRefresh = post?.cid;
  const postRefresh = post?.refresh;
  const refreshThread = useMemo<RefreshThread | undefined>(() => {
    if (!postCidForRefresh || typeof postRefresh !== 'function') return undefined;

    return async ({ force, signal }) => {
      // Evicting reply pages briefly empties the reply feed, so only a manual Update clears
      // stale caches, as it did before Auto refreshed through the same path.
      let restoreEvictedCaches: (() => Promise<void>) | undefined;
      if (force) {
        try {
          restoreEvictedCaches = await evictThreadRefreshCaches(threadRefreshCommentsRef.current);
        } catch (cacheError) {
          console.error('Failed to clear stale thread cache before refresh:', cacheError);
        }
      }
      // An Update that fails, times out or is left behind would otherwise leave the thread with no
      // cached copy to show offline, so it puts back what it evicted.
      const restoreCaches = async () => {
        try {
          await restoreEvictedCaches?.();
        } catch (cacheError) {
          console.error('Failed to restore thread cache after a failed refresh:', cacheError);
        }
      };
      if (signal.aborted) void restoreCaches();
      else signal.addEventListener('abort', restoreCaches, { once: true });
      try {
        await postRefresh();
        signal.removeEventListener('abort', restoreCaches);
        return true;
      } catch (error) {
        console.error('Failed to refresh thread comments:', error);
        signal.removeEventListener('abort', restoreCaches);
        await restoreCaches();
        // The thread updater keeps the error for its Connection Error label to copy.
        throw error;
      }
    };
  }, [postCidForRefresh, postRefresh]);

  useThreadUpdater({ post: post?.cid ? post : undefined, refreshThread });
  useMarkPinnedThreadRead(post?.cid ? post : undefined);

  return (
    // 4chan's Christmas garland hangs over the thread (#delform), as over the board index.
    <div className={`${styles.content} ${shouldShowSnow() ? styles.garland : ''}`}>
      {shouldShowPostError && (
        <div className={styles.error}>
          <ErrorDisplay error={error} />
        </div>
      )}
      {hasThreadLoadFailed ? (
        <div className={styles.error}>{error ? <ErrorDisplay error={error} showImmediately={true} /> : capitalize(t('failed'))}</div>
      ) : (
        <Post post={displayPost} showAllReplies={true} targetReplyCid={targetReplyCid} replyPaginationOverride={isPostReady ? replyPaginationOverride : undefined} />
      )}
      {commentCid && mayNeedArchive && <ArchiveFallbackLink cid={commentCid} hash={hash} delay={!hasLiveLookupError} />}
      {shouldShowCommunityError && (
        <div className={styles.error}>
          <ErrorDisplay error={communityError} />
        </div>
      )}
      {shouldShowCommentError && (
        <div className={styles.error}>
          <ErrorDisplay error={comment?.error} />
        </div>
      )}
      {post?.cid && communityAddress ? (
        <>
          <PageFooterDesktop
            firstRow={
              <ThreadFooterFirstRow
                postCid={post.cid}
                threadNumber={post?.number}
                communityAddress={communityAddress}
                isThreadClosed={!!(post?.locked || isCommentArchived(post))}
              />
            }
            styleRow={<ThreadFooterStyleRow />}
          />
          <ThreadFooterMobile
            postCid={post.cid}
            threadNumber={post?.number}
            communityAddress={communityAddress}
            isThreadClosed={!!(post?.locked || isCommentArchived(post))}
          />
        </>
      ) : null}
    </div>
  );
};

export default PostPage;
