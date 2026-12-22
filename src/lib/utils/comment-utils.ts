import type { Comment, Crosspost } from '@bitsocial/bitsocial-react-hooks';

export const hasLocalPublishNotice = (post?: Comment): post is Comment & { index: number } =>
  typeof post?.index === 'number' && (post.state === 'failed' || (!post.cid && (post.state === 'unconfirmed' || post.publishingState === 'cancellation-pending')));

export const getCommentCommunityAddress = (comment?: unknown) => {
  if (!comment || typeof comment !== 'object') {
    return undefined;
  }

  const record = comment as { communityAddress?: unknown };
  if (typeof record.communityAddress === 'string' && record.communityAddress) {
    return record.communityAddress;
  }

  return undefined;
};

export const hasAuthoritativeCommentPayload = (comment?: unknown): boolean => {
  if (!comment || typeof comment !== 'object') {
    return false;
  }

  const record = comment as {
    timestamp?: unknown;
    content?: unknown;
    title?: unknown;
    link?: unknown;
    gallery?: unknown;
    thumbnailUrl?: unknown;
    deleted?: unknown;
    removed?: unknown;
  };

  return Boolean(
    record.timestamp !== undefined || record.content || record.title || record.link || record.gallery || record.thumbnailUrl || record.deleted || record.removed,
  );
};

const hasOwnTextOrFiles = (comment: Comment | undefined): boolean =>
  Boolean(comment?.title || comment?.content || comment?.link || (Array.isArray(comment?.gallery) && comment.gallery.length > 0));

// BSIP-12 caps a crosspost chain at 10 levels.
const MAX_CROSSPOST_DEPTH = 10;

const NO_CROSSPOSTS: Crosspost[] = [];

/** The comments a comment reposts: the one in its crosspost field, the one that one reposts in turn, and so on. */
export const getRepostedComments = (comment: Comment | undefined): Comment[] => {
  const reposted: Comment[] = [];
  let current = comment?.crosspost?.comment;
  for (let depth = 0; depth < MAX_CROSSPOST_DEPTH && current; depth += 1) {
    reposted.push(current);
    current = current.crosspost?.comment;
  }
  return reposted;
};

/**
 * The crosspost fields a surface without room for an embed (the catalog) follows from a crosspost that adds no text
 * or files of its own, down to the first comment with any. The last one's record is what the surface shows; each
 * one's cid is what that comment's board update is loaded by. Empty when the comment has its own text or files, or
 * reposts nothing.
 */
export const getBareCrosspostChain = (comment: Comment | undefined): Crosspost[] => {
  let chain = NO_CROSSPOSTS;
  let current = comment;
  for (let depth = 0; depth < MAX_CROSSPOST_DEPTH && !hasOwnTextOrFiles(current) && current?.crosspost?.comment; depth += 1) {
    chain = [...chain, current.crosspost];
    current = current.crosspost.comment;
  }
  return chain;
};

// The viewer's own replies join reply lists before they are published, with no cid yet; their
// account comment index identifies them until then.
export const getReplyListKey = (reply: Comment): string => reply.cid ?? `account-comment-${reply.index}`;

// Protocol comments already carry canonical communityAddress fields, including replies.
// Keep this compatibility entry point without walking every nested reply on each render.
export const withResolvedCommentCommunityAddress = <T>(comment: T): T => comment;

export type CommentWithRefresh = Comment & {
  approved?: boolean;
  communityAddress?: string;
  refresh?: () => Promise<void>;
  state?: string;
  pendingApproval?: boolean;
  error?: Error;
  errors?: Error[];
  index?: number;
  removed?: boolean;
};

export const mergeCommentFallback = (comment: CommentWithRefresh | undefined, fallback: CommentWithRefresh | undefined): CommentWithRefresh | undefined => {
  if (!fallback) return comment;
  if (!comment) return fallback;
  if (comment.cid && fallback.cid && comment.cid !== fallback.cid) return comment;

  const hasRenderableData =
    comment.timestamp !== undefined ||
    comment.number !== undefined ||
    !!comment.content ||
    !!comment.title ||
    !!comment.link ||
    !!comment.gallery ||
    !!comment.thumbnailUrl ||
    !!comment.error ||
    !!comment.deleted ||
    !!comment.removed;

  if (hasRenderableData) return comment;

  return {
    ...fallback,
    error: comment.error,
    errors: comment.errors,
    refresh: comment.refresh,
    state: comment.state,
  };
};
