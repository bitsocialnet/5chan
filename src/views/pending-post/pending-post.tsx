import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { useAccountComment, useAccountComments } from '@bitsocial/bitsocial-react-hooks';
import { useDirectories } from '../../hooks/use-directories';
import { normalizeAccountCommentIndex } from '../../lib/utils/account-comment-index-utils';
import { getCommentCommunityAddress } from '../../lib/utils/comment-utils';
import { getPendingPostRouteBoardPath, getPendingPostRoutePost, getShownPendingUploadId, PENDING_UPLOAD_POST_INDEX } from '../../lib/utils/pending-post-route-state';
import { getBoardPath } from '../../lib/utils/route-utils';
import useChallengesStore from '../../stores/use-challenges-store';
import useFailedPostRetryStore, { isRetrying } from '../../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../../stores/use-pending-post-navigation-store';
import usePendingUploadPostStore from '../../stores/use-pending-upload-post-store';
import { Post } from '../../components/post';

type PendingAccountComment = {
  index?: number;
};

const hasPendingAccountCommentIndex = (accountComments: PendingAccountComment[] | undefined, accountCommentIndex: number) => {
  if (!accountComments || accountComments.length === 0) {
    return false;
  }

  let hasExplicitIndices = false;
  for (const accountComment of accountComments) {
    if (typeof accountComment?.index !== 'number') {
      continue;
    }

    hasExplicitIndices = true;
    if (accountComment.index === accountCommentIndex) {
      return true;
    }
  }

  return hasExplicitIndices ? false : accountCommentIndex < accountComments.length;
};

const PendingAccountPost = () => {
  const { accountComments, state: accountCommentsState } = useAccountComments();
  const { accountCommentIndex } = useParams<{ accountCommentIndex?: string }>();
  const location = useLocation();
  const normalizedAccountCommentIndex = normalizeAccountCommentIndex(accountCommentIndex);
  const isNavigatingToPendingPost = usePendingPostNavigationStore((state) => state.isNavigatingToPendingPost);
  const pendingPostNavigationIndex = usePendingPostNavigationStore((state) => state.pendingPostNavigationIndex);
  const hasNormalizedAccountCommentIndex = normalizedAccountCommentIndex !== undefined;
  const pending = useFailedPostRetryStore((state) => state.pending);
  const routeAttemptId = location.state?.retryAttemptId;
  const retry = pending && (pending.index === normalizedAccountCommentIndex || routeAttemptId === pending.attemptId) ? pending : undefined;
  const busy = useFailedPostRetryStore((state) => isRetrying(state, retry?.accountId, retry?.attemptId));
  // A deletion can shift the row before or after the retry claims it. A confirmed row loses its attempt ID.
  const retryPost =
    retry &&
    accountComments.find(
      (row) => row.accountId === retry.accountId && (row.publishAttemptId === (retry.replacementId ?? retry.attemptId) || (retry.cid && row.cid === retry.cid)),
    );
  const moved = retryPost && retryPost.index !== normalizedAccountCommentIndex;
  const storedPost = useAccountComment({ commentIndex: normalizedAccountCommentIndex });
  const routePost = getPendingPostRoutePost(location.state);
  const storedPostCommunityAddress = getCommentCommunityAddress(storedPost);
  const hasAddressableStoredPost = Boolean(storedPost?.cid || storedPostCommunityAddress);
  const observedAddressableStoredPostIndexRef = useRef<number | undefined>(undefined);
  const hadObservedAddressableStoredPost =
    typeof normalizedAccountCommentIndex === 'number' && observedAddressableStoredPostIndexRef.current === normalizedAccountCommentIndex;
  const hasLiveOptimisticHandoff = pendingPostNavigationIndex === normalizedAccountCommentIndex;
  const optimisticRoutePost =
    hasLiveOptimisticHandoff && !hasAddressableStoredPost && !hadObservedAddressableStoredPost && routePost?.index === normalizedAccountCommentIndex
      ? routePost
      : undefined;
  const post = retry ? retryPost : hasAddressableStoredPost ? storedPost : optimisticRoutePost || storedPost;
  const postCommunityAddress = getCommentCommunityAddress(post);
  const hasAddressablePost = Boolean(post?.cid || postCommunityAddress);
  const navigate = useNavigate();
  const directories = useDirectories();
  const routeBoardPath = getPendingPostRouteBoardPath(location.state);
  const postBoardPath = postCommunityAddress ? getBoardPath(postCommunityAddress, directories) : undefined;
  const pendingBoardPath = postBoardPath || routeBoardPath;
  const hasActiveChallenge = useChallengesStore((state) => state.challenges.length > 0);
  const lastPendingBoardRef = useRef<{ accountCommentIndex: number; boardPath: string } | null>(null);

  useEffect(() => {
    window.scrollTo(0, 0);
    return () => useFailedPostRetryStore.getState().clearPending();
  }, []);

  useEffect(() => {
    if (typeof normalizedAccountCommentIndex !== 'number') return;
    const index = normalizedAccountCommentIndex;
    usePendingPostNavigationStore.getState().showPendingPost(index);
    useFailedPostRetryStore.getState().showPending(index, routeAttemptId);
    return () => usePendingPostNavigationStore.getState().hidePendingPost(index);
  }, [normalizedAccountCommentIndex, routeAttemptId]);

  useEffect(() => {
    if (hasAddressableStoredPost && typeof normalizedAccountCommentIndex === 'number') {
      observedAddressableStoredPostIndexRef.current = normalizedAccountCommentIndex;
      usePendingPostNavigationStore.getState().clearPendingPostHandoff(normalizedAccountCommentIndex);
    }
  }, [hasAddressableStoredPost, normalizedAccountCommentIndex]);

  useEffect(() => {
    if (typeof normalizedAccountCommentIndex === 'number' && pendingBoardPath) {
      lastPendingBoardRef.current = { accountCommentIndex: normalizedAccountCommentIndex, boardPath: pendingBoardPath };
    }
  }, [normalizedAccountCommentIndex, pendingBoardPath]);

  const isValidAccountCommentIndex =
    !accountCommentIndex ||
    (hasNormalizedAccountCommentIndex &&
      (Boolean(optimisticRoutePost) || accountCommentsState !== 'succeeded' || hasPendingAccountCommentIndex(accountComments, normalizedAccountCommentIndex)));

  const lastPendingBoard = lastPendingBoardRef.current;
  const hasAuthoritativeMissingPost =
    accountCommentsState === 'succeeded' &&
    hasNormalizedAccountCommentIndex &&
    (!hasPendingAccountCommentIndex(accountComments, normalizedAccountCommentIndex) || (!hasLiveOptimisticHandoff && !hasAddressableStoredPost));
  const abandonedBoardPath =
    !hasActiveChallenge && !hasAddressablePost && (hasAuthoritativeMissingPost || hadObservedAddressableStoredPost)
      ? pendingBoardPath || (lastPendingBoard && lastPendingBoard.accountCommentIndex === normalizedAccountCommentIndex ? lastPendingBoard.boardPath : undefined)
      : undefined;

  useEffect(() => {
    if (!isNavigatingToPendingPost || pendingPostNavigationIndex !== normalizedAccountCommentIndex) return;

    const navigationIndex = normalizedAccountCommentIndex;
    const completeOwnedPendingNavigation = () => {
      const pendingNavigationStore = usePendingPostNavigationStore.getState();
      if (pendingNavigationStore.pendingPostNavigationIndex === null || pendingNavigationStore.pendingPostNavigationIndex === navigationIndex) {
        pendingNavigationStore.completePendingPostNavigation();
      }
    };

    let secondFrameId: number | undefined;
    const firstFrameId = window.requestAnimationFrame(() => {
      secondFrameId = window.requestAnimationFrame(completeOwnedPendingNavigation);
    });

    return () => {
      window.cancelAnimationFrame(firstFrameId);
      if (typeof secondFrameId === 'number') window.cancelAnimationFrame(secondFrameId);
      completeOwnedPendingNavigation();
    };
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- keyed on the route index; completeOwnedPendingNavigation re-reads the live store
  }, [isNavigatingToPendingPost, normalizedAccountCommentIndex]);

  useEffect(() => {
    if (!retry || busy || accountCommentsState !== 'succeeded') return;
    if (!retryPost) {
      navigate(retry.boardPath, { replace: true });
    } else if (moved && !retryPost.cid) {
      // Keep following the selected attempt when the corrected URL commits.
      navigate(`/pending/${retryPost.index}`, { replace: true, state: { retryAttemptId: retry.attemptId } });
    }
  }, [accountCommentsState, busy, moved, navigate, retry, retryPost]);

  useEffect(() => {
    if (!retry && !hasActiveChallenge && !isValidAccountCommentIndex) {
      navigate(abandonedBoardPath ? `/${abandonedBoardPath}` : '/not-found', { replace: true });
    }
  }, [abandonedBoardPath, hasActiveChallenge, retry, isValidAccountCommentIndex, navigate]);

  useEffect(() => {
    if (post?.cid && postBoardPath) {
      navigate(`/${postBoardPath}/thread/${post.cid}`, { replace: true });
    }
  }, [post?.cid, postBoardPath, navigate]);

  useEffect(() => {
    if (retry || hasAddressablePost || !isValidAccountCommentIndex) {
      return;
    }

    if (abandonedBoardPath) {
      usePendingPostNavigationStore.getState().clearPendingPostNavigation(normalizedAccountCommentIndex);
      navigate(`/${abandonedBoardPath}`, { replace: true });
    }
  }, [abandonedBoardPath, hasAddressablePost, retry, isValidAccountCommentIndex, navigate, normalizedAccountCommentIndex]);

  return (retry && (!retryPost || moved)) || abandonedBoardPath ? null : <Post key={storedPost?.publishAttemptId ?? normalizedAccountCommentIndex} post={post} />;
};

/** A new thread whose file is still being checked and uploaded; it has no account comment until it is published. */
const PendingUploadPost = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const pendingUploadPost = usePendingUploadPostStore((state) => {
    const shownId = getShownPendingUploadId(
      state.pendingUploadPosts.map((upload) => upload.id),
      location.state,
    );
    return state.pendingUploadPosts.find((upload) => upload.id === shownId);
  });
  const routeBoardPath = getPendingPostRouteBoardPath(location.state);
  const id = pendingUploadPost?.id;
  const previewPost = pendingUploadPost?.post;
  const post = useMemo(() => (previewPost ? { ...previewPost, pendingUploadId: id } : undefined), [id, previewPost]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  // Opened with nothing uploading, e.g. after a reload: the post was never published, so go back to its board. Once
  // the page has shown a post, whatever clears it (its publish, or a return to its form) navigates on its own, and
  // that navigation can commit after the clear, so the page must not send the author to the board meanwhile.
  const [openedWithoutPost] = useState(() => !pendingUploadPost);
  useEffect(() => {
    if (openedWithoutPost) navigate(routeBoardPath ? `/${routeBoardPath}` : '/', { replace: true });
  }, [navigate, openedWithoutPost, routeBoardPath]);

  return post ? <Post key={id} post={post} /> : null;
};

const PendingPost = () => {
  const { accountCommentIndex } = useParams<{ accountCommentIndex?: string }>();
  return accountCommentIndex === PENDING_UPLOAD_POST_INDEX ? <PendingUploadPost /> : <PendingAccountPost />;
};

export default PendingPost;
