import { getAddress, zeroAddress } from 'viem';
import { describe, expect, it } from 'vitest';
import { DEFAULT_PASS_DEPLOYMENT_ID } from '../pass-deployment-id';

const [chainId, address] = DEFAULT_PASS_DEPLOYMENT_ID.split(':');

describe('DEFAULT_PASS_DEPLOYMENT_ID', () => {
  it('is a checksummed address on Ethereum mainnet', () => {
    expect(chainId).toBe('1');
    expect(getAddress(address)).toBe(address);
  });

  // Fails on purpose until the 5chan Pass is deployed and its address replaces the placeholder, so that a build that
  // would sell a pass at the zero address cannot be merged. Fix it by setting the real address, never by editing this test.
  it('is the deployed 5chan Pass, not the zero-address placeholder', () => {
    expect(address).not.toBe(zeroAddress);
  });
});
