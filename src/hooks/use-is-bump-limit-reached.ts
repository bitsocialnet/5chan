import { getBoardBumpLimit } from '../lib/utils/board-sort-utils';
import { useCommunityField } from './use-stable-community';

/** Whether new replies no longer bump a thread with `replyCount` replies. */
export const useIsBumpLimitReached = (communityAddress: string | undefined, replyCount: number | undefined): boolean => {
  const bumpLimit = useCommunityField(communityAddress, getBoardBumpLimit);
  return bumpLimit !== undefined && replyCount !== undefined && replyCount >= bumpLimit;
};
