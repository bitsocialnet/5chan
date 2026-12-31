import type { Account } from '@bitsocial/bitsocial-react-hooks';
import { deriveEthPrivateKey } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';
import { EIP712_SIGNATURE_TYPE, type VoteSigner } from '@bitsocial/pubsub-voting';
import { toHex, type Hex } from 'viem';
import { getPassCodePrivateKey, getStoredPassCode } from './pass-code';
import { privateKeyToAccount } from 'viem/accounts';
import { memoize } from './utils/memoize';

export interface AccountVoteSigner {
  /** The voting wallet; the 5chan Pass must be held by this address. */
  address: string;
  signer: VoteSigner;
}

const toVoteSigner = (getKey: () => Hex): AccountVoteSigner | undefined => {
  try {
    const key = getKey();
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
};

// Cache by key and generation: rotating the wallet leaves the device key unchanged.
const getBuiltInVoteSigner = memoize(
  (privateKey: string, legacy: boolean): AccountVoteSigner | undefined =>
    // Only a migrated legacy wallet can still have a Pass bound to the old address.
    toVoteSigner(() => (legacy ? toHex(Uint8Array.from(atob(privateKey), (char) => char.charCodeAt(0))) : deriveEthPrivateKey(privateKey))),
  { max: 2 },
);

// Cached as well, so the signer of a Token and PIN is referentially stable.
const getPassCodeVoteSigner = memoize((token: string, pin: string): AccountVoteSigner | undefined => toVoteSigner(() => getPassCodePrivateKey({ token, pin })), {
  max: 2,
});

/**
 * The wallet this account votes with, which is the one a 5chan Pass must be held by: the wallet of the
 * Token and PIN the device is authorized with (see pass-code.ts), or the same built-in wallet as
 * getAccountEthWallet while it has none, even during an external Pass login. Either key is on the device,
 * so ballots are signed silently: voting needs no browser wallet and refreshes need no prompt.
 * A component that follows the stored Token and PIN passes them, so its result changes with them.
 */
export const getAccountVoteSigner = (account?: Account, passCode = getStoredPassCode(account?.id)): AccountVoteSigner | undefined => {
  if (!account) return undefined;
  const passCodeVoteSigner = passCode && getPassCodeVoteSigner(passCode.token, passCode.pin);
  if (passCodeVoteSigner) return passCodeVoteSigner;
  const privateKey = account.signer?.privateKey;
  if (typeof privateKey !== 'string' || !privateKey) return undefined;
  return getBuiltInVoteSigner(privateKey, account.ethWalletDerivation === 'legacy' && account.signerSeedExposed === true);
};
