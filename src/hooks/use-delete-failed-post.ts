import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { Challenge, ChallengeVerification, Comment, PublishCommentOptions, deleteComment, usePublishComment } from '@bitsocial/bitsocial-react-hooks';
import { accountsStore as useAccountsStore } from '../lib/bitsocial-internals/stores';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import useChallengesStore from '../stores/use-challenges-store';
import useFailedPostRetryStore from '../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../stores/use-pending-post-navigation-store';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';
import { onFinalPublishError } from '../lib/utils/publish-error-utils';
import { hasSameTripcodeKeys, hasTripcodeProof, parseTripcodeInput, parseTripcodeProof, stripTripcodeProof } from '../lib/utils/tripcode-utils';
import useTripcodeStore from '../stores/use-tripcode-store';
import useSignTripcode from './use-sign-tripcode';
import useTripcodeRepublish from './use-tripcode-republish';

const retryExcludedFields = new Set([
  'accountId',
  'cid',
  'clients',
  'depth',
  'error',
  'errors',
  'index',
  'publishingState',
  'shortCommunityAddress',
  'state',
  'timestamp',
]);

type FailedPost = Partial<Comment> & {
  accountId?: string;
  cid?: string;
  index?: number;
  state?: string;
};

const cloneRetryValue = (value: unknown) => {
  if (Array.isArray(value)) {
    return [...value];
  }

  if (value && typeof value === 'object') {
    return { ...(value as Record<string, unknown>) };
  }

  return value;
};

const ownsAccountName = (accountId?: string, accountName?: string) => {
  const { accounts, accountNamesToAccountIds } = useAccountsStore.getState();
  return accountId && accountName && accounts[accountId]?.name === accountName && accountNamesToAccountIds[accountName] === accountId;
};

const getDeleteTarget = (post?: FailedPost) => post?.cid ?? post?.index;

export const getFailedPostRetryPublishOptions = (post?: FailedPost): PublishCommentOptions | undefined => {
  if (post?.state !== 'failed') {
    return undefined;
  }

  const retryOptions = Object.entries(post).reduce((acc, [key, value]) => {
    if (retryExcludedFields.has(key) || typeof value === 'undefined') {
      return acc;
    }

    acc[key] = cloneRetryValue(value);
    return acc;
  }, {} as PublishCommentOptions);

  if (retryOptions.author && typeof retryOptions.author === 'object' && !Array.isArray(retryOptions.author)) {
    const author = { ...retryOptions.author };
    delete author.shortAddress;
    // A tripcode proof signs the failed post's timestamp, and the retry publishes with a new one.
    if (typeof author.displayName === 'string') {
      const name = stripTripcodeProof(author.displayName);
      if (name) author.displayName = name;
      else delete author.displayName;
    }
    retryOptions.author = author;
  }

  // A post that failed before pkc-js keyed pre-answers by challenge index keeps them as an array, which pkc-js
  // now rejects. Retried without them, the board asks those challenges again and reads the flag from `flairs`.
  if (Array.isArray(retryOptions.challengeRequest?.challengeAnswers)) {
    delete retryOptions.challengeRequest;
  }

  const communityAddress = retryOptions.communityAddress ?? getCommentCommunityAddress(post);
  if (!communityAddress) {
    return undefined;
  }
  retryOptions.communityAddress = communityAddress;

  return retryOptions;
};

const useDeleteFailedPost = (post?: FailedPost, deleteRedirectPath?: string) => {
  const { t } = useTranslation();
  const [isDeletingFailedPost, setIsDeletingFailedPost] = useState(false);
  const [isRetryingFailedPost, setIsRetryingFailedPost] = useState(false);
  const addChallenge = useChallengesStore((state) => state.addChallenge);
  const navigate = useNavigate();
  // The account-comment index the republished post got, reported by the publish itself.
  const retryPendingIndexRef = useRef<number | undefined>(undefined);
  const canDeleteFailedPost = post?.state === 'failed' && typeof post?.index === 'number';
  const accountId = canDeleteFailedPost ? post.accountId : undefined;
  const accountName = useAccountsStore((state) => (accountId ? state.accounts[accountId]?.name : undefined));
  const { keepTripcode, forgetTripcode, onBeforeRepublish } = useTripcodeRepublish(canDeleteFailedPost ? post : undefined);
  const baseRetryPublishOptions = useMemo(() => getFailedPostRetryPublishOptions(post), [post]);
  // A tripcode post is signed again before its retry. Its password is never stored with the post, so the
  // retry uses the tripcode its account's name field holds now, and only if that gives the trips the post showed.
  const tripcodeInput = useTripcodeStore((state) => (post?.accountId ? state.inputs[post.accountId] : undefined));
  const signTripcode = useSignTripcode();
  const [signedRetryTripcode, setSignedRetryTripcode] = useState<{ post: FailedPost; displayName: string; timestamp: number }>();
  const retryAfterSigningRef = useRef(false);
  const retryPublishOptions = useMemo(
    () =>
      baseRetryPublishOptions && signedRetryTripcode && signedRetryTripcode.post === post
        ? {
            ...baseRetryPublishOptions,
            author: { ...baseRetryPublishOptions.author, displayName: signedRetryTripcode.displayName },
            timestamp: signedRetryTripcode.timestamp,
          }
        : baseRetryPublishOptions,
    [baseRetryPublishOptions, post, signedRetryTripcode],
  );
  const publishOptionsWithCallbacks = useMemo<PublishCommentOptions | undefined>(
    () =>
      retryPublishOptions
        ? {
            ...retryPublishOptions,
            accountName,
            ...(hasTripcodeProof(retryPublishOptions.author?.displayName) ? { onBeforeRepublish } : {}),
            onPendingComment: (pendingIndex: number) => {
              retryPendingIndexRef.current = pendingIndex;
            },
            onChallenge: (challenge: Challenge, comment: Comment, abandon: () => Promise<void>) => {
              // Deleting a failed reply can move another one into this row. The hooks pass an
              // abandon function for this publication, while the hook result targets the newest one.
              addChallenge([challenge, comment], async () => {
                forgetTripcode();
                await abandon();
              });
            },
            onChallengeVerification: async (challengeVerification: ChallengeVerification, comment: Comment) => {
              if (challengeVerification.challengeSuccess === true) forgetTripcode();
              alertChallengeVerificationFailed(challengeVerification, comment);
            },
            onError: onFinalPublishError((error: Error) => {
              console.error('Failed to retry failed post:', error);
              forgetTripcode();
              alert(`Failed to retry post: ${error.message}`);
            }),
          }
        : undefined,
    [accountName, addChallenge, forgetTripcode, onBeforeRepublish, retryPublishOptions],
  );
  const { publishComment } = usePublishComment(publishOptionsWithCallbacks);

  const onDeleteFailedPost = useCallback(() => {
    if (isDeletingFailedPost || isRetryingFailedPost || !canDeleteFailedPost) {
      return;
    }

    const targetComment = getDeleteTarget(post);
    if (typeof targetComment === 'undefined') {
      return;
    }

    setIsDeletingFailedPost(true);
    deleteComment(targetComment)
      .then(() => {
        setIsDeletingFailedPost(false);
        if (deleteRedirectPath) {
          navigate(deleteRedirectPath, { replace: true });
        }
      })
      .catch((error) => {
        console.error('Failed to delete failed post:', error);
        alert(`Failed to delete post: ${error instanceof Error ? error.message : 'Unknown error'}`);
        setIsDeletingFailedPost(false);
      });
  }, [canDeleteFailedPost, deleteRedirectPath, isDeletingFailedPost, isRetryingFailedPost, navigate, post]);

  const canRetryFailedPost = canDeleteFailedPost && Boolean(retryPublishOptions);

  const retryFailedPost = useCallback(async () => {
    const targetComment = getDeleteTarget(post);
    if (typeof targetComment === 'undefined' || typeof post?.index !== 'number') {
      setIsRetryingFailedPost(false);
      return;
    }

    const accountCommentIndex = post.index;
    // Only a new thread has a pending page. A retried reply shows in its thread like any reply just published.
    const hasPendingPage = !post?.parentCid;

    setIsRetryingFailedPost(true);
    retryPendingIndexRef.current = undefined;
    // Mark this pending row as mid-retry so the pending view does not treat the brief
    // post-delete gap (no addressable comment, no active challenge yet) as an abandoned challenge.
    const originalRow = hasPendingPage && accountId ? useAccountsStore.getState().accountsComments[accountId]?.[accountCommentIndex] : undefined;
    const finishRetry = hasPendingPage ? useFailedPostRetryStore.getState().startRetry(accountCommentIndex) : undefined;

    try {
      // deleteComment and publishComment each default to the active account at call time.
      // Keep both on the submitted row's account, even if deletion unmounts this hook.
      if (!ownsAccountName(accountId, accountName)) throw new Error(t('account_switched_before_publish'));
      await deleteComment(targetComment, accountName);
      if (!ownsAccountName(accountId, accountName)) throw new Error(t('account_switched_before_publish'));
      await publishComment();
    } catch (error) {
      console.error('Failed to retry failed post:', error);
      forgetTripcode();
      alert(`Failed to retry post: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      // Deletion can unmount this post while the pending page stays visible. Only the
      // retry still shown there should redirect it, before its marker is cleared.
      finishRetry?.(() => {
        if (deleteRedirectPath && usePendingPostNavigationStore.getState().visiblePendingPostIndex !== accountCommentIndex) return;
        // A pending URL indexes the active account. The same index can now name a different post.
        const { activeAccountId, accountsComments } = useAccountsStore.getState();
        // A rejected delete can leave the row untouched or fail after the hooks have
        // already shifted another post into this slot. Stay only for the original row.
        if (originalRow && accountId && activeAccountId === accountId && accountsComments[accountId]?.[accountCommentIndex] === originalRow) return;
        const index = retryPendingIndexRef.current;
        // The hooks can announce an index and then fail to store the replacement.
        if (accountId && activeAccountId === accountId && typeof index === 'number' && accountsComments[accountId]?.[index]) {
          navigate(`/pending/${index}`, { replace: true });
        } else if (deleteRedirectPath) {
          navigate(deleteRedirectPath, { replace: true });
        }
      });
      setIsRetryingFailedPost(false);
    }
  }, [accountId, accountName, deleteRedirectPath, forgetTripcode, navigate, post, publishComment, t]);

  // The retry publishes the options of the render that holds the new proof.
  useEffect(() => {
    if (!retryAfterSigningRef.current || signedRetryTripcode?.post !== post) return;
    retryAfterSigningRef.current = false;
    void retryFailedPost();
  }, [post, retryFailedPost, signedRetryTripcode]);

  const onRetryFailedPost = useCallback(async () => {
    if (isDeletingFailedPost || isRetryingFailedPost || !canRetryFailedPost || typeof getDeleteTarget(post) === 'undefined') {
      return;
    }

    const failedProof = parseTripcodeProof(post?.author?.displayName);
    if (!failedProof || !baseRetryPublishOptions) {
      await retryFailedPost();
      return;
    }

    // Retrying without the post's tripcode would drop its trip, or show another one, without a word.
    const tripcodeSecret = parseTripcodeInput(tripcodeInput).secret;
    if (!tripcodeSecret) {
      alert(t('tripcode_retry_mismatch'));
      return;
    }

    setIsRetryingFailedPost(true);
    try {
      let isSameTripcode = false;
      const signed = await signTripcode({
        secret: tripcodeSecret,
        readOptions: () => baseRetryPublishOptions,
        writeOptions: ({ displayName, timestamp }) => {
          isSameTripcode = hasSameTripcodeKeys(failedProof, parseTripcodeProof(displayName));
          if (!isSameTripcode) return;
          keepTripcode({ displayName, secret: tripcodeSecret, name: baseRetryPublishOptions.author?.displayName });
          retryAfterSigningRef.current = true;
          setSignedRetryTripcode({ post: post as FailedPost, displayName, timestamp });
        },
        isActive: () => true,
      });
      if (!signed || !isSameTripcode) setIsRetryingFailedPost(false);
      if (signed && !isSameTripcode) alert(t('tripcode_retry_mismatch'));
    } catch (error) {
      setIsRetryingFailedPost(false);
      alert(error instanceof Error ? error.message : String(error));
    }
  }, [baseRetryPublishOptions, canRetryFailedPost, isDeletingFailedPost, isRetryingFailedPost, keepTripcode, post, retryFailedPost, signTripcode, t, tripcodeInput]);

  return {
    canDeleteFailedPost,
    canRetryFailedPost,
    isDeletingFailedPost,
    isRetryingFailedPost,
    onDeleteFailedPost,
    onRetryFailedPost,
  };
};

export default useDeleteFailedPost;
