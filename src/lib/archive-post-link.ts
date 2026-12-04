import { fetchIndexedPost, type IndexedPost } from './search-indexer';
import { SEARCH_PROVIDERS } from './search-providers';

const cidPattern = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58})$/;
const isPublicIndexedPost = (post: IndexedPost | null, cid: string): post is IndexedPost => post?.cid === cid && post.deleted === 0 && post.removed === 0;

/** The archive's CID permalink opens the original thread and targets the requested reply. */
export const get5archiveThreadUrl = async (routeCid: string, hash: string): Promise<string | null> => {
  const provider = SEARCH_PROVIDERS.find(({ id }) => id === '5archive');
  if (!provider || !cidPattern.test(routeCid)) return null;

  const post = await fetchIndexedPost(provider, routeCid);
  if (!isPublicIndexedPost(post, routeCid)) return null;

  const rootCid = post.post_cid;
  if (!cidPattern.test(rootCid) || (post.depth === 0 && rootCid !== routeCid)) return null;
  const root = rootCid === routeCid ? post : await fetchIndexedPost(provider, rootCid);
  if (!isPublicIndexedPost(root, rootCid) || root.depth !== 0 || root.post_cid !== rootCid) return null;

  const anchor = hash.slice(1).replace(/^p/, '');
  const canTargetReply = anchor !== routeCid && anchor !== rootCid && cidPattern.test(anchor);
  const reply = canTargetReply ? await fetchIndexedPost(provider, anchor).catch(() => null) : null;
  const targetCid = isPublicIndexedPost(reply, anchor) && reply.depth > 0 && reply.post_cid === rootCid ? anchor : routeCid;
  return new URL(`/c/${targetCid}`, provider.siteUrl).href;
};
