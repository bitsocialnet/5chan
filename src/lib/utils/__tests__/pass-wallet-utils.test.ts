import { describe, expect, it } from 'vitest';
import { getPassLoginWalletAddress } from '../pass-wallet-utils';

// 31 zero bytes then 0x01: the secp256k1 private key `1`, whose Ethereum address is well known.
const PRIVATE_KEY_ONE_BASE64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const PRIVATE_KEY_ONE_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
const EXTERNAL_ADDRESS = '0x00000000000000000000000000000000000000AA';

describe('getPassLoginWalletAddress', () => {
  it.each([
    ['legacy', PRIVATE_KEY_ONE_ADDRESS],
    ['hkdf-v1', '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac'],
  ])('does not count the %s wallet as a login', async (ethWalletDerivation, address) => {
    const account = {
      signer: { privateKey: PRIVATE_KEY_ONE_BASE64 },
      ethWalletDerivation,
      signerSeedExposed: ethWalletDerivation === 'legacy',
      author: { wallets: { eth: { address: address.toLowerCase() } } },
    };

    expect(await getPassLoginWalletAddress(account)).toBeUndefined();
  });

  it('returns a wallet the user logged in with', async () => {
    const account = { signer: { privateKey: PRIVATE_KEY_ONE_BASE64 }, author: { wallets: { eth: { address: EXTERNAL_ADDRESS } } } };

    expect(await getPassLoginWalletAddress(account)).toBe(EXTERNAL_ADDRESS);
  });

  it('returns undefined without a wallet', async () => {
    expect(await getPassLoginWalletAddress(undefined)).toBeUndefined();
    expect(await getPassLoginWalletAddress({ author: {} })).toBeUndefined();
  });

  it('treats a non-string address from hand-edited data as no login instead of throwing', async () => {
    const account = { signer: { privateKey: PRIVATE_KEY_ONE_BASE64 }, author: { wallets: { eth: { address: 42 } } } };

    expect(await getPassLoginWalletAddress(account)).toBeUndefined();
  });
});
