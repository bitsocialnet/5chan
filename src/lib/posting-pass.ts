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

const isSamePassCode = (a: PassCode | undefined, b: PassCode | undefined) => a !== undefined && a.token === b?.token && a.pin === b.pin;
const isUnpaidPassCode = (accountId: string, passCode: PassCode) => isSamePassCode(parseStoredPassCode(readUnpaidPassCode(accountId)), passCode);

/** A login was refused or undone: the device was authorized with another Token and PIN after its form was submitted. */
export class PassCodeReplacedError extends Error {
  constructor() {
    super('This device was authorized with another Token and PIN meanwhile');
    this.name = 'PassCodeReplacedError';
  }
}

/**
 * Authorize this device with a Token and PIN: keep them, and put their wallet on the account's posts with the
 * BSIP-22 proof that it agreed to be used by this device.
 *
 * A login by hand passes `login`, with the Token and PIN the device showed when its form was submitted, if any. It
 * gives way to ones stored since, which can be those of a payment confirmed meanwhile: a paid Token and PIN that
 * nobody has written down must not be stored over. It throws PassCodeReplacedError then.
 */
export const authorizePassCode = async (account: unknown, passCode: PassCode, login?: { shown: PassCode | undefined }): Promise<void> => {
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
  // Checked and stored without a wait in between. Two tabs can still do both in the same instant.
  if (login && previousCode && !isSamePassCode(previousCode, login.shown) && !isSamePassCode(previousCode, passCode)) throw new PassCodeReplacedError();
  const wasUnpaid = isUnpaidPassCode(postingAccount.id, passCode);
  // The ones a login stores over go back where a device keeps ones without a pass, unless others are there: its page
  // can have read no pass for a paid Token and PIN from a node that is a block behind, and nothing else holds those.
  // A pass found on them later authorizes the device with them again.
  if (login && previousCode && !isSamePassCode(previousCode, passCode) && !readUnpaidPassCode(postingAccount.id)) storeUnpaidPassCode(postingAccount.id, previousCode);
  storePassCode(postingAccount.id, passCode);
  try {
    // Read now: a login waits for the contract and for the proof, and saving the account from before would undo later edits.
    const current = (accountsStore.getState().accounts[postingAccount.id] as PostingAccount | undefined) ?? postingAccount;
    await setAccount({ ...current, author: { ...current.author, wallets: { ...current.author?.wallets, eth: passWallet } } } as never);
  } catch (error) {
    // Only what this call stored is undone: another tab can have authorized the device with other ones meanwhile.
    // Nor is it undone when another tab saved the account with these and dropped the unpaid copy: that would remove
    // the last copy of a Token and PIN that nobody has typed in.
    const isStillOwn = isSamePassCode(getStoredPassCode(postingAccount.id), passCode) && (!wasUnpaid || isUnpaidPassCode(postingAccount.id, passCode));
    if (isStillOwn && previousCode) storePassCode(postingAccount.id, previousCode);
    else if (isStillOwn) removeStoredPassCode(postingAccount.id);
    throw error;
  }
  // Other ones were stored during the save, and this save can have landed after theirs: posts would carry the wallet
  // of this login while the device holds theirs. The account as it is now is saved with theirs once more, as a login
  // itself, so that it stores over nothing that was stored while it signed its proof.
  const replacement = login && getStoredPassCode(postingAccount.id);
  if (replacement && !isSamePassCode(replacement, passCode)) {
    await saveReplacement(postingAccount.id, replacement);
    throw new PassCodeReplacedError();
  }
  // The device's own from here on, so a copy kept from before their payment would log it in again after a logout.
  // Kept while another tab stored other ones meanwhile: it is then the only copy.
  if (isSamePassCode(getStoredPassCode(postingAccount.id), passCode) && isUnpaidPassCode(postingAccount.id, passCode)) removeUnpaidPassCode(postingAccount.id);
};

/** Saves the account with the wallet of `replacement`, which was stored while a login or a logout saved it with another. */
const saveReplacement = async (accountId: string, replacement: PassCode): Promise<void> => {
  try {
    await authorizePassCode(accountsStore.getState().accounts[accountId], replacement, { shown: replacement });
  } catch (error) {
    // Not saved: kept as the ones a pass is looked for on, so that the next visit to the pass page saves the
    // account with a paid one's wallet.
    if (error instanceof PassCodeReplacedError) return;
    console.error('Could not save the account with the Token and PIN that replaced the ones of a login or a logout', error);
    if (isSamePassCode(getStoredPassCode(accountId), replacement) && !readUnpaidPassCode(accountId)) storeUnpaidPassCode(accountId, replacement);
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

/**
 * The wallet of the Token and PIN that this device made for a first payment and keeps as unpaid. A pass on it was
 * paid for without this device learning of it, and the device is then authorized with them, also when it is logged
 * in with other ones: a paid Token and PIN replaces a login. Stored as the device's own they still count, since they
 * are stored before the account is saved with them, and a page closed in between has not authorized it.
 */
export const getUnpaidPassHolder = (accountId: string): `0x${string}` | undefined => {
  const unpaid = parseStoredPassCode(readUnpaidPassCode(accountId));
  return unpaid && getPassCodeAddress(unpaid);
};

/**
 * Authorize this device with the Token and PIN whose wallet, `holder`, was just issued a pass. Resolves to whether
 * they replaced a login with another Token and PIN.
 */
export const authorizePaidPass = async (accountId: string, holder: `0x${string}`): Promise<boolean> => {
  // Read now: the payment can have taken minutes, and saving the account from before it would undo later edits.
  const account = accountsStore.getState().accounts[accountId] as PostingAccount | undefined;
  const unpaid = parseStoredPassCode(readUnpaidPassCode(accountId));
  const stored = getStoredPassCode(accountId);
  const passCode = [unpaid, stored].find((code) => code && getPassCodeAddress(code) === holder);
  // An account that another tab saved with them is still not this device's until they are stored as its own.
  if (passCode && (account?.author?.wallets?.eth?.address !== holder || !isSamePassCode(stored, passCode))) await authorizePassCode(account, passCode);
  // A copy left beside the same ones stored: the unpaid ones are never dropped while they are the only copy.
  else if (passCode && isUnpaidPassCode(accountId, passCode)) removeUnpaidPassCode(accountId);
  // The expiry from before the payment would hide the pass from post forms until it is read again.
  expiryReads.delete(holder);
  return passCode !== undefined && stored !== undefined && !isSamePassCode(stored, passCode);
};

/**
 * Log this device out of its 5chan Pass: forget the Token and PIN and put back the wallet derived from the
 * device's own key, which is what a device that never logged in has.
 *
 * `shown` is the Token and PIN that the logout was confirmed for, if any. Other ones stored since, which can be those
 * of a payment confirmed meanwhile, end it: they stay, with their wallet on the account, and need a logout of their own.
 */
export const logOutOfPass = async (account: unknown, shown: PassCode | undefined): Promise<void> => {
  const postingAccount = account as PostingAccount;
  const builtInWallet = postingAccount.signer?.privateKey ? await getAccountEthWallet(account as Account) : undefined;
  if (!postingAccount.id) return;
  // Checked and read after that wait, and without another one before the save begins.
  const stored = getStoredPassCode(postingAccount.id);
  if (stored && !isSamePassCode(stored, shown)) return;
  const current = (accountsStore.getState().accounts[postingAccount.id] as PostingAccount | undefined) ?? postingAccount;
  const { eth: _loggedInWallet, ...otherWallets } = current.author?.wallets ?? {};
  await setAccount({ ...current, author: { ...current.author, wallets: builtInWallet ? { ...otherWallets, eth: builtInWallet } : otherWallets } } as never);
  const replacement = getStoredPassCode(postingAccount.id);
  if (replacement && !isSamePassCode(replacement, shown)) return saveReplacement(postingAccount.id, replacement);
  if (!shown) return;
  if (replacement) removeStoredPassCode(postingAccount.id);
  // A copy kept from before their payment would log the device in again.
  if (isUnpaidPassCode(postingAccount.id, shown)) removeUnpaidPassCode(postingAccount.id);
};
