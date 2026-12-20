import { useEffect, useRef, useState } from 'react';
import { isAccountComment, type Comment } from '@bitsocial/bitsocial-react-hooks';
import useThreadLiveUpdatesStore from '../stores/use-thread-live-updates-store';
// The `use` name makes the React Compiler treat the store as a hook instead of memoizing the call away.
import { signerKeyStore as useSignerKeyStore } from '../lib/bitsocial-internals/stores';
import { useActiveAccountField } from './use-active-account-field';
import { findNewThreadReplies } from '../lib/utils/thread-updater-utils';

interface SeenReplies {
  postCid: string;
  accountId: string | undefined;
  cids: Set<string>;
  lastCid: string | undefined;
  pages: 'complete' | 'paginating' | 'reloading';
  waitUntil?: number;
}

interface UseThreadNewRepliesOptions {
  enabled: boolean;
  hasMore: boolean;
  post: Comment | undefined;
  replies: Comment[];
}

/**
 * Reports replies that appear in the open thread after an update and returns the reply the
 * unread marker goes under. Replies shown before the first update, loaded by pagination, or
 * written by the viewer count as read.
 */
const useThreadNewReplies = ({ enabled, hasMore, post, replies }: UseThreadNewRepliesOptions) => {
  const unreadMarkerCid = useThreadLiveUpdatesStore((state) => (enabled ? state.unreadMarkerCid : undefined));
  const seenRepliesRef = useRef<SeenReplies>(undefined);
  const accountId = useActiveAccountField((account) => (enabled ? account?.id : undefined));
  const needsSignerKey = useActiveAccountField((account) => enabled && typeof account?.signer?.privateKey === 'string' && typeof account.signer.publicKey !== 'string');
  const waitingForKey = useSignerKeyStore((state) => needsSignerKey && !state.derivePublicKey);
  const [expiredWaits, setExpiredWaits] = useState(0);

  useEffect(() => {
    const postCid = post?.cid;
    if (!enabled || !post || !postCid) return;
    const replyCids = replies.map((reply) => reply?.cid).filter((cid): cid is string => typeof cid === 'string');
    const lastCid = replyCids.at(-1);
    const seen = seenRepliesRef.current;

    if (!seen || seen.postCid !== postCid) {
      // Wait for the first loaded replies so the initial load is not reported as new.
      if (replyCids.length === 0 && post.replyCount !== 0) return;
      seenRepliesRef.current = { postCid, accountId, cids: new Set(replyCids), lastCid, pages: hasMore ? 'paginating' : 'complete' };
      return;
    }

    const { isUpdating, recordNewReplies, updatesStarted } = useThreadLiveUpdatesStore.getState();
    // A refresh of a complete thread can briefly expose only part of the list. Keep
    // its read boundary until the pages return, even if the update settles first.
    // Switching accounts selects a different feed with its own pagination.
    if (hasMore && seen.accountId === accountId && (seen.pages === 'reloading' || (seen.pages === 'complete' && isUpdating))) {
      seen.pages = 'reloading';
      return;
    }
    const update = !hasMore && seen.pages !== 'paginating' && updatesStarted > 0 ? findNewThreadReplies({ post, replies, seenReplyCids: seen.cids }) : undefined;

    // Only a backup without a stored public key needs the hooks' lazy signer lookup.
    // History matches are immediate. Give a failed download at most ten seconds to unblock the updater.
    if (update?.count && waitingForKey && [post, ...replies].some((comment) => comment?.signature?.publicKey && !isAccountComment(comment))) {
      seen.waitUntil ??= Date.now() + 10_000;
      const remaining = seen.waitUntil - Date.now();
      if (remaining > 0) {
        const timeout = setTimeout(() => setExpiredWaits((count) => count + 1), remaining);
        return () => clearTimeout(timeout);
      }
    }

    const lastReadReplyCid = seen.lastCid;
    for (const cid of replyCids) seen.cids.add(cid);
    seen.lastCid = lastCid ?? seen.lastCid;
    seen.accountId = accountId;
    seen.pages = hasMore ? 'paginating' : 'complete';

    if (update?.count) recordNewReplies({ ...update, lastReadReplyCid });
  }, [accountId, enabled, expiredWaits, hasMore, post, replies, waitingForKey]);

  return unreadMarkerCid;
};

export default useThreadNewReplies;
