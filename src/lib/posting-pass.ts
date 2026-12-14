// Loaded on demand (see use-posting-pass.ts): this pulls in the contract client and the wallet proof code.
import { getAccountEthWallet, setAccount, type Account } from '@bitsocial/bitsocial-react-hooks';
import { isAddress } from 'viem';
import { PASS_DEPLOYMENT, readPassExpiry } from './pass-contract';
import { getPassLoginWalletAddress } from './utils/pass-wallet-utils';

interface PostingAccount {
  signer?: { privateKey?: string };
  author?: { wallets?: Record<string, { address?: unknown } | undefined> };
}

export interface PostingPass {
  /** The wallet posts carry holds an unexpired 5chan Pass. */
  isValid: boolean;
  /** That wallet was put there by a 5chan Pass login, so there is something to log out of. */
  isLoginWallet: boolean;
}

const CACHE_MAX_AGE_MS = 5 * 60 * 1000;
const expiryReads = new Map<string, { at: number; expiresAt: Promise<number | undefined> }>();

// A post form opens on every board and thread; one contract read per wallet covers them for a while.
const readCachedPassExpiry = (address: `0x${string}`): Promise<number | undefined> => {
  const cached = expiryReads.get(address);
  if (cached && Date.now() - cached.at < CACHE_MAX_AGE_MS) return cached.expiresAt;
  const expiresAt = readPassExpiry(PASS_DEPLOYMENT!, address);
  expiryReads.set(address, { at: Date.now(), expiresAt });
  // A failed read is not kept, so the next form tries again.
  expiresAt.catch(() => expiryReads.get(address)?.expiresAt === expiresAt && expiryReads.delete(address));
  return expiresAt;
};

/** Whether the wallet this account posts with (`author.wallets.eth`) holds a valid 5chan Pass. */
export const readPostingPass = async (account: unknown): Promise<PostingPass> => {
  const address = (account as PostingAccount | undefined)?.author?.wallets?.eth?.address;
  const isLoginWallet = getPassLoginWalletAddress(account) !== undefined;
  if (!PASS_DEPLOYMENT || typeof address !== 'string' || !isAddress(address)) return { isValid: false, isLoginWallet };
  const expiresAt = await readCachedPassExpiry(address);
  return { isValid: expiresAt !== undefined && expiresAt > Math.floor(Date.now() / 1000), isLoginWallet };
};

/**
 * Undo a 5chan Pass login: put back the wallet derived from the device's own key, which is what a device that
 * never logged in has.
 */
export const logOutOfPass = async (account: unknown): Promise<void> => {
  const postingAccount = account as PostingAccount;
  const builtInWallet = postingAccount.signer?.privateKey ? await getAccountEthWallet(account as Account) : undefined;
  const { eth: _loggedInWallet, ...otherWallets } = postingAccount.author?.wallets ?? {};
  await setAccount({ ...postingAccount, author: { ...postingAccount.author, wallets: builtInWallet ? { ...otherWallets, eth: builtInWallet } : otherWallets } } as never);
};
