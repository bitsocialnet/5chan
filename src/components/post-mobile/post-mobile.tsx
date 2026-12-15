import { useContext, useEffect, useLayoutEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useLocation, useNavigationType, useParams } from 'react-router-dom';
import { Virtuoso, VirtuosoHandle, StateSnapshot } from 'react-virtuoso';
import { Comment, resolveReplySortType, useAccountComment, useEditedComment, useReplies } from '@bitsocial/bitsocial-react-hooks';
import getShortAddress from '../../lib/get-short-address';
import { getSpoilerThumbnail } from '../../lib/spoiler-thumbnails';
import styles from '../post-styles';
import { shouldShowSnow } from '../../stores/use-special-theme-store';
import { CommentMediaInfo, getCommentFileCount, getCommentGalleryMediaInfos } from '../../lib/utils/media-utils';
import { getTextColorForBackground, hashStringToColor } from '../../lib/utils/post-utils';
import { getFormattedDate, getFormattedTimeAgo } from '../../lib/utils/time-utils';
import { isPendingApprovalAwaiting } from '../../lib/utils/pending-approval-moderation';
import { parseHttpUrl } from '../../lib/utils/url-utils';
import { isAllView, isModQueueView, isModView, isPendingPostView, isPostPageView, isSearchView, isSubscriptionsView } from '../../lib/utils/view-utils';
import { formatUserIDForDisplay } from '../../lib/utils/string-utils';
import { hasTripcodeProof, stripTripcodeProof } from '../../lib/utils/tripcode-utils';
import useModQueueStore from '../../stores/use-mod-queue-store';
import { findDirectoryByAddress, useDirectories } from '../../hooks/use-directories';
import { useDirectoryEntry } from '../../hooks/use-directory-entry';
import { getBoardPath } from '../../lib/utils/route-utils';
import useAuthorAddressClick from '../../hooks/use-author-address-click';
import { useCommentMediaInfo } from '../../hooks/use-comment-media-info';
import useCountLinksInReplies from '../../hooks/use-count-links-in-replies';
import useHide from '../../hooks/use-hide';
import { useIsOwnComment } from '../../hooks/use-is-own-comment';
import { useActiveAccountField } from '../../hooks/use-active-account-field';
import useStateString from '../../hooks/use-state-string';
import useScrollToReply from '../../hooks/use-scroll-to-reply';
import { useCurrentTime } from '../../hooks/use-current-time';
import { useBoardPseudonymityMode } from '../../hooks/use-board-pseudonymity-mode';
import CommentContent from '../comment-content';
import CommentMedia, { MediaLoadFailureInfo } from '../comment-media';
import FailedPublishNotice from '../failed-publish-notice';
import LoadingEllipsis from '../loading-ellipsis';
import PendingUploadFile from '../pending-upload-file';
import PostAuthorFlags from '../post-author-flags';
import PostFlashTag from '../post-flash-tag';
import PosterTrip from '../poster-trip';
import PostTransferredTag from '../post-transferred-tag';
import PostMenuMobile from './post-menu-mobile/post-menu-mobile';
import ReplyQuotePreview from '../reply-quote-preview';
import Tooltip from '../tooltip';
import TimeAgoTooltip from '../time-ago-tooltip';
import type { PostProps } from '../../lib/utils/post-props';
import capitalize from 'lodash/capitalize';
import lowerCase from 'lodash/lowerCase';
import useReplyModalStore from '../../stores/use-reply-modal-store';
import { getPageDraftKey } from '../../lib/utils/location-draft-utils';
import { selectPostMenuProps } from '../../lib/utils/post-menu-props';
import useFeedResetStore from '../../stores/use-feed-reset-store';
import useThreadNewReplies from '../../hooks/use-thread-new-replies';
import useRegisterFreshReplies from '../../hooks/use-register-fresh-replies';
import useQuotedByMap from '../../hooks/use-quoted-by-map';
import usePendingCommentModerationActions from '../../hooks/use-pending-comment-moderation-actions';
import useProgressiveRender from '../../hooks/use-progressive-render';
import useReplyHeightEstimates from '../../hooks/use-reply-height-estimates';
import useFreshReplies from '../../hooks/use-fresh-replies';
import { CompleteThreadCidsContext } from '../../hooks/use-complete-thread-cids';
import { BOARD_REPLIES_PREVIEW_FETCH_SIZE, BOARD_REPLIES_PREVIEW_VISIBLE_COUNT, REPLIES_PER_PAGE } from '../../lib/constants';
import { isCommentArchived } from '../../lib/utils/comment-moderation-utils';
import { formatErrorForDisplay } from '../../lib/utils/error-utils';
import { getModQueueCommentRoute, getQueuedCommentRouteState } from '../../lib/utils/mod-queue-utils';
import { filterRepliesForDisplay, getPreviewDisplayReplies, hasEnoughPreviewReplies } from '../../lib/utils/replies-preview-utils';
import { getRenderableMobileBacklinks } from '../../lib/utils/reply-backlink-utils';
import { getThreadTopNavigationState, scrollThreadContainerToTop } from '../../lib/utils/thread-scroll-utils';
import useDeleteFailedPost from '../../hooks/use-delete-failed-post';
import usePrefetchIntent from '../../hooks/use-prefetch-intent';
import { getThreadPostCountsByAuthor } from '../../lib/utils/author-post-counts';
import { getReplyListKey, withResolvedCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getCommentUserID, preservePublishedUserID } from '../../lib/utils/comment-user-id-utils';
import { getFeedPostHeightEstimate, getReplyHeightEstimates, reportReplyHeightAuditSample } from '../../lib/utils/pretext-height-estimates';
import { getAuthorBadge } from '../../lib/utils/author-display-utils';
import { hasCommentFlagsForDirectory } from '../../lib/board-flags';
import { shouldSuppressPostLoadingState } from '../../lib/utils/post-loading-state-utils';
import { getCompleteThreadCids, getPreloadedThreadReplies } from '../../lib/utils/quote-link-utils';

const RepliesFooter = ({ hasMore, loadingString }: { hasMore: boolean; loadingString: string }) =>
  hasMore ? (
    <div className={styles.stateString}>
      <LoadingEllipsis string={loadingString} />
    </div>
  ) : null;

// Store scroll position for replies virtuoso across navigations
const lastVirtuosoStates: { [key: string]: StateSnapshot } = {};

// Media reports the browser-normalized URL. Ignore failures from links the post no longer uses.
const getMediaLoadFailureInfo = (failedUrl?: string, link?: string) =>
  failedUrl && link && failedUrl === parseHttpUrl(link)?.href ? <MediaLoadFailureInfo url={failedUrl} /> : undefined;

const PostInfoAndMedia = ({
  onMediaLoadFailureChange,
  post,
  postReplyCount = 0,
  roles,
  threadNumber,
  postsByAuthorInThread,
}: PostProps & { onMediaLoadFailureChange?: (url: string | undefined) => void; postsByAuthorInThread?: Map<string, number> }) => {
  const { t } = useTranslation();
  const directories = useDirectories();
  const resolvedPost = withResolvedCommentCommunityAddress(post);
  const { author, cid, deleted, locked, parentCid, pinned, postCid, reason, removed, state, communityAddress, timestamp } = resolvedPost || {};
  const archived = isCommentArchived(resolvedPost);
  const purged = resolvedPost?.commentModeration?.purged;
  const boardPath = communityAddress ? getBoardPath(communityAddress, directories) : undefined;
  const directoryEntry = useDirectoryEntry(communityAddress);
  const showAuthorFlags = !(deleted || removed || purged);
  const displayBoardPath = boardPath && communityAddress ? (boardPath !== communityAddress ? boardPath : getShortAddress(communityAddress)) : undefined;
  const isReply = parentCid;
  const title = post?.title?.trim();
  const { address } = author || {};
  const displayName = stripTripcodeProof(author?.displayName)?.trim();
  const showTripcode = !(deleted || removed || purged) && hasTripcodeProof(author?.displayName);
  const authorBadge = getAuthorBadge({ address, role: roles?.[address]?.role });

  const params = useParams();
  const location = useLocation();
  const isInAllView = isAllView(location.pathname);
  const isInPostPageView = isPostPageView(location.pathname, params);
  const isInSubscriptionsView = isSubscriptionsView(location.pathname, params);
  const isInModView = isModView(location.pathname);
  // Search results come from every board, and unlike the multiboard feeds they can be replies too.
  const isInSearchView = isSearchView(location.pathname);
  const showBoardLabel = (isInAllView || isInSubscriptionsView || isInModView || isInSearchView) && (!isReply || isInSearchView);
  const isInModQueueView = isModQueueView(location.pathname);
  const getAlertThresholdSeconds = useModQueueStore((state) => state.getAlertThresholdSeconds);
  const currentTime = useCurrentTime(isInModQueueView ? 60 : false);
  const accountAddress = useActiveAccountField((account) => account?.author?.address);

  // Check if user is mod of this board
  const accountRole = roles?.[accountAddress]?.role;
  const isAccountMod = accountRole === 'admin' || accountRole === 'owner' || accountRole === 'moderator';

  // Check if post is pending approval and user is mod (for post page view)
  const pendingApproval = resolvedPost?.pendingApproval;
  const shouldShowPendingApprovalButtons = isInPostPageView && !isInModQueueView && pendingApproval && isAccountMod && communityAddress;

  // Moderation actions for pending approval posts
  const {
    handleApprove: handlePendingApprove,
    handleReject: handlePendingReject,
    isPublishing: isPublishingPending,
    status: pendingStatus,
    errorMessage: pendingErrorMessage,
  } = usePendingCommentModerationActions({
    comment: resolvedPost,
    commentCid: cid,
    communityAddress,
    enabled: !!shouldShowPendingApprovalButtons,
  });

  const commentMediaInfo = useCommentMediaInfo(resolvedPost);
  const galleryMediaInfos = getCommentGalleryMediaInfos(resolvedPost?.gallery);
  const spoilerThumbnail = resolvedPost?.spoiler ? getSpoilerThumbnail(communityAddress, directories) : undefined;

  // Check if post is awaiting approval and over threshold (for mod queue view)
  const isAwaitingApproval = isInModQueueView && isPendingApprovalAwaiting(resolvedPost);
  const timeWaiting = timestamp ? currentTime - timestamp : 0;
  const alertThresholdSeconds = getAlertThresholdSeconds();
  const isOverThreshold = isAwaitingApproval && timeWaiting > alertThresholdSeconds;

  const hasFailedState = state === 'failed';
  const postMenuProps = selectPostMenuProps(resolvedPost);

  const pseudonymityMode = useBoardPseudonymityMode(communityAddress);
  const showUserID = pseudonymityMode === 'per-post';
  const userID = getCommentUserID(resolvedPost);

  const handleUserAddressClick = useAuthorAddressClick();
  const numberOfPostsByAuthor = (() => {
    if (!showUserID || deleted || removed || purged || !userID || !postCid) {
      return 0;
    }

    return Math.max(postsByAuthorInThread?.get(userID) ?? 0, 1);
  })();

  const userIDBackgroundColor = hashStringToColor(userID);
  const userIDTextColor = getTextColorForBackground(userIDBackgroundColor);

  const { hidden } = useHide({ cid: cid || '', comment: resolvedPost });

  // Selector-scoped: see post-desktop.tsx.
  const openReplyModal = useReplyModalStore((state) => state.openReplyModal);

  const onReplyModalClick = () => {
    if (deleted) {
      alert(t(isReply ? 'this_reply_was_deleted' : 'this_thread_was_deleted'));
      return;
    }
    if (removed || purged) {
      alert(t(isReply ? 'this_reply_was_removed' : 'this_thread_was_removed'));
      return;
    }
    if (archived && !isReply) {
      alert(t('thread_archived'));
      return;
    }
    if (cid && postCid && communityAddress && openReplyModal) {
      openReplyModal(getPageDraftKey(location), cid, resolvedPost?.number, postCid, threadNumber, communityAddress);
    }
  };

  const threadRoute = cid ? (boardPath ? `/${boardPath}/thread/${cid}` : `/thread/${cid}`) : undefined;
  const threadTopNavigationState = !isReply ? getThreadTopNavigationState(cid) : undefined;

  const onLinkToPostClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (!cid || !threadRoute) {
      e.preventDefault();
      return;
    }

    if (!isInPostPageView || isReply) return;

    e.preventDefault();
    scrollThreadContainerToTop(cid);
  };

  return (
    <>
      <div className={styles.postInfo} data-post-info-cid={cid}>
        <PostMenuMobile postMenu={postMenuProps} editMenuPost={resolvedPost} />
        <span className={(hidden || ((removed || deleted || purged) && !reason)) && parentCid ? styles.postDesktopHidden : ''}>
          <span className={styles.nameBlock}>
            <span
              className={`${styles.name} ${authorBadge && !(deleted || removed || purged) ? (authorBadge.icon === 'mod' ? styles.capcodeMod : styles.capcodeAdmin) : ''}`}
            >
              {removed ? (
                capitalize(t('removed'))
              ) : deleted ? (
                capitalize(t('deleted'))
              ) : purged ? (
                capitalize(t('purged'))
              ) : displayName ? (
                displayName.length <= 20 ? (
                  displayName
                ) : (
                  <Tooltip content={displayName.length < 1000 ? displayName : displayName.slice(0, 1000) + `... ${t('display_name_too_long')}`}>
                    {displayName.slice(0, 20) + '(...)'}
                  </Tooltip>
                )
              ) : (
                capitalize(t('anonymous'))
              )}
              {showTripcode && <PosterTrip comment={resolvedPost} />}{' '}
              {!(deleted || removed || purged) && authorBadge && (
                <span className={authorBadge.capitalizeLabel ? 'capitalize' : undefined}>
                  {' '}
                  ## {authorBadge.label}{' '}
                  <span className={styles.capcodeIconMobileWrapper}>
                    <span
                      className={`${styles.capcodeIconMobile} ${authorBadge.icon === 'mod' ? styles.capcodeModIcon : styles.capcodeAdminIcon}`}
                      title={authorBadge.title === '5chan Dev' ? authorBadge.title : t(authorBadge.title)}
                    />
                  </span>
                  &nbsp;
                </span>
              )}
            </span>
            {showUserID && (
              <>
                (ID: {''}
                {removed ? (
                  lowerCase(t('removed'))
                ) : deleted ? (
                  lowerCase(t('deleted'))
                ) : purged ? (
                  lowerCase(t('purged'))
                ) : !userID && pseudonymityMode ? (
                  <span className={styles.pendingCid}>{hasFailedState ? '?' : capitalize(t('pending'))}</span>
                ) : (
                  <Tooltip
                    content={`${numberOfPostsByAuthor === 1 ? t('1_post_by_this_id') : t('x_posts_by_this_id', { number: numberOfPostsByAuthor })}`}
                    showTooltip={isInPostPageView || postReplyCount < 6}
                  >
                    <button
                      type='button'
                      title={t('highlight_posts')}
                      className={styles.userAddress}
                      tabIndex={0}
                      onClick={() => handleUserAddressClick(userID, postCid)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleUserAddressClick(userID, postCid);
                        }
                      }}
                      style={{ backgroundColor: userIDBackgroundColor, color: userIDTextColor }}
                    >
                      {formatUserIDForDisplay(userID)}
                    </button>
                  </Tooltip>
                )}
                ){' '}
              </>
            )}
            <PostAuthorFlags
              author={author}
              comment={resolvedPost}
              enabled={showAuthorFlags}
              directoryEnabled={hasCommentFlagsForDirectory(directoryEntry)}
              communityAddress={communityAddress}
            />
            <PostTransferredTag comment={resolvedPost} />
            <PostFlashTag comment={resolvedPost} directory={directoryEntry} />
            {pinned && (
              <span className={styles.stickyIconWrapper}>
                <img src='assets/icons/sticky.gif' alt='' className={styles.stickyIcon} title={t('sticky')} />
              </span>
            )}
            {locked && (
              <span className={`${styles.closedIconWrapper} ${pinned && styles.addPaddingInBetween}`}>
                <img src='assets/icons/closed.gif' alt='' className={styles.closedIcon} title={t('closed')} />
              </span>
            )}
            {archived && (
              <span
                className={`${styles.closedIconWrapper} ${!locked && !pinned ? styles.addPaddingBeforeReply : ''} ${pinned || locked ? styles.addPaddingInBetween : ''}`}
              >
                <img src='assets/icons/archived.gif' alt='' className={styles.closedIcon} title={t('archived')} />
              </span>
            )}
            {title && (
              <span className={styles.subjectWrapper}>
                {title.length <= 30 ? (
                  <span className={styles.subject}>{title}</span>
                ) : (
                  <Tooltip content={title.length < 1000 ? title : title.slice(0, 1000) + `... ${t('title_too_long')}`}>
                    <span className={styles.subject}>{title.slice(0, 30) + '(...)'}</span>
                  </Tooltip>
                )}
              </span>
            )}
          </span>
          <span className={styles.dateTimePostNum}>
            {communityAddress && showBoardLabel && boardPath && displayBoardPath && (
              <div className={styles.postNumLink}>
                {' '}
                <Link to={`/${boardPath}`}>Board: {displayBoardPath}</Link>
              </div>
            )}
            {isInModQueueView && isOverThreshold ? (
              <>
                <TimeAgoTooltip timestamp={timestamp}>
                  <span>{getFormattedDate(timestamp)}</span>
                </TimeAgoTooltip>{' '}
                (<span className={styles.alert}>{getFormattedTimeAgo(timestamp)}</span>)
              </>
            ) : (
              <TimeAgoTooltip timestamp={timestamp}>
                <span>{getFormattedDate(timestamp)}</span>
              </TimeAgoTooltip>
            )}{' '}
            {cid ? (
              <span className={styles.postNumLink}>
                <Link to={threadRoute || '#'} state={threadTopNavigationState} className={styles.linkToPost} title={t('link_to_post')} onClick={onLinkToPostClick}>
                  No.
                </Link>
                <button
                  type='button'
                  className={styles.replyToPost}
                  title={t('reply_to_post')}
                  tabIndex={0}
                  onMouseDown={onReplyModalClick}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onReplyModalClick();
                    }
                  }}
                >
                  {resolvedPost?.number || '?'}
                </button>
              </span>
            ) : (
              <>
                <span>No.</span>
                <span className={styles.pendingCid}>{hasFailedState ? '?' : capitalize(t('pending'))}</span>
              </>
            )}
            {shouldShowPendingApprovalButtons && (
              <div className={styles.modQueueActions}>
                {pendingStatus === 'approved' ? (
                  <span className={styles.modQueueStatusApproved}>{t('approved')}</span>
                ) : pendingStatus === 'rejected' ? (
                  <span className={styles.modQueueStatusRejected}>{t('rejected')}</span>
                ) : isPublishingPending ? (
                  <LoadingEllipsis string={t('publishing')} />
                ) : (
                  <>
                    {pendingStatus === 'failed' && (
                      <span className={styles.modQueueStatusRejected} title={pendingErrorMessage}>
                        {t('failed')}
                        {pendingErrorMessage ? `: ${pendingErrorMessage}` : ''}
                      </span>
                    )}
                    <button type='button' className={`button ${styles.approveButton}`} onClick={handlePendingApprove} disabled={isPublishingPending}>
                      {t('approve')}
                    </button>
                    <button type='button' className={`button ${styles.rejectButton}`} onClick={handlePendingReject} disabled={isPublishingPending}>
                      {t('reject')}
                    </button>
                  </>
                )}
              </div>
            )}
          </span>
        </span>
      </div>
      {(commentMediaInfo || galleryMediaInfos.length > 0) && !(deleted || removed || purged) && (
        <PostFiles galleryMediaInfos={galleryMediaInfos} post={resolvedPost} spoilerThumbnail={spoilerThumbnail}>
          {commentMediaInfo && (
            <PostMediaContent
              key={cid}
              commentMediaInfo={commentMediaInfo}
              onMediaLoadFailureChange={onMediaLoadFailureChange}
              post={resolvedPost}
              spoilerThumbnail={spoilerThumbnail}
            />
          )}
        </PostFiles>
      )}
      {typeof resolvedPost?.pendingUploadId === 'number' && (
        <PendingUploadFile pendingUploadId={resolvedPost.pendingUploadId} spoiler={resolvedPost.spoiler} spoilerThumbnail={spoilerThumbnail} />
      )}
    </>
  );
};

const PostMediaContent = ({
  commentMediaInfo,
  onMediaLoadFailureChange,
  post,
  spoilerThumbnail,
}: {
  commentMediaInfo: CommentMediaInfo;
  onMediaLoadFailureChange?: (url: string | undefined) => void;
  post: Comment | undefined;
  spoilerThumbnail?: string;
}) => {
  const [showThumbnail, setShowThumbnail] = useState(true);
  const { linkWidth, linkHeight, spoiler, deleted, removed, parentCid } = post || {};
  const purged = post?.commentModeration?.purged;

  return (
    <CommentMedia
      commentMediaInfo={commentMediaInfo}
      deleted={deleted}
      purged={purged}
      removed={removed}
      linkHeight={linkHeight}
      linkWidth={linkWidth}
      showThumbnail={showThumbnail}
      setShowThumbnail={setShowThumbnail}
      parentCid={parentCid}
      spoiler={spoiler}
      spoilerThumbnail={spoilerThumbnail}
      onMediaLoadFailureChange={onMediaLoadFailureChange}
    />
  );
};

/** A comment.gallery file, opened and closed on its own like the link's file. */
const GalleryFile = ({ commentMediaInfo, post, spoilerThumbnail }: { commentMediaInfo: CommentMediaInfo; post: Comment | undefined; spoilerThumbnail?: string }) => {
  const [showThumbnail, setShowThumbnail] = useState(true);

  return (
    <CommentMedia
      commentMediaInfo={commentMediaInfo}
      linkHeight={commentMediaInfo.linkHeight}
      linkWidth={commentMediaInfo.linkWidth}
      showThumbnail={showThumbnail}
      setShowThumbnail={setShowThumbnail}
      parentCid={post?.parentCid}
      spoiler={post?.spoiler}
      spoilerThumbnail={spoilerThumbnail}
    />
  );
};

/** The link's file, then the comment.gallery files. Several files sit in a row above the post text, as on vichan. */
const PostFiles = ({
  children,
  galleryMediaInfos,
  post,
  spoilerThumbnail,
}: {
  children?: React.ReactNode;
  galleryMediaInfos: CommentMediaInfo[];
  post: Comment | undefined;
  spoilerThumbnail?: string;
}) =>
  galleryMediaInfos.length === 0 ? (
    children
  ) : (
    <div className={styles.files}>
      {children}
      {galleryMediaInfos.map((mediaInfo, index) => (
        // Keyed by post like the link's file, so an opened file doesn't stay open for another post.
        <GalleryFile key={`${post?.cid}:${index}`} commentMediaInfo={mediaInfo} post={post} spoilerThumbnail={spoilerThumbnail} />
      ))}
    </div>
  );

interface ReplyBacklinksProps extends PostProps {
  directRepliesByParentCid?: Map<string, Comment[]>;
}

const ReplyBacklinks = ({ post, quotedByMap, directRepliesByParentCid }: ReplyBacklinksProps) => {
  const { cid, parentCid } = post || {};
  const { opBacklinks, directReplyBacklinks, quotedReplyBacklinks } = getRenderableMobileBacklinks({
    cid,
    parentCid,
    quotedByMap,
    directRepliesByParentCid,
  });

  return opBacklinks.length > 0 || directReplyBacklinks.length > 0 || quotedReplyBacklinks.length > 0 ? (
    <div className={styles.mobileReplyBacklinks}>
      {opBacklinks.map((reply: Comment) => (
        <ReplyQuotePreview key={`op-bl-${reply.cid}`} isBacklinkReply={true} backlinkReply={reply} />
      ))}
      {directReplyBacklinks.map((reply: Comment) => (
        <ReplyQuotePreview key={reply.cid} isBacklinkReply={true} backlinkReply={reply} />
      ))}
      {quotedReplyBacklinks.map((reply: Comment) => (
        <ReplyQuotePreview key={`qb-${reply.cid}`} isBacklinkReply={true} backlinkReply={reply} />
      ))}
    </div>
  ) : null;
};

const Reply = ({
  postReplyCount,
  reply,
  roles,
  threadNumber,
  quotedByMap,
  directRepliesByParentCid,
  postsByAuthorInThread,
  disableDeferredLayout,
}: PostProps & { directRepliesByParentCid?: Map<string, Comment[]>; postsByAuthorInThread?: Map<string, number>; disableDeferredLayout?: boolean }) => {
  const accountReply = useAccountComment({
    commentCid: reply?.cid,
    commentIndex: typeof reply?.index === 'number' ? reply.index : undefined,
  });
  const hasReplyIndex = typeof reply?.index === 'number';
  const isAccountReply = (hasReplyIndex && accountReply?.index === reply.index) || (!!reply?.cid && accountReply?.cid === reply.cid);
  let post = isAccountReply ? preservePublishedUserID(accountReply, reply) : reply;
  // handle pending mod or author edit
  const { editedComment } = useEditedComment({ comment: post });
  if (editedComment) {
    post = preservePublishedUserID(editedComment, reply);
  }
  post = withResolvedCommentCommunityAddress(post);
  const { cid, deleted, postCid, reason, removed, communityAddress } = post || {};
  const userID = getCommentUserID(post);
  const purged = post?.commentModeration?.purged;
  const directories = useDirectories();
  const boardPath = communityAddress ? getBoardPath(communityAddress, directories) : undefined;
  const location = useLocation();
  const route = boardPath ? `/${boardPath}/thread/${cid}` : `/thread/${cid}`;
  const isRouteLinkToReply = cid ? location.pathname.startsWith(route) : false;
  const { hidden } = useHide({ cid, comment: post });
  const { canDeleteFailedPost, canRetryFailedPost, isDeletingFailedPost, isRetryingFailedPost, onDeleteFailedPost, onRetryFailedPost } = useDeleteFailedPost(post);
  const failedPublishNotice = canDeleteFailedPost ? (
    <FailedPublishNotice
      isDeleting={isDeletingFailedPost}
      isRetrying={isRetryingFailedPost}
      onDelete={onDeleteFailedPost}
      onRetry={canRetryFailedPost ? onRetryFailedPost : undefined}
    />
  ) : undefined;
  const [failedMediaUrl, setFailedMediaUrl] = useState<string | undefined>();
  const mediaLoadFailureInfo = getMediaLoadFailureInfo(failedMediaUrl, post?.link);

  return (
    <div className={`${styles.replyMobile} ${disableDeferredLayout ? styles.pretextVirtualizedReply : ''}`}>
      <div className={styles.reply}>
        <div className={`${styles.replyContainer} ${isRouteLinkToReply && styles.highlight}`} data-cid={cid} data-author-address={userID} data-post-cid={postCid}>
          <PostInfoAndMedia
            onMediaLoadFailureChange={setFailedMediaUrl}
            post={post}
            postReplyCount={postReplyCount}
            postsByAuthorInThread={postsByAuthorInThread}
            roles={roles}
            threadNumber={threadNumber}
          />
          {post && !hidden && (!(removed || deleted || purged) || ((removed || deleted) && reason) || purged) && (
            <CommentContent appendContent={mediaLoadFailureInfo} comment={post} prependContent={failedPublishNotice} roles={roles} />
          )}
          {post && <ReplyBacklinks post={post} quotedByMap={quotedByMap} directRepliesByParentCid={directRepliesByParentCid} />}
        </div>
      </div>
    </div>
  );
};

const PostMobile = ({
  feedVirtualizationModeOverride,
  post,
  roles,
  replyPaginationOverride,
  replyVirtualizationModeOverride,
  showAllReplies,
  showReplies = true,
  targetReplyCid,
  isModQueue,
  modQueueStatus,
  modQueueError,
  isPublishing,
  onApprove,
  onReject,
  onTransfer,
  onRemoveFromModQueue,
}: PostProps) => {
  const { t } = useTranslation();
  const resolvedPost = withResolvedCommentCommunityAddress(post);
  const { cid, parentCid, postCid, replyCount, state, communityAddress } = resolvedPost || {};
  const userID = getCommentUserID(resolvedPost);
  const params = useParams();
  const location = useLocation();
  const navigationType = useNavigationType();
  const isInPendingPostView = isPendingPostView(location.pathname, params);
  const isInPostView = isPostPageView(location.pathname, params);
  const directories = useDirectories();
  const directoryEntry = findDirectoryByAddress(directories, communityAddress);
  const requirePostLinkIsMedia = directoryEntry?.features?.requirePostLinkIsMedia === true;
  const boardPath = communityAddress ? getBoardPath(communityAddress, directories) : undefined;
  const prefetchThread = usePrefetchIntent({ commentCid: cid, communityAddress });
  const modQueueThreadRoute = getModQueueCommentRoute(boardPath, resolvedPost?.cid);
  const modQueueThreadRouteState = getQueuedCommentRouteState(resolvedPost);
  const modQueueErrorMessage = formatErrorForDisplay(modQueueError);
  const modQueueRemoveButton = onRemoveFromModQueue ? (
    <button type='button' className='button' onClick={onRemoveFromModQueue} disabled={isPublishing}>
      {capitalize(t('modQueue.dismiss'))}
    </button>
  ) : null;
  const linksCount = useCountLinksInReplies(resolvedPost);
  const deleteFailedPostRedirectPath = isInPendingPostView ? (boardPath ? `/${boardPath}` : '/') : undefined;
  const hasReplyPaginationOverride = !!replyPaginationOverride;
  const shouldFetchReplies = showReplies && !isModQueue && !hasReplyPaginationOverride;
  const shouldUsePreview = shouldFetchReplies && !showAllReplies;
  const previewReplySortType = resolveReplySortType(resolvedPost, 'new');
  const fullReplySortType = resolveReplySortType(resolvedPost, 'old');
  const isOwnReply = useIsOwnComment();
  const cachedPreviewRepliesResult = useReplies({
    comment: shouldUsePreview ? resolvedPost : undefined,
    onlyIfCached: true,
    sortType: previewReplySortType,
    flat: true,
    repliesPerPage: BOARD_REPLIES_PREVIEW_FETCH_SIZE,
    accountComments: { newerThan: Infinity, append: true },
  });
  const cachedPreviewReplies = cachedPreviewRepliesResult.updatedReplies?.length ? cachedPreviewRepliesResult.updatedReplies : cachedPreviewRepliesResult.replies || [];
  const cachedPreviewDisplayCount = filterRepliesForDisplay(cachedPreviewReplies, isOwnReply).length;
  const hasEnoughCachedPreview = hasEnoughPreviewReplies({
    replyCount: resolvedPost?.replyCount,
    loadedCount: cachedPreviewDisplayCount,
    visibleCount: BOARD_REPLIES_PREVIEW_VISIBLE_COUNT,
  });
  const previewRepliesResult = useReplies({
    comment: shouldUsePreview && !hasEnoughCachedPreview ? resolvedPost : undefined,
    sortType: previewReplySortType,
    flat: true,
    repliesPerPage: BOARD_REPLIES_PREVIEW_FETCH_SIZE,
    accountComments: { newerThan: Infinity, append: true },
  });
  const fullRepliesResult = useReplies({
    comment: shouldFetchReplies && showAllReplies ? resolvedPost : undefined,
    sortType: fullReplySortType,
    flat: true,
    repliesPerPage: REPLIES_PER_PAGE,
    accountComments: { newerThan: Infinity, append: true },
  });
  const livePreviewReplies = previewRepliesResult.updatedReplies?.length ? previewRepliesResult.updatedReplies : previewRepliesResult.replies || [];
  const previewReplies = hasReplyPaginationOverride ? replyPaginationOverride.replies : hasEnoughCachedPreview ? cachedPreviewReplies : livePreviewReplies;
  const repliesResult = hasReplyPaginationOverride
    ? {
        hasMore: replyPaginationOverride.hasMore ?? false,
        loadMore: replyPaginationOverride.loadMore ?? (() => {}),
        replies: replyPaginationOverride.replies,
        reset: replyPaginationOverride.reset,
        updatedReplies: replyPaginationOverride.replies,
      }
    : showAllReplies
      ? fullRepliesResult
      : { ...previewRepliesResult, replies: previewReplies, updatedReplies: previewReplies };
  const { replies, hasMore, loadMore } = repliesResult;
  const updatedReplies = repliesResult.updatedReplies;
  const repliesForRender = updatedReplies?.length ? updatedReplies : replies || [];
  const freshRepliesForRender = useFreshReplies(repliesForRender, { post: resolvedPost });
  useRegisterFreshReplies(resolvedPost, freshRepliesForRender);
  const inheritedCompleteThreadCids = useContext(CompleteThreadCidsContext);
  const threadCid = parentCid ? undefined : cid;
  const completeThreadCids = useMemo(
    () =>
      // Only a thread's OP describes the whole thread; a quoted reply's preview inherits its set instead.
      getCompleteThreadCids({ hasMore: false, postCid: threadCid, replies: getPreloadedThreadReplies(resolvedPost?.replies), replyCount: resolvedPost?.replyCount }) ??
      (showAllReplies && (shouldFetchReplies || hasReplyPaginationOverride)
        ? getCompleteThreadCids({ hasMore, postCid: threadCid, replies: freshRepliesForRender, replyCount: resolvedPost?.replyCount })
        : undefined),
    [freshRepliesForRender, hasMore, hasReplyPaginationOverride, resolvedPost?.replies, resolvedPost?.replyCount, shouldFetchReplies, showAllReplies, threadCid],
  );
  const reset = (repliesResult as { reset?: () => Promise<void> }).reset;
  const setResetFunction = useFeedResetStore((s) => s.setResetFunction);
  useEffect(() => {
    if ((isInPostView || isInPendingPostView) && reset) {
      setResetFunction(() => {
        reset();
      });
    }
  }, [isInPostView, isInPendingPostView, reset, setResetFunction]);

  const isInPostPageView = isPostPageView(location.pathname, params);
  const { hidden, unhide } = useHide({ cid, comment: resolvedPost });

  const stateString = useStateString(resolvedPost) || t('loading_post');
  const hasFailedState = state === 'failed';
  const isReply = !!parentCid;
  const { canDeleteFailedPost, canRetryFailedPost, isDeletingFailedPost, isRetryingFailedPost, onDeleteFailedPost, onRetryFailedPost } = useDeleteFailedPost(
    resolvedPost,
    deleteFailedPostRedirectPath,
  );
  const failedPublishNotice = canDeleteFailedPost ? (
    <FailedPublishNotice
      isDeleting={isDeletingFailedPost}
      isRetrying={isRetryingFailedPost}
      onDelete={onDeleteFailedPost}
      onRetry={canRetryFailedPost ? onRetryFailedPost : undefined}
    />
  ) : undefined;
  const [failedMediaUrl, setFailedMediaUrl] = useState<string | undefined>();
  const mediaLoadFailureInfo = getMediaLoadFailureInfo(failedMediaUrl, resolvedPost?.link);

  // Author-deleted replies are hidden from thread replies, and moderator removals from everyone but their author.
  const filteredReplies = useMemo(() => filterRepliesForDisplay(freshRepliesForRender, isOwnReply), [freshRepliesForRender, isOwnReply]);
  const postsByAuthorInThread = useMemo(() => getThreadPostCountsByAuthor(resolvedPost, filteredReplies), [resolvedPost, filteredReplies]);
  const previewDisplayReplies = useMemo(() => getPreviewDisplayReplies(filteredReplies, BOARD_REPLIES_PREVIEW_VISIBLE_COUNT), [filteredReplies]);

  const directRepliesByParentCid = useMemo(() => {
    const map = new Map<string, Comment[]>();
    for (const reply of filteredReplies) {
      const directParentCid = reply?.parentCid;
      if (!directParentCid || !reply?.cid) continue;
      const existingReplies = map.get(directParentCid);
      if (existingReplies) {
        existingReplies.push(reply);
      } else {
        map.set(directParentCid, [reply]);
      }
    }
    return map;
  }, [filteredReplies]);

  const quotedByMap = useQuotedByMap(filteredReplies, communityAddress);
  const unreadMarkerCid = useThreadNewReplies({
    enabled: isInPostPageView && !!showAllReplies,
    hasMore: !!hasMore,
    post: resolvedPost,
    replies: filteredReplies,
  });
  const {
    defaultItemHeight: defaultReplyItemHeight,
    heightEstimates: replyHeightEstimates,
    itemSize: replyItemSize,
    metrics,
    windowWidth,
  } = useReplyHeightEstimates({
    directRepliesByParentCid,
    enabled: showAllReplies,
    isMobile: true,
    maxContentChars: showAllReplies ? 2000 : 1000,
    mode: replyVirtualizationModeOverride,
    quotedByMap,
    replies: filteredReplies,
  });
  const replyVirtualizationProps = replyItemSize ? { itemSize: replyItemSize } : {};
  const shouldUseFeedHeightEstimate = !showAllReplies && feedVirtualizationModeOverride !== 'off';
  const previewReplyHeightEstimates = useMemo(
    () =>
      !shouldUseFeedHeightEstimate || previewDisplayReplies.length === 0
        ? []
        : getReplyHeightEstimates({
            context: 'preview',
            directRepliesByParentCid,
            isMobile: true,
            maxContentChars: 1000,
            metrics,
            quotedByMap,
            replies: previewDisplayReplies,
            windowWidth,
          }),
    [directRepliesByParentCid, metrics, previewDisplayReplies, quotedByMap, shouldUseFeedHeightEstimate, windowWidth],
  );
  const getPreviewReplyDebugProps = useCallback(
    (index: number) => (import.meta.env.DEV && shouldUseFeedHeightEstimate ? { 'data-pretext-reply-estimate': previewReplyHeightEstimates[index] } : {}),
    [previewReplyHeightEstimates, shouldUseFeedHeightEstimate],
  );
  const feedHeightEstimate = useMemo(
    () =>
      !shouldUseFeedHeightEstimate
        ? undefined
        : getFeedPostHeightEstimate({
            directRepliesByParentCid,
            isMobile: true,
            metrics,
            post: resolvedPost,
            previewReplies: previewDisplayReplies,
            previewReplyEstimates: previewReplyHeightEstimates,
            quotedByMap,
            windowWidth,
          }),
    [directRepliesByParentCid, metrics, previewDisplayReplies, previewReplyHeightEstimates, quotedByMap, resolvedPost, shouldUseFeedHeightEstimate, windowWidth],
  );

  const visibleReplies = useProgressiveRender(filteredReplies, {
    batchSize: 50,
    intervalMs: 100,
    resetKey: cid,
    disabled: hasMore || !!targetReplyCid || !showAllReplies,
  });

  // Virtuoso scroll position management for infinite replies
  const virtuosoRef = useRef<VirtuosoHandle | null>(null);
  const virtuosoStateKey = `replies-mobile-${cid}`;

  const hasVirtualizedReplies = showAllReplies && !isInPendingPostView && showReplies && hasMore && !!resolvedPost?.replyCount;

  useLayoutEffect(() => {
    if (!hasVirtualizedReplies || !isInPostPageView) return;

    // Capture the handle before React clears its ref on unmount. Snapshotting every
    // scroll event serializes the complete item-size tree in the scrolling hot path.
    const virtuoso = virtuosoRef.current;
    const saveVirtuosoState = () => {
      virtuoso?.getState((snapshot: StateSnapshot) => {
        if (snapshot?.ranges?.length) {
          lastVirtuosoStates[virtuosoStateKey] = snapshot;
        }
      });
    };
    window.addEventListener('pagehide', saveVirtuosoState);
    return () => {
      saveVirtuosoState();
      window.removeEventListener('pagehide', saveVirtuosoState);
    };
  }, [virtuosoStateKey, hasVirtualizedReplies, isInPostPageView]);

  const lastVirtuosoState = navigationType === 'POP' ? lastVirtuosoStates?.[virtuosoStateKey] : undefined;

  const shouldScrollToReply = showAllReplies && showReplies && !isInPendingPostView && !!targetReplyCid;
  useScrollToReply({
    targetReplyCid,
    replies: filteredReplies,
    hasMore,
    loadMore,
    virtuosoRef,
    enabled: shouldScrollToReply,
  });

  const virtuosoFooter = useCallback(() => <RepliesFooter hasMore={hasMore} loadingString={t('loading')} />, [hasMore, t]);

  return (
    <CompleteThreadCidsContext.Provider value={completeThreadCids ?? inheritedCompleteThreadCids}>
      {hidden && !isInPostPageView ? (
        <>
          <hr className={styles.unhideButtonHr} />
          <span className={styles.mobileUnhideButton}>
            <button
              type='button'
              className='button'
              tabIndex={0}
              onClick={unhide}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  unhide();
                }
              }}
            >
              Show Hidden Thread
            </button>
          </span>
        </>
      ) : (
        <div className={styles.postMobile} data-pretext-height={shouldUseFeedHeightEstimate ? feedHeightEstimate : undefined}>
          {(showReplies || isModQueue) && (
            <div className={styles.hrWrapper}>
              <hr />
            </div>
          )}
          <div className={showReplies || isModQueue ? styles.thread : styles.quotePreview}>
            <div className={styles.postContainer}>
              <div
                className={`${styles.postOp} ${shouldShowSnow() ? styles.xmasHatWrapper : ''}`}
                data-thread-container-cid={cid}
                data-cid={cid}
                data-author-address={userID}
                data-post-cid={postCid}
              >
                {shouldShowSnow() && <img src='assets/xmashat.gif' className={styles.xmasHat} alt='' />}
                <PostInfoAndMedia
                  onMediaLoadFailureChange={setFailedMediaUrl}
                  post={resolvedPost}
                  postReplyCount={replyCount}
                  postsByAuthorInThread={postsByAuthorInThread}
                  roles={roles}
                  threadNumber={resolvedPost?.number}
                />
                {resolvedPost && <CommentContent appendContent={mediaLoadFailureInfo} comment={resolvedPost} prependContent={failedPublishNotice} roles={roles} />}
                {resolvedPost && <ReplyBacklinks post={resolvedPost} quotedByMap={quotedByMap} directRepliesByParentCid={directRepliesByParentCid} />}
              </div>
              {!isInPostView && !isInPendingPostView && (showReplies || isModQueue) && (
                <div className={styles.postLink}>
                  <span className={styles.info}>
                    {[
                      isModQueue ? `${capitalize(t('type'))}: ${capitalize(t(isReply ? 'reply' : 'post'))}` : null,
                      replyCount > 0 ? `${replyCount} Replies` : null,
                      linksCount > 0 ? `${linksCount} ${requirePostLinkIsMedia ? 'Images' : 'Links'}` : null,
                    ]
                      .filter(Boolean)
                      .join(' / ')}
                  </span>
                  {isModQueue ? (
                    <div className={styles.modQueueActions}>
                      {modQueueStatus === 'approved' ? (
                        <>
                          <span className={styles.modQueueStatusApproved}>{t('approved')}</span>
                          {modQueueRemoveButton}
                        </>
                      ) : modQueueStatus === 'rejected' ? (
                        <>
                          <span className={styles.modQueueStatusRejected}>{t('rejected')}</span>
                          {modQueueRemoveButton}
                        </>
                      ) : isPublishing ? (
                        <LoadingEllipsis string={t('publishing')} />
                      ) : (
                        <>
                          {modQueueStatus === 'failed' && (
                            <span className={styles.modQueueStatusRejected} title={modQueueErrorMessage}>
                              {t('failed')}
                              {modQueueErrorMessage ? `: ${modQueueErrorMessage}` : ''}
                            </span>
                          )}
                          {isReply && modQueueThreadRoute && (
                            <Link to={modQueueThreadRoute} state={modQueueThreadRouteState} className={`button ${styles.approveButton}`}>
                              {t('view_thread')}
                            </Link>
                          )}
                          <button type='button' className={`button ${styles.approveButton}`} onClick={onApprove} disabled={isPublishing}>
                            {t('approve')}
                          </button>
                          <button type='button' className={`button ${styles.rejectButton}`} onClick={onReject} disabled={isPublishing}>
                            {t('reject')}
                          </button>
                          {onTransfer && (
                            <button type='button' className='button' onClick={onTransfer} disabled={isPublishing}>
                              {t('trash')}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  ) : (
                    <Link to={boardPath ? `/${boardPath}/thread/${cid}` : `/thread/${cid}`} className='button' {...prefetchThread}>
                      {t('view_thread')}
                    </Link>
                  )}
                </div>
              )}
            </div>
            {/* Virtuoso infinite scroll for post page view when there's more content to paginate */}
            {hasVirtualizedReplies && (
              <Virtuoso
                defaultItemHeight={defaultReplyItemHeight}
                heightEstimates={replyHeightEstimates}
                {...replyVirtualizationProps}
                increaseViewportBy={{ bottom: 1200, top: 1200 }}
                totalCount={filteredReplies.length}
                data={filteredReplies}
                itemContent={(index, reply) => {
                  const renderableBacklinks = import.meta.env.DEV
                    ? getRenderableMobileBacklinks({
                        cid: reply.cid,
                        directRepliesByParentCid,
                        parentCid: reply.parentCid,
                        quotedByMap,
                      })
                    : undefined;
                  const backlinkCount = renderableBacklinks
                    ? renderableBacklinks.directReplyBacklinks.length + renderableBacklinks.opBacklinks.length + renderableBacklinks.quotedReplyBacklinks.length
                    : undefined;

                  return (
                    <div
                      className={`${styles.replyContainer} ${unreadMarkerCid && reply.cid === unreadMarkerCid ? styles.newPostsMarker : ''}`}
                      data-pretext-height={replyHeightEstimates?.[index]}
                      data-pretext-reply-backlink-count={backlinkCount}
                      data-pretext-reply-content-length={import.meta.env.DEV ? reply.content?.length || 0 : undefined}
                      data-pretext-reply-has-media={import.meta.env.DEV ? (getCommentFileCount(reply) > 0 ? '1' : '0') : undefined}
                      data-pretext-reply-number={import.meta.env.DEV ? reply.number : undefined}
                      data-pretext-reply-title-length={import.meta.env.DEV ? reply.title?.trim().length || 0 : undefined}
                      ref={(element) => reportReplyHeightAuditSample(element, replyHeightEstimates?.[index], reply.cid)}
                    >
                      <Reply
                        disableDeferredLayout={Boolean(replyItemSize)}
                        postReplyCount={replyCount}
                        reply={reply}
                        postsByAuthorInThread={postsByAuthorInThread}
                        roles={roles}
                        threadNumber={resolvedPost?.number}
                        quotedByMap={quotedByMap}
                        directRepliesByParentCid={directRepliesByParentCid}
                      />
                    </div>
                  );
                }}
                useWindowScroll={true}
                components={{ Footer: virtuosoFooter }}
                endReached={loadMore}
                ref={virtuosoRef}
                restoreStateFrom={lastVirtuosoState}
                initialScrollTop={lastVirtuosoState?.scrollTop}
              />
            )}
            {/* Non-virtualized rendering for post page view when all replies fit on one page */}
            {showAllReplies &&
              !isInPendingPostView &&
              showReplies &&
              !hasMore &&
              visibleReplies.map((reply) => (
                <div key={getReplyListKey(reply)} className={`${styles.replyContainer} ${unreadMarkerCid && reply.cid === unreadMarkerCid ? styles.newPostsMarker : ''}`}>
                  <Reply
                    postReplyCount={replyCount}
                    reply={reply}
                    postsByAuthorInThread={postsByAuthorInThread}
                    roles={roles}
                    threadNumber={resolvedPost?.number}
                    quotedByMap={quotedByMap}
                    directRepliesByParentCid={directRepliesByParentCid}
                  />
                </div>
              ))}
            {/* Non-virtualized rendering for board view (last 5 replies) */}
            {!showAllReplies &&
              !isInPendingPostView &&
              freshRepliesForRender &&
              showReplies &&
              previewDisplayReplies.map((reply, index) => (
                <div key={getReplyListKey(reply)} className={styles.replyContainer} {...getPreviewReplyDebugProps(index)}>
                  <Reply
                    // DOM-measured feeds also need the real reply height before it enters the viewport.
                    disableDeferredLayout={feedVirtualizationModeOverride !== undefined}
                    postReplyCount={replyCount}
                    reply={reply}
                    postsByAuthorInThread={postsByAuthorInThread}
                    roles={roles}
                    threadNumber={resolvedPost?.number}
                    quotedByMap={quotedByMap}
                    directRepliesByParentCid={directRepliesByParentCid}
                  />
                </div>
              ))}
          </div>
          {!isInPendingPostView &&
          stateString &&
          !hasFailedState &&
          state !== 'succeeded' &&
          !shouldSuppressPostLoadingState(resolvedPost) &&
          isInPostPageView &&
          !(!showReplies && !showAllReplies) ? (
            <div className={styles.stateString}>
              <LoadingEllipsis string={stateString} />
            </div>
          ) : (
            hasFailedState && <span className={styles.error}>{t('failed')}</span>
          )}
        </div>
      )}
    </CompleteThreadCidsContext.Provider>
  );
};

export default PostMobile;
