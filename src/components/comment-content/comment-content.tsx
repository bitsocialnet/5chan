import { type ReactNode, Suspense, useMemo, useState } from 'react';
import { useLocation, useParams } from 'react-router-dom';
import { useShallow } from 'zustand/react/shallow';
import { Trans, useTranslation } from 'react-i18next';
import { Comment, useComment } from '@bitsocial/bitsocial-react-hooks';
import { communitiesPagesStore as useCommunitiesPagesStore } from '../../lib/bitsocial-internals/stores';
import usePostNumberStore, { getScopedNumberToCidMap } from '../../stores/use-post-number-store';
import getShortAddress from '../../lib/get-short-address';
import { getFormattedDate } from '../../lib/utils/time-utils';
import { getPurgedQuoteNumbers, isUnavailableQuoteTarget } from '../../lib/utils/quote-link-utils';
import { isPostPageView } from '../../lib/utils/view-utils';
import { useCompleteThreadCids } from '../../hooks/use-complete-thread-cids';
import useIsMobile from '../../hooks/use-is-mobile';
import useStateString from '../../hooks/use-state-string';
import { useCommunityField } from '../../hooks/use-stable-community';
import { useDirectories } from '../../hooks/use-directories';
import LoadingEllipsis from '../loading-ellipsis';
import BbcodeContent from '../bbcode-content';
import ErrorDisplay from '../error-display';
import ReplyQuotePreview from '../reply-quote-preview';
import Markdown from '../markdown';
import Tooltip from '../tooltip';
import styles from '../post-styles';
import capitalize from 'lodash/capitalize';
import { getCommentCommunityAddress, withResolvedCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { formatErrorMessageForDisplay } from '../../lib/utils/error-utils';
import { hasModQueueAccessRole } from '../../lib/utils/mod-access';
import { getPostOptionResults, isSageSupportedByBoard, stripSageMarker, trimCommentText } from '../../lib/utils/post-options-utils';
import { getDirectoryCodeForIdentifier, getRouteBoardIdentifier } from '../../lib/code-tags';
import { lazyImport } from '../../lib/import-failures';
import ImportErrorBoundary from '../import-error-boundary';
import BoardCheckStatus from './board-check-status';

// Few comments are crossposts, so the embed downloads with the first one shown instead of with every board visit.
const CrosspostEmbed = lazyImport(() => import('../crosspost-embed'));

const QuotedCidLink = ({ cid, isPurged, postCid }: { cid: string; isPurged?: boolean; postCid: string }) => {
  const quotedNumber = usePostNumberStore((state) => state.cidToNumber[cid]);
  const commentFromStore = useCommunitiesPagesStore((state) => state.comments[cid]);
  const commentFromHook = useComment({ commentCid: cid, onlyIfCached: true });
  // Prefer hook version to ensure 'number' property is populated for deeper nested replies in Virtuoso
  const quotedComment = commentFromHook?.number !== undefined ? commentFromHook : commentFromStore;
  const isOP = cid === postCid;
  // A comment cached before it was purged still looks available, so trust the loaded thread instead.
  const isUnavailable = isPurged || isUnavailableQuoteTarget(quotedComment);

  return <ReplyQuotePreview isQuotelinkReply={true} quotelinkReply={quotedComment} quotelinkNumber={quotedNumber} isQuotelinkUnavailable={isUnavailable} isOP={isOP} />;
};

const useScopedCidToNumber = (cids: string[]) => {
  const sortedUniqueCids = useMemo(() => {
    const uniqueCids = new Set<string>();
    for (const cid of cids) {
      if (cid) {
        uniqueCids.add(cid);
      }
    }
    return Array.from(uniqueCids).toSorted();
  }, [cids]);

  const selectCidToNumber = useMemo(
    () => (state: { cidToNumber: Record<string, number> }) => {
      if (sortedUniqueCids.length === 0) {
        return {} as Record<string, number>;
      }
      const nextCidToNumber: Record<string, number> = {};
      for (const cid of sortedUniqueCids) {
        const number = state.cidToNumber[cid];
        if (typeof number === 'number') {
          nextCidToNumber[cid] = number;
        }
      }
      return nextCidToNumber;
    },
    [sortedUniqueCids],
  );
  // The selector builds a new object on every call; useShallow keeps the result stable while its entries are unchanged.
  const cidToNumber = usePostNumberStore(useShallow(selectCidToNumber));

  return cidToNumber;
};

const getFailedCommentError = (comment: Comment | undefined): unknown => {
  if (comment?.state !== 'failed') return undefined;
  if (comment.error) return comment.error;
  return Array.isArray(comment.errors) ? comment.errors.find(Boolean) : undefined;
};

const getRoleByAddress = (roles: unknown, address?: string): string | undefined => {
  if (!roles || !address || typeof roles !== 'object') return undefined;

  const roleEntry = (roles as Record<string, { role?: unknown } | undefined>)[address];
  return typeof roleEntry?.role === 'string' ? roleEntry.role : undefined;
};

const ROLE_SENSITIVE_BBCODE_PATTERN = /\[(?:\/(?:b|i|u|s|color|size|quote|url)|(?:b|i|u|s|quote)|(?:color|size|url)(?:=[^\]\r\n]*)?)\]/i;

const containsRoleSensitiveBbcode = (content: string | undefined): boolean => Boolean(content && ROLE_SENSITIVE_BBCODE_PATTERN.test(content));

const CommentContent = ({
  appendContent,
  comment: post,
  prependContent,
  roles,
}: {
  appendContent?: ReactNode;
  comment: Comment;
  prependContent?: ReactNode;
  roles?: unknown;
}) => {
  const { t } = useTranslation();
  const params = useParams();
  const location = useLocation();
  const isInPostView = isPostPageView(location.pathname, params);
  const isMobile = useIsMobile();
  const resolvedPost = withResolvedCommentCommunityAddress(post);

  const { cid, content, deleted, edit, parentCid, postCid, pendingApproval, publishingState, quotedCids, reason, removed, state, timestamp } = resolvedPost || {};
  const communityAddress = getCommentCommunityAddress(resolvedPost);
  const hidesSageMarker = useCommunityField(parentCid ? communityAddress : undefined, isSageSupportedByBoard);
  const contentWithoutSage = hidesSageMarker && content ? stripSageMarker(content) : content;
  const directories = useDirectories();
  // The post's own board decides, so a post reads the same on every route; the route only stands in for a
  // post without a board address.
  const postOptionsDirectoryCode = getDirectoryCodeForIdentifier(communityAddress ?? getRouteBoardIdentifier(location.pathname), directories);
  // Only an edit that changed the text hides the results, since only that could add a marker once the CID is
  // known. A mod's edit of their own post resends the same text with a delete or undelete. Without the
  // signed record to compare against, any edited text counts.
  const isEdited = edit?.content !== undefined && edit.content !== resolvedPost?.raw?.comment?.content;
  const postOptionResults = useMemo(
    () => getPostOptionResults({ content: contentWithoutSage, cid, timestamp, directoryCode: postOptionsDirectoryCode, isEdited }),
    [contentWithoutSage, cid, timestamp, postOptionsDirectoryCode, isEdited],
  );
  // Nothing enforces a trim on what peers publish, so blank lines around a comment are dropped here as
  // 4chan drops them on submit. Trimmed after the markers, which sit at either end of the text.
  const visibleContent = postOptionResults.content && trimCommentText(postOptionResults.content);
  const { diceText, fortune } = postOptionResults;
  const authorAddress = resolvedPost?.author?.address;
  const authorRole = getRoleByAddress(roles, authorAddress);
  const isPrivilegedAuthor = hasModQueueAccessRole(authorRole);
  const shouldRenderBbcode = isPrivilegedAuthor;
  const shouldWaitForRoleSensitiveBbcode = roles === undefined && Boolean(authorAddress && communityAddress) && containsRoleSensitiveBbcode(visibleContent);
  const purged = resolvedPost?.commentModeration?.purged;
  // authorBanExpiresAt is set only on the comment a mod banned the author from, and stays after the ban ends, as
  // 4chan keeps the label. author.community.banExpiresAt is the author-wide ban on every comment, so it can't label a post.
  const banExpiresAt = resolvedPost?.authorBanExpiresAt;
  const banned = typeof banExpiresAt === 'number' && banExpiresAt > 0;
  const boardShortAddress = communityAddress && getShortAddress(communityAddress);

  const [showFullComment, setShowFullComment] = useState(false);
  const displayContent =
    visibleContent &&
    (!isInPostView && visibleContent.length > 1000 && !showFullComment && !isPrivilegedAuthor
      ? visibleContent.slice(0, 1000)
      : isInPostView && visibleContent.length > 2000 && !showFullComment && !isPrivilegedAuthor
        ? visibleContent.slice(0, 2000)
        : visibleContent);

  const quotelinkReplyFromStore = useCommunitiesPagesStore((state) => state.comments[parentCid]);
  const quotelinkReplyFromHook = useComment({ commentCid: parentCid, onlyIfCached: true });
  // Prefer hook version to ensure 'number' property is populated for deeper nested replies in Virtuoso
  const quotelinkReply = quotelinkReplyFromHook?.number !== undefined ? quotelinkReplyFromHook : quotelinkReplyFromStore;

  const isReply = !!parentCid;
  const isReplyingToReply = isReply && parentCid !== postCid;

  const contentNumbers = useMemo(() => {
    if (!visibleContent) return new Set<number>();
    return new Set([...visibleContent.matchAll(/(?<![>/\w])>>(\d+)(?![\d/])/g)].map((m) => parseInt(m[1], 10)));
  }, [visibleContent]);

  const relevantQuotedCids = useMemo(() => {
    const cids = quotedCids ? [...quotedCids] : [];
    if (parentCid) {
      cids.push(parentCid);
    }
    return cids;
  }, [quotedCids, parentCid]);

  const cidToNumber = useScopedCidToNumber(relevantQuotedCids);
  const filteredQuotedCids = useMemo(() => {
    if (!quotedCids?.length) return [];
    return quotedCids.filter((cid: string) => {
      const num = cidToNumber[cid];
      if (num === undefined) return false;
      return !contentNumbers.has(num);
    });
  }, [quotedCids, cidToNumber, contentNumbers]);

  const completeThreadCids = useCompleteThreadCids(postCid, cid);
  const purgedQuotedCids = useMemo(
    () => (completeThreadCids && quotedCids?.length ? [...new Set<string>(quotedCids)].filter((quotedCid) => !completeThreadCids.has(quotedCid)) : undefined),
    [completeThreadCids, quotedCids],
  );
  // Joined into a string so the selector returns a stable value.
  const purgedQuoteNumbersKey = usePostNumberStore((state) =>
    purgedQuotedCids?.length
      ? getPurgedQuoteNumbers({
          cidToNumber: state.cidToNumber,
          contentNumbers,
          numberToCid: getScopedNumberToCidMap(state.numberToCid, communityAddress),
          purgedQuotedCids,
          replyNumber: resolvedPost?.number,
          threadNumber: postCid ? state.cidToNumber[postCid] : undefined,
        }).join(',')
      : '',
  );
  const purgedQuoteNumbers = useMemo(() => (purgedQuoteNumbersKey ? new Set(purgedQuoteNumbersKey.split(',').map(Number)) : undefined), [purgedQuoteNumbersKey]);

  const parentNumber = parentCid ? cidToNumber[parentCid] : undefined;
  const shouldShowReplyingToReply = isReplyingToReply && parentNumber !== undefined && !contentNumbers.has(parentNumber);

  const stateString = useStateString(resolvedPost);
  const hasFailedState = state === 'failed';
  const failedError = getFailedCommentError(resolvedPost);
  const failedErrorMessage = formatErrorMessageForDisplay(failedError);
  const shouldShowUnpublishedStateDetails =
    !cid && !(prependContent && (state === 'unconfirmed' || publishingState === 'cancellation-pending')) && (!hasFailedState || Boolean(failedError));
  const reasonMessage = reason ? `${capitalize(t('reason'))}: ${reason}` : undefined;
  const pendingApprovalReason = pendingApproval ? reason?.trim() : undefined;
  const pendingApprovalReasonMessage = pendingApprovalReason
    ? t('pending_mod_approval_reason', {
        reason: pendingApprovalReason,
        interpolation: { escapeValue: false },
      })
    : undefined;

  const loadingString = (
    <div className={styles.stateString}>
      {publishingState === 'already-published' ? (
        t('post_already_published')
      ) : state === 'unconfirmed' ? (
        t('post_delivery_unknown')
      ) : failedError ? (
        <ErrorDisplay error={failedError} displayMessage={failedErrorMessage ?? capitalize(t('error'))} inline={true} showImmediately={true} />
      ) : !hasFailedState ? (
        publishingState === 'waiting-challenge' || publishingState === 'waiting-challenge-verification' ? (
          <BoardCheckStatus communityAddress={communityAddress} verifyingAnswers={publishingState === 'waiting-challenge-verification'} />
        ) : (
          <LoadingEllipsis string={stateString || t('loading')} />
        )
      ) : (
        stateString || capitalize(t('failed'))
      )}
    </div>
  );
  const renderContent = (value: string | undefined) =>
    shouldWaitForRoleSensitiveBbcode && containsRoleSensitiveBbcode(value) ? (
      <span className={styles.stateString}>
        <LoadingEllipsis string={t('loading')} />
      </span>
    ) : shouldRenderBbcode ? (
      <BbcodeContent content={value || ''} postCid={postCid} communityAddress={communityAddress} purgedQuoteNumbers={purgedQuoteNumbers} />
    ) : (
      <Markdown content={value || ''} postCid={postCid} communityAddress={communityAddress} purgedQuoteNumbers={purgedQuoteNumbers} />
    );

  return (
    <blockquote className={`${styles.postMessage} ${!isReply && isMobile && styles.clampLines}`}>
      {prependContent && (
        <>
          {prependContent}
          <br />
        </>
      )}
      {isReply &&
        !hasFailedState &&
        !(deleted || removed || purged) &&
        (filteredQuotedCids.length > 0
          ? filteredQuotedCids.map((cid: string) => <QuotedCidLink key={cid} cid={cid} isPurged={purgedQuotedCids?.includes(cid)} postCid={postCid} />)
          : shouldShowReplyingToReply && <ReplyQuotePreview isQuotelinkReply={true} quotelinkReply={quotelinkReply} quotelinkNumber={parentNumber} />)}
      {purged ? (
        <span className={styles.grayEditMessage}>{capitalize(t('this_post_was_purged'))}</span>
      ) : removed ? (
        reasonMessage ? (
          <>
            <span className={styles.redEditMessage}>({t('this_post_was_removed')})</span>
            <br />
            <br />
            {renderContent(reasonMessage)}
          </>
        ) : (
          <span className={styles.grayEditMessage}>{capitalize(t('this_post_was_removed'))}.</span>
        )
      ) : deleted ? (
        reasonMessage ? (
          <>
            <span className={styles.grayEditMessage}>{t('user_deleted_this_post')}</span> {renderContent(reasonMessage)}
          </>
        ) : (
          <span className={styles.grayEditMessage}>{t('user_deleted_this_post')}</span>
        )
      ) : (
        <>
          {diceText && (
            <strong>
              {diceText}
              <br />
              <br />
            </strong>
          )}
          {displayContent && renderContent(displayContent)}
          {fortune && (
            <span className='fortune' style={{ color: fortune.color }}>
              <br />
              <br />
              <strong>Your fortune: {fortune.text}</strong>
            </span>
          )}
          {pendingApproval && (
            <>
              <br />
              <br />
              <span className={styles.pendingApproval}>({t('pending_mod_approval')})</span>
              {pendingApprovalReasonMessage ? (
                <>
                  <br />
                  <br />
                  <span className={styles.pendingApprovalReason}>{renderContent(pendingApprovalReasonMessage)}</span>
                </>
              ) : null}
            </>
          )}
          {((!isInPostView && visibleContent?.length > 1000 && !showFullComment) || (isInPostView && visibleContent?.length > 2000 && !showFullComment)) &&
            !isPrivilegedAuthor && (
              <span className={styles.abbr}>
                <br />
                <br />
                <Trans
                  i18nKey={'comment_too_long'}
                  shouldUnescape={true}
                  components={{
                    1: (
                      <button
                        type='button'
                        key={cid}
                        aria-label={t('view')}
                        tabIndex={0}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setShowFullComment(true);
                          }
                        }}
                        onClick={() => setShowFullComment(true)}
                      />
                    ),
                  }}
                />
              </span>
            )}
          {resolvedPost?.crosspost && (
            <ImportErrorBoundary>
              <Suspense fallback={null}>
                <CrosspostEmbed crosspost={resolvedPost.crosspost} spoiler={resolvedPost.spoiler} />
              </Suspense>
            </ImportErrorBoundary>
          )}
        </>
      )}
      {banned && (
        <span className={styles.removedContent}>
          <br />
          <br />
          <Tooltip
            content={`${t('ban_expires_at', {
              address: boardShortAddress,
              timestamp: banExpiresAt ? getFormattedDate(banExpiresAt) : '',
              interpolation: { escapeValue: false },
            })}${reason ? `. ${capitalize(t('reason'))}: "${reason}"` : ''}`}
          >
            {`(${t('user_banned_for_this_post')})`}
          </Tooltip>
        </span>
      )}
      {shouldShowUnpublishedStateDetails && (
        <>
          <br />
          <br />
          {loadingString}
        </>
      )}
      {appendContent && (
        <>
          <br />
          <br />
          {appendContent}
        </>
      )}
    </blockquote>
  );
};

export default CommentContent;
