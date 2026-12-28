import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { VotedBoards } from '../lib/voted-boards';

/**
 * Each directory's boards in the order of its last verified votes. Saved, so the next visit opens every
 * directory's most voted board before the votes have loaded again.
 */
const useVotedBoardsStore = create<{ votedBoards: VotedBoards }>()(persist(() => ({ votedBoards: {} }), { name: 'voted-boards' }));

export default useVotedBoardsStore;
