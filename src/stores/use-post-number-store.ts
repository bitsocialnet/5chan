import { create } from 'zustand';
import type { Comment } from '@bitsocial/bitsocial-react-hooks';
import { getCommentCommunityAddress } from '../lib/utils/comment-utils';

interface PostNumberState {
  // Post numbers are only unique within a board, so scope by canonical community address.
  numberToCid: Record<string, Record<number, string>>;
  cidToNumber: Record<string, number>;
  // Thread (post) cid each comment lives under, so replies only publish same-thread quotedCids.
  cidToPostCid: Record<string, string>;
  registerComments: (comments: Comment[]) => void;
}

export const getScopedNumberToCidMap = (numberToCid: Record<string, Record<number, string>>, communityAddress?: string) =>
  communityAddress ? numberToCid[communityAddress] : undefined;

export const getCidForPostNumber = (numberToCid: Record<string, Record<number, string>>, communityAddress: string | undefined, postNumber: number) =>
  getScopedNumberToCidMap(numberToCid, communityAddress)?.[postNumber];

const usePostNumberStore = create<PostNumberState>((set) => ({
  numberToCid: {},
  cidToNumber: {},
  cidToPostCid: {},
  registerComments: (comments: Comment[]) => {
    if (!comments?.length) return;

    set((state) => {
      let nextNumberToCid = state.numberToCid;
      let nextCidToNumber = state.cidToNumber;
      let nextCidToPostCid = state.cidToPostCid;
      let hasUpdates = false;

      const ensureCloned = () => {
        if (hasUpdates) return;
        nextNumberToCid = { ...state.numberToCid };
        nextCidToNumber = { ...state.cidToNumber };
        nextCidToPostCid = { ...state.cidToPostCid };
        hasUpdates = true;
      };

      for (const c of comments) {
        const num = c?.number;
        const cid = c?.cid;
        const addr = getCommentCommunityAddress(c);
        if (typeof num !== 'number' || !cid || !addr) continue;

        const existingCid = nextNumberToCid[addr]?.[num];
        if (existingCid !== cid || nextCidToNumber[cid] !== num) {
          ensureCloned();
          if (!nextNumberToCid[addr] || nextNumberToCid[addr] === state.numberToCid[addr]) {
            nextNumberToCid[addr] = { ...nextNumberToCid[addr] };
          }
          nextNumberToCid[addr][num] = cid;
          nextCidToNumber[cid] = num;
        }

        // OPs are their own thread (no postCid); replies always carry their thread's postCid.
        const postCid = c?.postCid || cid;
        if (nextCidToPostCid[cid] !== postCid) {
          ensureCloned();
          nextCidToPostCid[cid] = postCid;
        }
      }

      if (!hasUpdates) {
        return state;
      }

      return { numberToCid: nextNumberToCid, cidToNumber: nextCidToNumber, cidToPostCid: nextCidToPostCid };
    });
  },
}));

export default usePostNumberStore;
