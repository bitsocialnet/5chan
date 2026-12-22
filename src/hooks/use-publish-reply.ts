import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChallengeVerification, Comment, type PublishErrorInfo, useAccount, usePublishComment } from '@bitsocial/bitsocial-react-hooks';
import { useShallow } from 'zustand/react/shallow';
import { useDirectories } from './use-directories';
import usePublishReplyStore from '../stores/use-publish-reply-store';
import usePostNumberStore, { getScopedNumberToCidMap } from '../stores/use-post-number-store';
import { filterSameThreadQuotedCids, getQuotedCidsFromContent, mergeQuotedCids } from '../lib/utils/reply-quote-utils';
import { extractUnresolvedExternalQuoteReferences, getExternalQuoteStatusMessage } from '../lib/utils/external-quote-utils';
import { resolveExternalQuoteTarget } from '../lib/utils/external-quote-resolver';
import useChallengesStore from '../stores/use-challenges-store';
import usePublishAuthorDomainGuard, { getPublishAuthorDomainErrorMessage } from './use-publish-author-domain-guard';
import usePendingPublishRequest from './use-pending-publish-request';
import useSignTripcode from './use-sign-tripcode';
import useTripcodeRepublish, { getTripcodeValidator } from './use-tripcode-republish';
import { accountsStore, communitiesStore } from '../lib/bitsocial-internals/stores';
import { applyCommunityWordfilters } from '../lib/bitsocial-internals/utils';
import { getPublicationCommunity } from './use-stable-community';
import { getCommunityIdentifier } from './use-community-identifiers';
import { onFinalPublishError } from '../lib/utils/publish-error-utils';
import { hasTripcodeProof, type TripcodeSecret } from '../lib/utils/tripcode-utils';
import type { PostingAnalyticsAttempt } from '../lib/posting-analytics';

type UsePublishReplyOptions = {
  cid: string;
  communityAddress?: string;
  postCid?: string;
  /** The publish store entry this form fills; two forms that can reply to the same post at once need their own. */
  storeKey?: string;
};

// Hooks 0.11 applies board filters to configured CIDs too. Check the loaded rules at handoff,
// even for replies without a tripcode. A filter that cannot finish must not redirect a reply.
const keepsReplyDestination = ({ communityAddress, parentCid, postCid }: { communityAddress?: string; parentCid?: string; postCid?: string }) => {
  const community = getPublicationCommunity(communityAddress);
  if (!community) return false;
  if (!Array.isArray(community.challenges)) return true;
  try {
    const filtered = applyCommunityWordfilters('comment', { parentCid, postCid }, community.challenges);
    return filtered.parentCid === parentCid && filtered.postCid === postCid;
  } catch {
    return false;
  }
};

// Join the board view's load. Starting updates may resolve before the first record arrives.
let boardWaitId = 0;
const waitForReplyBoard = async (address: string, identifier: ReturnType<typeof getCommunityIdentifier>, account: ReturnType<typeof useAccount>, signal: AbortSignal) => {
  const subscriber = `reply-${++boardWaitId}`;
  const { startCommunityAutoUpdate, stopCommunityAutoUpdate } = communitiesStore.getState();
  await new Promise<void>((resolve) => {
    const finish = () => {
      clearTimeout(timeout);
      unsubscribe();
      signal.removeEventListener('abort', finish);
      resolve();
    };
    const timeout = setTimeout(finish, 30_000);
    const unsubscribe = communitiesStore.subscribe(() => {
      if (getPublicationCommunity(address)) finish();
    });
    signal.addEventListener('abort', finish);
    void startCommunityAutoUpdate(identifier, subscriber, account).catch(finish);
  });
  void stopCommunityAutoUpdate(identifier, subscriber);
};

const usePublishReply = ({ cid, communityAddress, postCid, storeKey: storeKeyOption }: UsePublishReplyOptions) => {
  const { t } = useTranslation();
  const parentCid = cid;
  const storeKey = storeKeyOption ?? parentCid;
  const account = useAccount();
  const directories = useDirectories();

  const { author, content, link, gallery, flairs, spoiler, publishCommentOptions } = usePublishReplyStore(
    useShallow((state) => ({
      author: state.author[storeKey],
      content: state.content[storeKey] || undefined,
      link: state.link[storeKey] || undefined,
      gallery: state.gallery[storeKey],
      flairs: state.flairs[storeKey],
      spoiler: state.spoiler[storeKey] || false,
      publishCommentOptions: state.publishCommentOptions[storeKey],
    })),
  );

  const setPublishReplyStore = usePublishReplyStore((state) => state.setPublishReplyStore);
  const resetPublishReplyStore = usePublishReplyStore((state) => state.resetPublishReplyStore);
  const addChallenge = useChallengesStore((state) => state.addChallenge);
  const { blockedReason } = usePublishAuthorDomainGuard();
  const abandonPublishRef = useRef<(() => Promise<void>) | undefined>(undefined);
  const startedPublishRequestIdRef = useRef(0);
  const [resolvedExternalQuotedCids, setResolvedExternalQuotedCids] = useState<string[] | undefined>();
  const [pendingPublishRequestId, setPendingPublishRequestId] = useState(0);
  const [analyticsAttempt, setAnalyticsAttempt] = useState<PostingAnalyticsAttempt>();
  const [pendingSyncedPublishRequestId, setPendingSyncedPublishRequestId] = useState(0);
  const startedSyncedPublishRequestIdRef = useRef(0);
  const [isResolvingExternalQuotes, setIsResolvingExternalQuotes] = useState(false);
  const [publishReplyError, setPublishReplyError] = useState<string | null>(null);
  const [publishReplyStateMessage, setPublishReplyStateMessage] = useState<string | null>(null);
  const { finishPendingPublishRequest, startPendingPublishRequest } = usePendingPublishRequest();
  const signTripcode = useSignTripcode();
  const { keepTripcode, forgetTripcode, onBeforeRepublish } = useTripcodeRepublish();
  // A form can change or close during quote lookup or signing. Once dispatched, the
  // publication and its challenge callbacks must outlive the form.
  const preparingRef = useRef<
    | {
        id: number;
        accountId: string | undefined;
        options: typeof publishCommentOptions;
        tripcodeSecret?: TripcodeSecret;
        boardWait?: AbortController;
        getBoardError?: () => string | undefined;
      }
    | undefined
  >(undefined);
  const isMountedRef = useRef(false);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      preparingRef.current?.boardWait?.abort();
      if (preparingRef.current) finishPendingPublishRequest(preparingRef.current.id);
      preparingRef.current = undefined;
    };
  }, [finishPendingPublishRequest]);

  const readOptions = useCallback(() => usePublishReplyStore.getState().publishCommentOptions[storeKey], [storeKey]);

  const abandonCurrentPublish = useCallback(async () => {
    analyticsAttempt?.finish('post_cancelled');
    forgetTripcode();
    await abandonPublishRef.current?.();
  }, [analyticsAttempt, forgetTripcode]);

  const createBaseOptions = useCallback(() => {
    const baseOptions: Comment = {
      communityAddress,
      parentCid,
      postCid: postCid ?? parentCid,
      content,
      link,
      gallery,
      flairs,
      spoiler,
      ...(publishCommentOptions?.challengeRequest ? { challengeRequest: publishCommentOptions.challengeRequest } : {}),
    };

    const displayName = author?.displayName;
    if (displayName) {
      baseOptions.author = { displayName };
    }

    return baseOptions;
  }, [author, content, flairs, gallery, link, parentCid, postCid, spoiler, communityAddress, publishCommentOptions?.challengeRequest]);

  const setPublishReplyOptions = useCallback(
    (options: Partial<Comment>) => {
      const baseOptions = createBaseOptions();
      const sanitizedOptions = Object.entries(options).reduce((acc, [key, value]) => {
        acc[key] = value === '' ? undefined : value;
        return acc;
      }, {} as Partial<Comment>);

      const { communityAddress: nextCommunityAddress, ...restOptions } = sanitizedOptions;
      const resolvedCommunityAddress = nextCommunityAddress ?? baseOptions.communityAddress;
      const newOptions = {
        ...baseOptions,
        ...restOptions,
        ...(resolvedCommunityAddress ? { communityAddress: resolvedCommunityAddress } : {}),
      };
      setPublishReplyStore(newOptions, storeKey);
    },
    [createBaseOptions, setPublishReplyStore, storeKey],
  );

  const resetPublishReplyOptions = useCallback(() => resetPublishReplyStore(storeKey), [resetPublishReplyStore, storeKey]);

  const scopedNumberToCid = usePostNumberStore(useShallow((state) => getScopedNumberToCidMap(state.numberToCid, communityAddress)));
  const cidToPostCid = usePostNumberStore((state) => state.cidToPostCid);
  const threadPostCid = postCid ?? parentCid;
  const quotedCids = useMemo(() => getQuotedCidsFromContent(content, scopedNumberToCid), [content, scopedNumberToCid]);
  const unresolvedExternalQuoteReferences = useMemo(
    () =>
      extractUnresolvedExternalQuoteReferences({
        content,
        scopedNumberToCid,
        communityAddress,
      }),
    [content, scopedNumberToCid, communityAddress],
  );
  const publishResolvableQuoteReferences = useMemo(
    () => unresolvedExternalQuoteReferences.filter((reference) => reference.kind === 'same-board'),
    [unresolvedExternalQuoteReferences],
  );

  const mergedQuotedCids = useMemo(() => {
    const merged = new Set<string>();

    for (const cid of quotedCids ?? []) {
      merged.add(cid);
    }

    for (const cid of resolvedExternalQuotedCids ?? []) {
      merged.add(cid);
    }

    return merged.size > 0 ? [...merged] : undefined;
  }, [quotedCids, resolvedExternalQuotedCids]);

  const mergedPublishOptions = useMemo(() => {
    // Filter the FINAL payload so a reply only ever publishes same-thread quotedCids, even for any
    // that arrived via stored publishCommentOptions. The protocol rejects cross-thread quotes
    // (ERR_QUOTED_CID_NOT_UNDER_POST); cross-thread quotelinks still render/navigate via their text.
    const options = mergeQuotedCids(publishCommentOptions, mergedQuotedCids);
    if (!options?.quotedCids) {
      return options;
    }

    const sameThreadQuotedCids = filterSameThreadQuotedCids(options.quotedCids, cidToPostCid, threadPostCid);
    const { quotedCids: _crossThreadQuotedCids, ...optionsWithoutQuotedCids } = options;
    return sameThreadQuotedCids ? { ...optionsWithoutQuotedCids, quotedCids: sameThreadQuotedCids } : optionsWithoutQuotedCids;
  }, [publishCommentOptions, mergedQuotedCids, cidToPostCid, threadPostCid]);
  const publishOptionsWithAbandon = useMemo(
    () => ({
      ...mergedPublishOptions,
      // Only a reply with a proof is rebuilt before its republish; any other keeps the hooks' own republish.
      ...(hasTripcodeProof(mergedPublishOptions?.author?.displayName)
        ? { onBeforeRepublish, validatePreparedComment: getTripcodeValidator(mergedPublishOptions?.author?.displayName) }
        : {}),
      onError: onFinalPublishError((error: Error, publication?: Comment, info?: PublishErrorInfo) => {
        analyticsAttempt?.finish('post_publish_failed');
        forgetTripcode();
        mergedPublishOptions?.onError?.(error, publication, info);
      }),
      onChallengeVerification: async (challengeVerification: ChallengeVerification, comment: Comment) => {
        analyticsAttempt?.verify(challengeVerification);
        if (challengeVerification.challengeSuccess === true) forgetTripcode();
        mergedPublishOptions?.onChallengeVerification?.(challengeVerification, comment);
      },
      onChallenge: async (...args: any[]) => {
        analyticsAttempt?.challenge();
        addChallenge(args, abandonCurrentPublish);
      },
    }),
    [abandonCurrentPublish, addChallenge, analyticsAttempt, forgetTripcode, mergedPublishOptions, onBeforeRepublish],
  );

  const { index, publishComment, abandonPublish } = usePublishComment(publishOptionsWithAbandon);
  abandonPublishRef.current = abandonPublish;

  // Resolved quotes, errors, and status messages describe the inputs they came from; clear them as soon as any of them changes.
  const publishReplyInputs = [blockedReason, content, communityAddress, flairs];
  const [publishReplyInputsSnapshot, setPublishReplyInputsSnapshot] = useState(publishReplyInputs);
  if (publishReplyInputs.some((value, index) => !Object.is(value, publishReplyInputsSnapshot[index]))) {
    setPublishReplyInputsSnapshot(publishReplyInputs);
    setResolvedExternalQuotedCids(undefined);
    setPublishReplyError(null);
    setPublishReplyStateMessage(null);
    setIsResolvingExternalQuotes(false);
  }

  useEffect(() => {
    if (pendingPublishRequestId === 0 || pendingPublishRequestId === startedPublishRequestIdRef.current) {
      return;
    }

    const requestId = pendingPublishRequestId;
    startedPublishRequestIdRef.current = requestId;
    void Promise.resolve()
      .then(() => {
        const request = preparingRef.current;
        if (request?.id !== requestId) return;
        preparingRef.current = undefined;
        // The hooks pick the active account synchronously at dispatch, even before React rerenders.
        const switched = request.accountId !== accountsStore.getState().activeAccountId;
        if (switched || request.options !== readOptions() || blockedReason) {
          analyticsAttempt?.finish('post_cancelled');
          forgetTripcode();
          if (switched) setPublishReplyError(t('account_switched_before_publish'));
          else if (blockedReason) setPublishReplyError(getPublishAuthorDomainErrorMessage(blockedReason));
          return;
        }
        const boardError = request.getBoardError?.();
        if (boardError || (request.options && !keepsReplyDestination(request.options))) {
          analyticsAttempt?.finish('post_validation_failed');
          forgetTripcode();
          setPublishReplyError(boardError ?? t('post_publish_failed'));
          return;
        }
        return publishComment();
      })
      .catch(() => {
        analyticsAttempt?.finish('post_publish_failed');
        forgetTripcode();
      })
      .finally(() => finishPendingPublishRequest(requestId));
  }, [analyticsAttempt, blockedReason, finishPendingPublishRequest, forgetTripcode, pendingPublishRequestId, publishComment, readOptions, t]);

  const preparePublishReply = useCallback(
    async (requestId: number) => {
      setPublishReplyError(null);
      const request = preparingRef.current;
      if (request?.id !== requestId) return;
      const { tripcodeSecret } = request;
      delete request.tripcodeSecret;
      const isCurrent = () => preparingRef.current === request && readOptions() === request.options;
      const dropChangedDraft = () => {
        if (isCurrent()) return false;
        if (preparingRef.current === request) {
          preparingRef.current = undefined;
          analyticsAttempt?.finish('post_cancelled');
          setPublishReplyStateMessage(null);
          finishPendingPublishRequest(requestId);
        }
        return true;
      };

      if (dropChangedDraft()) return;
      if (blockedReason) {
        analyticsAttempt?.finish('post_validation_failed');
        setPublishReplyStateMessage(null);
        setPublishReplyError(getPublishAuthorDomainErrorMessage(blockedReason));
        finishPendingPublishRequest(requestId);
        return;
      }

      const publishWhenSigned = async () => {
        const address = request.options?.communityAddress;
        if (address && !getPublicationCommunity(address)) {
          request.boardWait = new AbortController();
          await waitForReplyBoard(address, getCommunityIdentifier(address, directories), account, request.boardWait.signal);
          delete request.boardWait;
          if (dropChangedDraft()) return;
          if (!getPublicationCommunity(address)) {
            analyticsAttempt?.finish('post_validation_failed');
            setPublishReplyError(t('post_publish_failed'));
            finishPendingPublishRequest(requestId);
            return;
          }
        }

        // Sign only once the board rules and draft are ready. Check both again at dispatch.
        if (tripcodeSecret) {
          try {
            const signed = await signTripcode({
              secret: tripcodeSecret,
              readOptions,
              writeOptions: (options, getBoardError) => {
                request.getBoardError = getBoardError;
                keepTripcode({ displayName: options.displayName, secret: tripcodeSecret, name: options.author?.displayName });
                usePublishReplyStore.getState().setPublishReplyStore({ ...options, parentCid }, storeKey);
                request.options = readOptions();
              },
              isActive: isCurrent,
            });
            if (!signed) {
              analyticsAttempt?.finish('post_cancelled');
              finishPendingPublishRequest(requestId);
              return;
            }
          } catch (error) {
            if (dropChangedDraft()) return;
            analyticsAttempt?.finish('post_validation_failed');
            setPublishReplyStateMessage(null);
            setPublishReplyError(error instanceof Error ? error.message : String(error));
            finishPendingPublishRequest(requestId);
            return;
          }
        }
        setPendingPublishRequestId(requestId);
      };

      if (publishResolvableQuoteReferences.length === 0) {
        setResolvedExternalQuotedCids(undefined);
        setPublishReplyStateMessage(null);
        await publishWhenSigned();
        return;
      }

      if (!account?.id) {
        analyticsAttempt?.finish('post_validation_failed');
        setPublishReplyError(t('external_quote_resolution_unavailable'));
        finishPendingPublishRequest(requestId);
        return;
      }

      setIsResolvingExternalQuotes(true);

      try {
        const resolvedCids = new Set<string>();

        for (const reference of publishResolvableQuoteReferences) {
          const resolvedTarget = await resolveExternalQuoteTarget({
            account,
            directories,
            onStatus: (status) => {
              if (isCurrent()) setPublishReplyStateMessage(getExternalQuoteStatusMessage(t, status));
            },
            postNumbers: usePostNumberStore,
            reference,
          });

          if (dropChangedDraft()) return;
          if (!resolvedTarget?.cid) {
            analyticsAttempt?.finish('post_validation_failed');
            setPublishReplyError(
              t('external_quote_publish_missing', {
                interpolation: { escapeValue: false },
                quote: reference.raw,
              }),
            );
            finishPendingPublishRequest(requestId);
            return;
          }

          resolvedCids.add(resolvedTarget.cid);
        }

        setResolvedExternalQuotedCids(resolvedCids.size > 0 ? [...resolvedCids] : undefined);
        setPublishReplyStateMessage(null);
        await publishWhenSigned();
      } catch {
        if (dropChangedDraft()) return;
        analyticsAttempt?.finish('post_validation_failed');
        setPublishReplyError(t('external_quote_resolution_unavailable'));
        finishPendingPublishRequest(requestId);
      } finally {
        setIsResolvingExternalQuotes(false);
      }
    },
    [
      account,
      analyticsAttempt,
      blockedReason,
      directories,
      finishPendingPublishRequest,
      keepTripcode,
      parentCid,
      publishResolvableQuoteReferences,
      readOptions,
      signTripcode,
      storeKey,
      t,
    ],
  );

  const publishReply = useCallback(
    (options?: Partial<Comment>, attempt?: PostingAnalyticsAttempt, tripcodeSecret?: TripcodeSecret) => {
      if (!isMountedRef.current) return Promise.resolve();
      const pendingRequest = startPendingPublishRequest();
      if (!pendingRequest.started) {
        return pendingRequest.request.promise;
      }
      if (options) setPublishReplyOptions(options);
      // The submit handler captured this account before any form validation or upload awaited.
      preparingRef.current = { id: pendingRequest.request.id, accountId: account?.id, options: readOptions(), tripcodeSecret };

      if (options || attempt || analyticsAttempt) {
        setAnalyticsAttempt(attempt);
        setPendingSyncedPublishRequestId(pendingRequest.request.id);
        return pendingRequest.request.promise;
      }

      void preparePublishReply(pendingRequest.request.id).catch(() => finishPendingPublishRequest(pendingRequest.request.id));
      return pendingRequest.request.promise;
    },
    [account?.id, analyticsAttempt, finishPendingPublishRequest, preparePublishReply, readOptions, setPublishReplyOptions, startPendingPublishRequest],
  );

  useEffect(() => {
    if (pendingSyncedPublishRequestId === 0 || pendingSyncedPublishRequestId === startedSyncedPublishRequestIdRef.current) {
      return;
    }

    const requestId = pendingSyncedPublishRequestId;
    startedSyncedPublishRequestIdRef.current = requestId;
    void preparePublishReply(requestId).catch(() => finishPendingPublishRequest(requestId));
  }, [finishPendingPublishRequest, pendingSyncedPublishRequestId, preparePublishReply]);

  return {
    isResolvingExternalQuotes,
    publishReply,
    publishReplyError,
    publishReplyStateMessage,
    setPublishReplyOptions,
    resetPublishReplyOptions,
    replyIndex: index,
  };
};

export default usePublishReply;
