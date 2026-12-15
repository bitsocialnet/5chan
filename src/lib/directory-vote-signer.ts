import type { Account } from '@bitsocial/bitsocial-react-hooks';
import { deriveEthPrivateKey } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';
import { EIP712_SIGNATURE_TYPE, type VoteSigner } from '@bitsocial/pubsub-voting';
import { toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { memoize } from './utils/memoize';

export interface AccountVoteSigner {
  /** The voting wallet; the 5chan Pass must be held by this address. */
  address: string;
  signer: VoteSigner;
}

// Cache by key and generation: rotating the wallet leaves the device key unchanged.
const getVoteSigner = memoize(
  (privateKey: string, legacy: boolean): AccountVoteSigner | undefined => {
    try {
      // Only a migrated legacy wallet can still have a Pass bound to the old address.
      const key = legacy ? toHex(Uint8Array.from(atob(privateKey), (char) => char.charCodeAt(0))) : deriveEthPrivateKey(privateKey);
      if (key.length !== 66) return undefined;
      const wallet = privateKeyToAccount(key);
      return {
        address: wallet.address,
        signer: {
          address: () => wallet.address,
          signBallot: async (typedData) => ({ signature: await wallet.signTypedData(typedData), type: EIP712_SIGNATURE_TYPE }),
        },
      };
    } catch {
      // A malformed key from a hand-edited account disables voting.
      return undefined;
    }
  },
  { max: 2 },
);

/** Sign with the same built-in wallet as getAccountEthWallet, even during an external Pass login. */
export const getAccountVoteSigner = (account?: Account): AccountVoteSigner | undefined => {
  if (!account) return undefined;
  const privateKey = account.signer?.privateKey;
  if (typeof privateKey !== 'string' || !privateKey) return undefined;
  return getVoteSigner(privateKey, account.ethWalletDerivation === 'legacy' && account.signerSeedExposed === true);
};
