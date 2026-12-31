import { describe, expect, it } from 'vitest';
import { getAllBoardCodes } from '../../constants/board-codes';
import { getVendoredDirectoryVoteCriteria } from '../directory-vote-criteria';
import { DEFAULT_PASS_DEPLOYMENT_ID } from '../pass-deployment-id';

describe('the 5chan Pass on sale', () => {
  // Someone who buys the pass must be able to vote with it, so both addresses change together. The zero-address
  // placeholder is on both sides until the deploy; pass-deployment-id.test.ts is what fails while it is there.
  it('is the pass that gates every directory vote', () => {
    const { criteria } = getVendoredDirectoryVoteCriteria();

    expect(criteria).toHaveLength(getAllBoardCodes().length);
    for (const { contestId, bucketChainId, gate } of criteria) {
      expect({ contestId, pass: `${bucketChainId}:${(gate as { rule?: { contract?: string } }).rule?.contract}` }).toEqual({
        contestId,
        pass: DEFAULT_PASS_DEPLOYMENT_ID,
      });
      expect(bucketChainId).toBe(1);
    }
  });
});
