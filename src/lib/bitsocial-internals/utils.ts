// Approved boundary for @bitsocial/bitsocial-react-hooks lib internals.
// See ./stores for the rationale: this is the single reviewable seam for the
// package's compiled `dist/lib/...` helpers. Do not import those paths directly
// elsewhere in production code.

export { getStoredAuthorKey } from '@bitsocial/bitsocial-react-hooks/dist/lib/author-identity.js';
export { default as localForageLru } from '@bitsocial/bitsocial-react-hooks/dist/lib/localforage-lru/index.js';
export { communityPostsCacheExpired, flattenCommentsPages } from '@bitsocial/bitsocial-react-hooks/dist/lib/utils/index.js';
export { applyCommunityWordfilters } from '@bitsocial/bitsocial-react-hooks/dist/lib/wordfilters.js';
export { isSameAccountComment } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/utils.js';
export { isPublishing as isAccountPublishing } from '@bitsocial/bitsocial-react-hooks/dist/stores/accounts/publish-with-recovery.js';
