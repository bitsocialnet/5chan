import { communitiesStore as useCommunitiesStore } from '../lib/bitsocial-internals/stores';
import type { Community } from '@bitsocial/bitsocial-react-hooks';

type CommunityLike = Record<string, unknown> | Community | undefined;

/**
 * The store keys communities by publicKey (see getCommunityRefKey in bitsocial-react-hooks),
 * while callers look up by board address, so the exact-key hit almost always misses and the
 * fallback has to scan every community. That scan used to run once per subscriber per store
 * notification; pkc-js emits a notification per loading-state tick, so on a multiboard feed it
 * was O(communities x subscribers) lookups per tick.
 *
 * The address index is derived once per `communities` object instead. The store replaces that
 * object on every write, so the WeakMap entry is naturally invalidated and collected with it.
 */
const addressIndexCache = new WeakMap<object, Map<string, unknown>>();

const getCommunityAddressIndex = (communities: Record<string, unknown>) => {
  const cached = addressIndexCache.get(communities);
  if (cached) {
    return cached;
  }

  const index = new Map<string, unknown>();
  for (const [key, community] of Object.entries(communities)) {
    const candidateAddress = typeof (community as CommunityLike)?.address === 'string' ? ((community as CommunityLike)?.address as string) : key;
    // First match wins, matching the previous Array.prototype.find behaviour.
    if (candidateAddress && !index.has(candidateAddress)) {
      index.set(candidateAddress, community);
    }
  }

  addressIndexCache.set(communities, index);
  return index;
};

export const getCommunityByAddress = (communities: Record<string, unknown> | undefined, communityAddress: string | undefined) => {
  if (!communities || !communityAddress) {
    return undefined;
  }

  const exactMatch = communities[communityAddress];
  if (exactMatch) {
    return exactMatch;
  }

  return getCommunityAddressIndex(communities).get(communityAddress);
};

const shallowEqual = (obj1: Record<string, any> | undefined, obj2: Record<string, any> | undefined): boolean => {
  if (obj1 === obj2) return true;
  if (!obj1 || !obj2) return obj1 === obj2;
  const keys1 = Object.keys(obj1);
  const keys2 = Object.keys(obj2);
  if (keys1.length !== keys2.length) return false;

  for (const key of keys1) {
    if (obj1[key] !== obj2[key]) return false;
  }

  return true;
};

/**
 * Ignore transient lifecycle props when deciding whether to update hook consumers.
 */
const isCommunityEqual = (prev: any, next: any): boolean => {
  if (prev === next) return true;
  if (!prev || !next) return prev === next;

  return (
    prev.address === next.address &&
    prev.title === next.title &&
    prev.shortAddress === next.shortAddress &&
    prev.createdAt === next.createdAt &&
    prev.updatedAt === next.updatedAt &&
    prev.description === next.description &&
    shallowEqual(prev.roles, next.roles)
  );
};

// For an event handler that must see a community as it is when the handler runs, not as it was rendered.
export const getCurrentCommunity = (communityAddress: string | undefined) => getCommunityByAddress(useCommunitiesStore.getState().communities, communityAddress);

// Match the record hooks 0.11 uses for publication. An address-keyed placeholder can
// precede a loaded record keyed by public key. Updated boards may have no challenges.
export const getPublicationCommunity = (address?: string) => {
  if (!address) return;
  return Object.values(useCommunitiesStore.getState().communities).find(
    (community) =>
      community &&
      (typeof community.updatedAt === 'number' || Object.hasOwn(community, 'challenges')) &&
      [community.address, community.name, community.publicKey].includes(address),
  );
};

export const useStableCommunity = (communityAddress: string | undefined) => {
  const community = useCommunitiesStore((state) => {
    return getCommunityByAddress(state.communities, communityAddress) as Community | undefined;
  }, isCommunityEqual);

  return community;
};

export const useCommunityField = <T>(communityAddress: string | undefined, selector: (community: any) => T): T | undefined => {
  const field = useCommunitiesStore(
    (state) => {
      const community = getCommunityByAddress(state.communities, communityAddress);
      return community ? selector(community) : undefined;
    },
    (prev, next) => prev === next,
  );

  return field;
};
