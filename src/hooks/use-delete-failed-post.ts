import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import {
  type AccountComment,
  type Challenge,
  type ChallengeVerification,
  type Comment,
  type PublishCommentOptions,
  deleteComment,
} from '@bitsocial/bitsocial-react-hooks';
import { accountsStore as useAccountsStore } from '../lib/bitsocial-internals/stores';
import { getStoredAuthorKey, isAccountPublishing, isSameAccountComment } from '../lib/bitsocial-internals/utils';
import { alertChallengeVerificationFailed } from '../lib/utils/challenge-utils';
import { offerCancellationSave } from '../stores/use-cancellation-save-store';
import useChallengesStore from '../stores/use-challenges-store';
import useFailedPostRetryStore, { isRetrying } from '../stores/use-failed-post-retry-store';
import usePendingPostNavigationStore from '../stores/use-pending-post-navigation-store';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';
import { onFinalPublishError } from '../lib/utils/publish-error-utils';
import { hasSameTripcodeKeys, parseTripcodeInput, parseTripcodeProof, stripTripcodeProof } from '../lib/utils/tripcode-utils';
import useTripcodeStore from '../stores/use-tripcode-store';
import useSignTripcode from './use-sign-tripcode';
import useTripcodeRepublish, { getTripcodeValidator } from './use-tripcode-republish';

const retryExcludedFields = new Set([
  'accountId',
  'accountName',
  'cid',
  'clients',
  'depth',
  'error',
  'errors',
  'index',
  'publishAttemptId',
  'publishingState',
  'shortCommunityAddress',
  'state',
  'timestamp',
]);

type FailedPost = Partial<Comment> & {
  accountId?: string;
  publishAttemptId?: string;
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

export const getFailedPostRetryPublishOptions = (post?: FailedPost): PublishCommentOptions | undefined => {
  if (!post || post.state !== 'failed') {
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

// The account hooks also label expired publications as failed. Only a stopped failure in
// the original account's history can be claimed. The SDK validates the draft and signer again.
const getRetryUnavailableReason = (post: FailedPost, stored?: AccountComment, ownerKey?: string) => {
  if (post.cid || post.publishingState !== 'failed' || stored?.state !== 'stopped' || stored.publishingState !== 'failed') return 'post_delivery_unknown';
  if (typeof globalThis.navigator?.locks?.request !== 'function') return 'post_retry_browser';
  if (!post.publishAttemptId || stored.publishAttemptId !== post.publishAttemptId || stored.cid || !getCommentCommunityAddress(post)) return 'post_retry_unavailable';
  const key = getStoredAuthorKey(stored.author);
  if (!key || (!post.signer && key !== ownerKey)) return 'post_retry_unavailable';
};

const useDeleteFailedPost = (post?: FailedPost, deleteRedirectPath?: string) => {
  const { t } = useTranslation();
  const [isDeletingFailedPost, setIsDeletingFailedPost] = useState(false);
  const navigate = useNavigate();
  const unconfirmed = post?.state === 'unconfirmed';
  const accountId = (post?.state === 'failed' || unconfirmed) && typeof post?.index === 'number' ? post.accountId : undefined;
  const attemptId = post?.publishAttemptId;
  const account = useAccountsStore((state) => (accountId ? state.accounts[accountId] : undefined));
  const stored = useAccountsStore((state) => (accountId && typeof post?.index === 'number' ? state.accountsComments[accountId]?.[post.index] : undefined));
  // An independent store update can replace a legacy row with an identical twin before the view
  // receives its new post. Bind Delete to the raw row observed with this particular view object.
  const legacyRow = useMemo(() => {
    if (post?.accountId && !post.publishAttemptId && typeof post.index === 'number') return useAccountsStore.getState().accountsComments[post.accountId]?.[post.index];
  }, [post]);
  const isRetryingFailedPost = useFailedPostRetryStore((state) => isRetrying(state, accountId, attemptId));
  const { keepTripcode, forgetTripcode, onBeforeRepublish } = useTripcodeRepublish(post);
  const signTripcode = useSignTripcode();
  const accountName = account?.name;
  // Unconfirmed delivery never expires to failed. Only a stopped exchange can be cleared locally.
  const canDeleteFailedPost = Boolean(
    accountName &&
    stored &&
    stored.publishAttemptId === attemptId &&
    stored.cid === post?.cid &&
    (unconfirmed ? !stored.cid && stored.state === 'stopped' && stored.publishingState === 'unconfirmed' : stored.publishingState !== 'unconfirmed'),
  );
  const retryUnavailableReason = unconfirmed
    ? 'post_delivery_unknown'
    : post?.state === 'failed' && account
      ? getRetryUnavailableReason(post, stored, account.author?.publicKey)
      : 'post_retry_unavailable';
  const canRetryFailedPost = !retryUnavailableReason;

  const onDeleteFailedPost = async () => {
    if (isDeletingFailedPost || !canDeleteFailedPost || !post || !accountId || !accountName || isRetrying(useFailedPostRetryStore.getState(), accountId, attemptId))
      return;
    const { accountsComments, accountNamesToAccountIds } = useAccountsStore.getState();
    const index = post.index;
    // Delete is an explicit action. A stale button must not delete the row that replaced it.
    if (
      index === undefined ||
      !stored ||
      accountNamesToAccountIds[accountName] !== accountId ||
      accountsComments[accountId]?.[index] !== stored ||
      stored.publishAttemptId !== attemptId ||
      stored.cid !== post.cid ||
      // Use the SDK's history identity for legacy rows. The view can fill in a missing author from the current profile.
      (!attemptId && (legacyRow !== stored || !isSameAccountComment(stored, getStoredAuthorKey(stored.author) ? post : { ...post, author: stored.author })))
    )
      return;
    // The first publish can also be stopped/unconfirmed while the SDK prepares its signed replay.
    // Its account-wide busy flag is not reactive, so check it at the point of removal.
    if (unconfirmed && isAccountPublishing(accountId)) {
      alert(t('publishing'));
      return;
    }
    setIsDeletingFailedPost(true);
    try {
      await deleteComment(post.cid ?? index, accountName);
      if (deleteRedirectPath && usePendingPostNavigationStore.getState().visiblePendingPostIndex === post.index) navigate(deleteRedirectPath, { replace: true });
    } catch (error) {
      console.error('Failed to delete failed post:', error);
      alert(`Failed to delete post: ${error instanceof Error ? error.message : 'Unknown error'}`);
    } finally {
      setIsDeletingFailedPost(false);
    }
  };

  const onRetryFailedPost = async () => {
    if (isDeletingFailedPost || !canRetryFailedPost || !post || !stored || !accountId || !accountName || !attemptId || typeof post.index !== 'number') return;
    const options = getFailedPostRetryPublishOptions({ ...post, author: stored.author });
    if (!options) return;
    // Hooks merge the current profile at publish time, even after an async tripcode signature.
    // Preserve missing fields too. An explicit address also clears an inherited account name.
    options.author = {
      address: undefined,
      displayName: undefined,
      avatar: undefined,
      wallets: undefined,
      flair: undefined,
      flairs: undefined,
      previousCommentCid: undefined,
      ...options.author,
    };
    const { startRetry, finishRetry, enqueue, claimed, confirmed } = useFailedPostRetryStore.getState();
    const pending =
      !post.parentCid && deleteRedirectPath && usePendingPostNavigationStore.getState().visiblePendingPostIndex === post.index
        ? { index: post.index, boardPath: deleteRedirectPath }
        : undefined;
    if (!startRetry(accountId, attemptId, pending)) return;

    try {
      let signedOptions: PublishCommentOptions | undefined;
      let getBoardError: (() => string | undefined) | undefined;
      const proof = parseTripcodeProof(stored.author?.displayName);
      if (proof) {
        // Keep the password only for this publication. Never drop or replace a trip on retry.
        const secret = parseTripcodeInput(useTripcodeStore.getState().inputs[accountId]).secret;
        if (!secret) throw new Error(t('tripcode_retry_mismatch'));
        const name = options.author?.displayName;
        await signTripcode({
          secret,
          readOptions: () => options,
          writeOptions: ({ displayName, timestamp }, checkBoard) => {
            if (!hasSameTripcodeKeys(proof, parseTripcodeProof(displayName))) return;
            getBoardError = checkBoard;
            keepTripcode({ displayName, secret, name });
            signedOptions = {
              ...options,
              author: { ...options.author, displayName },
              timestamp,
              onBeforeRepublish,
              validatePreparedComment: getTripcodeValidator(displayName),
            };
          },
          isActive: () => true,
        });
        if (!signedOptions) throw new Error(t('tripcode_retry_mismatch'));
      }

      let replacementId: string | undefined;
      let canceled = false;
      let saveFailed = false;
      enqueue({
        getBoardError,
        failed: { ...post, index: post.index, accountId, publishAttemptId: attemptId },
        options: {
          ...(signedOptions ?? options),
          accountName,
          onPendingComment: (_index: number, replacement: AccountComment) => {
            replacementId = replacement.publishAttemptId;
            if (replacementId) claimed(accountId, attemptId, replacementId);
          },
          onChallenge: (challenge: Challenge, comment: Comment, abandon: () => Promise<void>) => {
            const id = replacementId;
            useChallengesStore.getState().addChallenge([challenge, comment], async () => {
              if (canceled) return;
              canceled = true;
              forgetTripcode();
              // Hooks 0.11 resolves abandon even on write failure. Only this challenge's
              // abandon can repeat the local save, and the result comes through onError.
              const save = async () => {
                saveFailed = false;
                await abandon();
                return !saveFailed;
              };
              if (!(await save()) && id) offerCancellationSave(accountId, id, save);
            });
          },
          onChallengeVerification: (verification: ChallengeVerification, comment: Comment) => {
            if (verification.challengeSuccess === true) forgetTripcode();
            if (verification.commentUpdate?.cid) confirmed(accountId, attemptId, verification.commentUpdate.cid);
            alertChallengeVerificationFailed(verification, comment);
          },
          onError: onFinalPublishError((error: Error, publication, info) => {
            if (canceled && publication === undefined && info?.final) {
              saveFailed = true;
              return;
            }
            forgetTripcode();
            // The exchange may end without a verdict. A timeout after dispatch is not proof of failure.
            const row = replacementId && useAccountsStore.getState().accountsComments[accountId]?.find((item) => item.publishAttemptId === replacementId);
            if (row && row.publishingState === 'unconfirmed') {
              alert(t('post_delivery_unknown'));
              return;
            }
            console.error('Failed to retry failed post:', error);
            alert(`Failed to retry post: ${error.message}`);
          }),
        },
      });
    } catch (error) {
      finishRetry(accountId, attemptId);
      forgetTripcode();
      alert(error instanceof Error ? error.message : String(error));
    }
  };

  return {
    canDeleteFailedPost,
    canRetryFailedPost,
    retryUnavailableReason,
    isDeletingFailedPost,
    isRetryingFailedPost,
    onDeleteFailedPost,
    onRetryFailedPost,
  };
};

export default useDeleteFailedPost;
