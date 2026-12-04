import { fetchIndexedPost, type IndexedPost } from './search-indexer';
import { SEARCH_PROVIDERS } from './search-providers';

const cidPattern = /^(?:Qm[1-9A-HJ-NP-Za-km-z]{44}|b[a-z2-7]{58})$/;
const isPublicIndexedPost = (post: IndexedPost | null, cid: string): post is IndexedPost => post?.cid === cid && post.deleted === 0 && post.removed === 0;

/** The archive's CID permalink opens the original thread and targets the requested reply. */
export const get5archiveThreadUrl = async (routeCid: string, hash: string): Promise<string | null> => {
  const provider = SEARCH_PROVIDERS.find(({ id }) => id === '5archive');
  if (!provider || !cidPattern.test(routeCid)) return null;

  const anchor = hash.slice(1).replace(/^p/, '');
  const cid = cidPattern.test(anchor) ? anchor : routeCid;
  const post = await fetchIndexedPost(provider, cid);
  if (!isPublicIndexedPost(post, cid)) return null;
  if (cid !== routeCid && post.post_cid !== routeCid) return null;

  if (post.depth > 0) {
    const rootCid = post.post_cid;
    if (rootCid === cid || !cidPattern.test(rootCid)) return null;
    const root = await fetchIndexedPost(provider, rootCid);
    if (!isPublicIndexedPost(root, rootCid) || root.depth !== 0 || root.post_cid !== rootCid) return null;
  } else if (post.post_cid !== cid) {
    return null;
  }

  return new URL(`/c/${cid}`, provider.siteUrl).href;
};
