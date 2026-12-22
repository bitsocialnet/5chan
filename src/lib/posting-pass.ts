// Loaded on demand (see use-posting-pass.ts): this pulls in the contract client and the wallet proof code.
import { getAccountEthWallet, setAccount, validateEthWallet, type Account } from '@bitsocial/bitsocial-react-hooks';
import { isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { generatePassCode, getPassCodePrivateKey, getStoredPassCode, removeStoredPassCode, storePassCode, type PassCode } from './pass-code';
import { PASS_DEPLOYMENT, readPassExpiry } from './pass-contract';
import { getPassLoginWalletAddress, getPassWalletMessage } from './utils/pass-wallet-utils';

interface PostingAccount {
  id?: string;
  signer?: { privateKey?: string; address?: string };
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
  const isLoginWallet = (await getPassLoginWalletAddress(account as Account | undefined)) !== undefined;
  if (!PASS_DEPLOYMENT || typeof address !== 'string' || !isAddress(address)) return { isValid: false, isLoginWallet };
  const expiresAt = await readCachedPassExpiry(address);
  return { isValid: expiresAt !== undefined && expiresAt > Math.floor(Date.now() / 1000), isLoginWallet };
};

/**
 * Authorize this device with a Token and PIN: keep them, and put their wallet on the account's posts with the
 * BSIP-22 proof that it agreed to be used by this device. Returns the wallet's address, which holds the pass.
 */
export const authorizePassCode = async (account: unknown, passCode: PassCode): Promise<`0x${string}`> => {
  const postingAccount = account as PostingAccount;
  const authorPublicKey = postingAccount.signer?.address;
  if (!postingAccount.id || !authorPublicKey) throw new Error('The account is not loaded');
  const wallet = privateKeyToAccount(getPassCodePrivateKey(passCode));
  const timestamp = Math.floor(Date.now() / 1000);
  const message = getPassWalletMessage(authorPublicKey, wallet.address, timestamp);
  if (!message) throw new Error('The account has no key address to authorize');
  const passWallet = { address: wallet.address, timestamp, signature: { signature: await wallet.signMessage({ message }), type: 'eip191' } };
  await validateEthWallet(passWallet, authorPublicKey);
  // Stored before the account is saved: a Token and PIN without its wallet is repaired on the next purchase,
  // while a wallet without its Token and PIN would be a pass nobody can move or vote with.
  storePassCode(postingAccount.id, passCode);
  await setAccount({ ...postingAccount, author: { ...postingAccount.author, wallets: { ...postingAccount.author?.wallets, eth: passWallet } } } as never);
  return wallet.address;
};

/** The address a purchase on this device is issued to: the wallet of its Token and PIN, which are made here when it has none. */
export const ensurePassCode = async (account: unknown): Promise<`0x${string}`> => {
  const postingAccount = account as PostingAccount;
  const stored = getStoredPassCode(postingAccount.id);
  if (stored) {
    const address = privateKeyToAccount(getPassCodePrivateKey(stored)).address;
    const postingAddress = postingAccount.author?.wallets?.eth?.address;
    if (typeof postingAddress === 'string' && postingAddress.toLowerCase() === address.toLowerCase()) return address;
  }
  return authorizePassCode(account, stored ?? generatePassCode());
};

/**
 * Log this device out of its 5chan Pass: forget the Token and PIN and put back the wallet derived from the
 * device's own key, which is what a device that never logged in has.
 */
export const logOutOfPass = async (account: unknown): Promise<void> => {
  const postingAccount = account as PostingAccount;
  const builtInWallet = postingAccount.signer?.privateKey ? await getAccountEthWallet(account as Account) : undefined;
  const { eth: _loggedInWallet, ...otherWallets } = postingAccount.author?.wallets ?? {};
  await setAccount({ ...postingAccount, author: { ...postingAccount.author, wallets: builtInWallet ? { ...otherWallets, eth: builtInWallet } : otherWallets } } as never);
  if (postingAccount.id) removeStoredPassCode(postingAccount.id);
};
