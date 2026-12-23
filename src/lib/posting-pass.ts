// Loaded on demand (see use-posting-pass.ts): this pulls in the contract client and the wallet proof code.
import { getAccountEthWallet, setAccount, validateEthWallet, type Account } from '@bitsocial/bitsocial-react-hooks';
import { getWalletMessageToSign } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';
import { isAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { accountsStore } from './bitsocial-internals/stores';
import {
  generatePassCode,
  getPassCodePrivateKey,
  getStoredPassCode,
  parseStoredPassCode,
  readUnpaidPassCode,
  removeStoredPassCode,
  removeUnpaidPassCode,
  storePassCode,
  storeUnpaidPassCode,
  type PassCode,
} from './pass-code';
import { PASS_DEPLOYMENT, readPassExpiry } from './pass-contract';
import { getPassLoginWalletAddress } from './utils/pass-wallet-utils';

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
 * BSIP-22 proof that it agreed to be used by this device.
 */
export const authorizePassCode = async (account: unknown, passCode: PassCode): Promise<void> => {
  const postingAccount = account as PostingAccount;
  const authorPublicKey = postingAccount.signer?.address;
  if (!postingAccount.id || !authorPublicKey) throw new Error('The account is not loaded');
  const wallet = privateKeyToAccount(getPassCodePrivateKey(passCode));
  const timestamp = Math.floor(Date.now() / 1000);
  const message = getWalletMessageToSign(authorPublicKey, wallet.address, timestamp);
  const passWallet = { address: wallet.address, timestamp, signature: { signature: await wallet.signMessage({ message }), type: 'eip191' } };
  await validateEthWallet(passWallet, authorPublicKey);
  // Stored before the account is saved: a wallet without its Token and PIN would be a pass nobody can move or vote
  // with. A save that fails puts the previous ones back, so that votes and posts stay with the same wallet.
  const previousCode = getStoredPassCode(postingAccount.id);
  storePassCode(postingAccount.id, passCode);
  try {
    await setAccount({ ...postingAccount, author: { ...postingAccount.author, wallets: { ...postingAccount.author?.wallets, eth: passWallet } } } as never);
  } catch (error) {
    if (previousCode) storePassCode(postingAccount.id, previousCode);
    else removeStoredPassCode(postingAccount.id);
    throw error;
  }
};

const getPassCodeAddress = (passCode: PassCode) => privateKeyToAccount(getPassCodePrivateKey(passCode)).address;

/**
 * The address a purchase on this device is issued to: the wallet of its Token and PIN. A device that has none gets
 * new ones, which are only kept: until authorizePaidPass, the account posts and votes as before.
 */
export const preparePassCode = (accountId: string): `0x${string}` => {
  const existing = getStoredPassCode(accountId) ?? parseStoredPassCode(readUnpaidPassCode(accountId));
  if (existing) return getPassCodeAddress(existing);
  const passCode = generatePassCode();
  storeUnpaidPassCode(accountId, passCode);
  return getPassCodeAddress(passCode);
};

/** Authorize this device with the Token and PIN whose wallet, `holder`, was just issued a pass. */
export const authorizePaidPass = async (accountId: string, holder: `0x${string}`): Promise<void> => {
  // Read now: the payment can have taken minutes, and saving the account from before it would undo later edits.
  const account = accountsStore.getState().accounts[accountId] as PostingAccount | undefined;
  const unpaid = parseStoredPassCode(readUnpaidPassCode(accountId));
  const passCode = [unpaid, getStoredPassCode(accountId)].find((code) => code && getPassCodeAddress(code) === holder);
  if (passCode && account?.author?.wallets?.eth?.address !== holder) await authorizePassCode(account, passCode);
  if (passCode && passCode === unpaid) removeUnpaidPassCode(accountId);
  // The expiry from before the payment would hide the pass from post forms until it is read again.
  expiryReads.delete(holder);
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
