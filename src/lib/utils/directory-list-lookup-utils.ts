import { vendoredDirectoryLists as directoryListsData } from './vendored-directory-lists';
import { isSpecialBoardAddress, isSpecialBoardCode } from '../special-boards';
import { normalizeDirectoryList, type DirectoryList, type DirectoryListBoard } from './directory-list-utils';

let vendoredDirectoryListsCache: DirectoryList[] | null = null;

/**
 * What a board address can look like: a name with dots, dashes and underscores (music-posting.bso)
 * or a peer id. Anything with a slash, colon, query or whitespace is not one, so an address that
 * came from outside (an indexer, a typed query) can never turn into an off-site or nested link.
 */
export const isBoardAddressShape = (value: string): boolean => /^[\p{L}\p{N}][\p{L}\p{N}._-]*$/u.test(value);

export const isLegacyEnsBoardAddress = (address: string | undefined): boolean => !!address && /\.eth$/i.test(address);

export const getVendoredDirectoryLists = (): DirectoryList[] => {
  if (vendoredDirectoryListsCache) return vendoredDirectoryListsCache;

  const directories = Array.isArray(directoryListsData.directories) ? directoryListsData.directories : [];
  vendoredDirectoryListsCache = directories.flatMap((directory) => {
    const directoryCode = typeof directory.directoryCode === 'string' ? directory.directoryCode : undefined;
    if (!directoryCode || isSpecialBoardCode(directoryCode)) return [];
    const normalized = normalizeDirectoryList(directory, directoryCode);
    return normalized ? [normalized] : [];
  });

  return vendoredDirectoryListsCache;
};

export const getVendoredDirectoryList = (directoryCode: string): DirectoryList | null =>
  getVendoredDirectoryLists().find((directory) => directory.directoryCode === directoryCode) ?? null;

const findBoardInList = (list: DirectoryList, address: string): DirectoryListBoard | undefined =>
  list.boards.find((board) => board.address === address || board.publicKey === address);

export const getDirectoryCandidateBoardByAddress = (address: string | undefined): DirectoryListBoard | undefined => {
  if (!address) return undefined;
  if (isSpecialBoardAddress(address)) return undefined;

  for (const directory of getVendoredDirectoryLists()) {
    const board = findBoardInList(directory, address);
    if (board) return board;
  }

  return undefined;
};

export const getDirectoryCodeForBoardAddress = (address: string | undefined): string | undefined => {
  if (!address) return undefined;
  if (isSpecialBoardAddress(address)) return undefined;

  return getVendoredDirectoryLists().find((directory) => findBoardInList(directory, address))?.directoryCode;
};

export const isArchiveDirectoryIdentifier = (identifier: string | undefined): boolean => {
  if (!identifier) return false;
  // Classify retired URLs for archive lookup only. Live board identity still compares exact names.
  const directoryAddress = identifier.replace(/\.eth$/i, '.bso');
  return Boolean(
    isSpecialBoardCode(identifier) ||
    getVendoredDirectoryList(identifier) ||
    isSpecialBoardAddress(directoryAddress) ||
    getDirectoryCandidateBoardByAddress(directoryAddress),
  );
};
