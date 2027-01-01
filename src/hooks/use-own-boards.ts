import { useMemo } from 'react';
import { accountsStore as useAccountsStore, communitiesStore as useCommunitiesStore } from '../lib/bitsocial-internals/stores';
import getShortAddress from '../lib/get-short-address';
import { getCommunityByAddress } from './use-stable-community';

type AccountWithBoards = {
  communities?: Record<string, { role?: { role?: string } } | undefined>;
  // Read here without lib/forge-hosting, which loads pkc-js: this hook runs on every page.
  forgeHosting?: { boards?: Record<string, { created?: boolean } | undefined> };
  subscriptions?: string[];
};

type AccountsStoreState = {
  activeAccountId?: string;
  accounts: Record<string, AccountWithBoards | undefined>;
};

const NO_BOARDS: string[] = [];

const areStringArraysEqual = (previous: readonly string[], next: readonly string[]) =>
  previous === next || (previous.length === next.length && previous.every((value, index) => value === next[index]));

const getOwnBoardAddresses = (state: AccountsStoreState): string[] => {
  const account = state.activeAccountId ? state.accounts[state.activeAccountId] : undefined;
  if (!account) return NO_BOARDS;
  // The owner role is known only once the board's record has loaded, which is too late for a board just created.
  const owned = Object.entries(account.communities ?? {}).flatMap(([address, community]) => (community?.role?.role === 'owner' ? [address] : []));
  // A board's key is saved before Forge creates the board and kept when that fails, so the key alone does not show
  // that the board exists. Forge's answer is recorded as `created`. Boards made before that was recorded count
  // when subscribed, because the app subscribes to a board only once Forge has created it.
  const subscriptions = new Set(account.subscriptions);
  const created = Object.entries(account.forgeHosting?.boards ?? {}).flatMap(([address, board]) => (board?.created || subscriptions.has(address) ? [address] : []));
  const addresses = [...new Set([...created, ...owned])].sort();
  return addresses.length > 0 ? addresses : NO_BOARDS;
};

/** Every address under which the active account owns a board. A board with a name can be here under its key too. */
export const useOwnBoardAddresses = (): string[] => useAccountsStore(getOwnBoardAddresses, areStringArraysEqual);

export interface OwnBoard {
  /** The board's name when it has one, otherwise its key. */
  address: string;
  title?: string;
  /** Every address the board is known by, `address` included. */
  aliases: string[];
}

/**
 * The boards the active account owns, shown whether or not the user is subscribed or shows subscriptions.
 * Titles come from records already in the store: the app's layout loads them once with OwnBoardsLoader.
 */
export const useOwnBoards = (): OwnBoard[] => {
  const addresses = useOwnBoardAddresses();
  // Three strings per address (key, title, name), so a board's routine updates do not rerender the boards bar.
  const records = useCommunitiesStore((state: { communities: Record<string, unknown> }) => {
    if (addresses.length === 0) return NO_BOARDS;
    return addresses.flatMap((address) => {
      const community = getCommunityByAddress(state.communities, address) as { name?: unknown; nameResolved?: unknown; publicKey?: unknown; title?: unknown } | undefined;
      return [
        typeof community?.publicKey === 'string' ? community.publicKey : '',
        typeof community?.title === 'string' ? community.title.trim() : '',
        // A record can claim a name that points at another board.
        typeof community?.name === 'string' && community.nameResolved !== false ? community.name : '',
      ];
    });
  }, areStringArraysEqual);

  return useMemo(() => {
    const boards = new Map<string, OwnBoard>();
    addresses.forEach((address, index) => {
      const publicKey = records[index * 3];
      const title = records[index * 3 + 1];
      const name = records[index * 3 + 2];
      // Forge hosting saves a board under its key and the owner role under its name, which is one board.
      // The owner role can be missing or late, so the record's own name counts too.
      const known = boards.get(publicKey || address);
      boards.set(publicKey || address, {
        address: [known?.address, address].find((candidate) => candidate?.includes('.')) ?? known?.address ?? address,
        title: title || known?.title,
        aliases: [...new Set([...(known?.aliases ?? []), address, ...(publicKey ? [publicKey] : []), ...(name ? [name] : [])])],
      });
    });
    return [...boards.values()];
  }, [addresses, records]);
};

export const isOwnBoard = (ownBoards: OwnBoard[], address: string | undefined) =>
  Boolean(address) && ownBoards.some((board) => board.aliases.includes(address as string));

const MAX_LABEL_LENGTH = 30;

/** A board's title, cut to fit a list of links, or its short address until the title has loaded. */
export const getOwnBoardLabel = ({ address, title }: Pick<OwnBoard, 'address' | 'title'>): string => {
  if (!title) return getShortAddress(address) || address;
  return title.length > MAX_LABEL_LENGTH ? `${title.slice(0, MAX_LABEL_LENGTH).trimEnd()}…` : title;
};
