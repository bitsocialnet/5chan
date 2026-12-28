import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { VotedBoards } from '../lib/voted-boards';
import { isRecord } from '../lib/utils/directory-list-utils';

const isVotedBoards = (value: unknown): value is VotedBoards =>
  isRecord(value) && Object.values(value).every((boards) => Array.isArray(boards) && boards.every((board) => typeof board?.address === 'string'));

/**
 * Each directory's boards in the order of its last verified votes. Saved, so the next visit opens every
 * directory's most voted board before the votes have loaded again. A damaged save is ignored: every page
 * reads this order while it renders.
 */
const useVotedBoardsStore = create<{ votedBoards: VotedBoards }>()(
  persist(() => ({ votedBoards: {} }), {
    name: 'voted-boards',
    merge: (saved, initial) => (isRecord(saved) && isVotedBoards(saved.votedBoards) ? { votedBoards: saved.votedBoards } : initial),
  }),
);

export default useVotedBoardsStore;
