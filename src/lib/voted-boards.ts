import { type DirectoryList, type DirectoryListBoard, sortByDirectoryRank } from './utils/directory-list-utils';

/** The boards of each directory that have votes, most voted first, by directory code. */
export type VotedBoards = Record<string, Pick<DirectoryListBoard, 'address' | 'publicKey'>[]>;

/**
 * The published lists with each directory's voted boards first, so its most voted board is the one the
 * directory opens. The order is written to `score`, which every reader of a list already sorts by. The boards
 * without votes follow without their manual scores, as on the directory page. A submitted board that has been
 * published in another directory since its votes were read stays there.
 */
export const applyVotedBoards = (lists: DirectoryList[], votedBoards: VotedBoards): DirectoryList[] => {
  const taken = new Set(lists.flatMap(({ boards }) => boards.flatMap(({ address, publicKey }) => [address, publicKey])));
  let changed = false;
  const result = lists.map((list) => {
    const voted = (votedBoards[list.directoryCode] ?? []).flatMap((board): DirectoryListBoard[] => {
      const listed = list.boards.find(({ address, publicKey }) => (publicKey && board.publicKey ? publicKey === board.publicKey : address === board.address));
      if (listed) return [listed];
      if (taken.has(board.address) || taken.has(board.publicKey ?? board.address)) return [];
      taken.add(board.address).add(board.publicKey);
      return [board];
    });
    if (!voted.length) return list;
    changed = true;
    const unvoted = list.boards.filter((board) => !voted.includes(board));
    const boards = [...voted, ...sortByDirectoryRank(unvoted, ({ address, owner, addedAt }) => ({ id: address, owner, addedAt }))];
    return { ...list, boards: boards.map((board, index) => ({ ...board, score: boards.length - index })) };
  });
  return changed ? result : lists;
};
