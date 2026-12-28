import { useMemo } from 'react';
import { useDirectoryListData } from './use-directories';
import { type DirectoryList, type DirectoryListBoard, sortDirectoryBoardsByRank } from '../lib/utils/directory-list-utils';
import { getDirectoryCodeForBoardAddress } from '../lib/utils/directory-list-lookup-utils';
import type { DirectoryBoardEligibility } from '../lib/directory-board-requirements';

export type { DirectoryListBoard } from '../lib/utils/directory-list-utils';
export { getDirectoryCodeForBoardAddress };

interface DirectoryListState {
  list: DirectoryList | null;
  loading: boolean;
  error: Error | null;
}

interface DirectoryListsState {
  listsByCode: Record<string, DirectoryList | null>;
  loadingByCode: Record<string, boolean>;
  errorsByCode: Record<string, Error | null>;
}

export const useDirectoryList = (directoryCode: string | undefined, options?: { withVotes?: boolean }): DirectoryListState => {
  const { lists: candidates, loading, error, listErrors } = useDirectoryListData(options);
  const list = directoryCode ? (candidates.find((item) => item.directoryCode === directoryCode) ?? null) : null;
  return { list, loading: !!directoryCode && loading, error: directoryCode ? (listErrors[directoryCode] ?? (list ? null : error)) : null };
};

export const useDirectoryLists = (directoryCodes: string[] | undefined): DirectoryListsState => {
  const { lists: candidates, loading, error, listErrors } = useDirectoryListData();
  return useMemo(() => {
    const state: DirectoryListsState = { listsByCode: {}, loadingByCode: {}, errorsByCode: {} };
    const lists = new Map(candidates.map((list) => [list.directoryCode, list]));
    for (const code of directoryCodes ?? []) {
      state.listsByCode[code] = lists.get(code) ?? null;
      state.loadingByCode[code] = loading;
      state.errorsByCode[code] = listErrors[code] ?? (state.listsByCode[code] ? null : error);
    }
    return state;
  }, [candidates, directoryCodes, error, listErrors, loading]);
};

/**
 * Pick the winning board for a directory: the highest-ranked online board that meets the
 * directory's requirements. The top online board keeps hosting until its record loads, and the
 * winner only moves past it to a board whose record is known to qualify, so it never moves to a
 * board that later turns out not to. Without a qualifying board the top online board still hosts,
 * and if every candidate looks offline, the highest-ranked board, so the user still lands somewhere.
 */
export const pickDirectoryWinner = (
  boards: DirectoryListBoard[],
  isOffline: (board: DirectoryListBoard) => boolean,
  getEligibility: (board: DirectoryListBoard) => DirectoryBoardEligibility = () => 'eligible',
): DirectoryListBoard | undefined => {
  const ranked = sortDirectoryBoardsByRank(boards);
  // Checks stay lazy: each one scans the community store, so stop at the first board that decides it.
  let topOnline: DirectoryListBoard | undefined;
  for (const board of ranked) {
    if (isOffline(board)) continue;
    topOnline ??= board;
    const eligibility = getEligibility(board);
    if (eligibility === 'eligible') return board;
    if (eligibility === 'unknown' && board === topOnline) return topOnline;
  }
  return topOnline ?? ranked[0];
};

export { sortDirectoryBoardsByRank };
