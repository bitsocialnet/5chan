// A 5chan Pass is held by a key made only for it, and that key is derived from a Token and PIN the buyer is shown
// once: 5chan's counterpart of the Token and PIN a 4chan Pass comes with. Whoever has them has the pass, so they
// authorize any device, and nothing else (no wallet, no account backup) is needed to move a pass.
import { isAddress, isHash, keccak256, toHex, type Address, type Hex } from 'viem';

export interface PassCode {
  token: string;
  pin: string;
}

// Crockford base32: no I, L, O or U, so a code read aloud or copied by hand has no look-alike characters.
const TOKEN_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TOKEN_LENGTH = 20;
const PIN_LENGTH = 6;
const TOKEN_PATTERN = new RegExp(`^[${TOKEN_ALPHABET}]{${TOKEN_LENGTH}}$`);
const PIN_PATTERN = new RegExp(`^[0-9]{${PIN_LENGTH}}$`);
const STORAGE_KEY_PREFIX = '5chan-pass-code:';
const PAYMENT_STORAGE_KEY_PREFIX = '5chan-pass-payment:';
const UNPAID_STORAGE_KEY_PREFIX = '5chan-pass-unpaid-code:';

/** A new random Token (100 bits) and PIN (6 digits). */
export const generatePassCode = (): PassCode => {
  // 256 is a multiple of 32, so the low five bits of a random byte pick a character without bias.
  const token = Array.from(crypto.getRandomValues(new Uint8Array(TOKEN_LENGTH)), (byte) => TOKEN_ALPHABET[byte & 31]).join('');
  let pin = '';
  while (pin.length < PIN_LENGTH) {
    // Bytes of 250 and up would favor the low digits, so they are drawn again.
    for (const byte of crypto.getRandomValues(new Uint8Array(PIN_LENGTH))) {
      if (byte < 250 && pin.length < PIN_LENGTH) pin += byte % 10;
    }
  }
  return { token, pin };
};

/**
 * What a person typed or pasted as a Token and PIN, or undefined when it cannot be one. A typed O is read as 0, and
 * I or L as 1, as Crockford base32 decodes them: no Token contains those letters.
 */
export const parsePassCode = (tokenInput: string, pinInput: string): PassCode | undefined => {
  const token = tokenInput.replace(/[\s-]/g, '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1');
  const pin = pinInput.replace(/[\s-]/g, '');
  return TOKEN_PATTERN.test(token) && PIN_PATTERN.test(pin) ? { token, pin } : undefined;
};

/** The private key of the wallet that holds the pass of this Token and PIN. Changing this derivation orphans every pass sold. */
export const getPassCodePrivateKey = ({ token, pin }: PassCode): Hex => keccak256(toHex(`5chan-pass-code-v1:${token}:${pin}`));

const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

/** Calls `listener` when the stored Token and PIN change, in this tab or another. */
export const subscribeToPassStorage = (listener: () => void): (() => void) => {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
};

const readStorage = (key: string): string => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch {
    // Storage can be blocked; the device is then simply not authorized.
    return '';
  }
};

/** The stored text of an account's Token and PIN: a string, so useSyncExternalStore can compare it. */
export const readStoredPassCode = (accountId: string | undefined): string => (accountId ? readStorage(STORAGE_KEY_PREFIX + accountId) : '');

export const parseStoredPassCode = (stored: string): PassCode | undefined => {
  const [token, pin] = stored.split(':');
  return parsePassCode(token ?? '', pin ?? '');
};

/** The Token and PIN this device is authorized with, kept per account next to the account's own data. */
export const getStoredPassCode = (accountId: string | undefined): PassCode | undefined => parseStoredPassCode(readStoredPassCode(accountId));

export const storePassCode = (accountId: string, { token, pin }: PassCode): void => {
  localStorage.setItem(STORAGE_KEY_PREFIX + accountId, `${token}:${pin}`);
  notify();
};

export const removeStoredPassCode = (accountId: string): void => {
  localStorage.removeItem(STORAGE_KEY_PREFIX + accountId);
  notify();
};

/** The stored text of the Token and PIN made for a first payment. They authorize nothing until it is confirmed. */
export const readUnpaidPassCode = (accountId: string | undefined): string => (accountId ? readStorage(UNPAID_STORAGE_KEY_PREFIX + accountId) : '');

export const storeUnpaidPassCode = (accountId: string, { token, pin }: PassCode): void => {
  localStorage.setItem(UNPAID_STORAGE_KEY_PREFIX + accountId, `${token}:${pin}`);
  notify();
};

export const removeUnpaidPassCode = (accountId: string): void => {
  localStorage.removeItem(UNPAID_STORAGE_KEY_PREFIX + accountId);
  notify();
};

/** A payment the wallet has sent and nothing has confirmed yet. */
export interface PassPayment {
  hash: Hex;
  /** Who the pass is issued to. */
  holder: Address;
  /** When the holder's pass expired just before the payment, in unix seconds; 0 without a pass. A later expiry means that the payment landed. */
  expiryBefore: number;
  /** The buyer said that it will never be included. Kept, because it can still land before they pay again. */
  isGivenUp?: boolean;
}

interface PaymentTarget {
  chain: { id: number };
  address: Address;
}

// Per contract as well as per account: a hash of one chain is never confirmed on another.
const getPaymentKey = ({ chain, address }: PaymentTarget, accountId: string) => `${PAYMENT_STORAGE_KEY_PREFIX}${chain.id}:${address}:${accountId}`;

export const readPassPayment = (deployment: PaymentTarget | undefined, accountId: string | undefined): string =>
  deployment && accountId ? readStorage(getPaymentKey(deployment, accountId)) : '';

export const parsePassPayment = (stored: string): PassPayment | undefined => {
  const [hash, holder, expiryBefore, givenUp] = stored.split(':');
  return hash && holder && expiryBefore && isHash(hash) && isAddress(holder) && /^\d+$/.test(expiryBefore)
    ? { hash, holder, expiryBefore: Number(expiryBefore), ...(givenUp && { isGivenUp: true }) }
    : undefined;
};

export const storePassPayment = (deployment: PaymentTarget, accountId: string, { hash, holder, expiryBefore, isGivenUp }: PassPayment): void => {
  localStorage.setItem(getPaymentKey(deployment, accountId), `${hash}:${holder}:${expiryBefore}${isGivenUp ? ':given-up' : ''}`);
  notify();
};

/** Kept under a payment's key it is not read as a payment, and it is longer than the record of any. */
const PAYMENT_PLACEHOLDER = ' '.repeat(160);

/** Throws when a payment could not be recorded, which has to be known before the wallet sends one. */
export const assertPassPaymentCanBeStored = (deployment: PaymentTarget, accountId: string): void => {
  const key = getPaymentKey(deployment, accountId);
  // A payment that was given up on, or the note below, is written over, and the new record is no longer than that.
  if (localStorage.getItem(key)) return;
  localStorage.setItem(key, PAYMENT_PLACEHOLDER);
  localStorage.removeItem(key);
};

/**
 * Notes that the wallet is asked to pay, until it answers. A payment it sends after the page was closed leaves no
 * other sign that the unpaid Token and PIN can be paid ones. Returns whether this made the note: an earlier request
 * can still be unanswered, and its note is not this one's to remove.
 */
export const notePassPaymentAsked = (deployment: PaymentTarget, accountId: string): boolean => {
  const key = getPaymentKey(deployment, accountId);
  if (localStorage.getItem(key)) return false;
  localStorage.setItem(key, PAYMENT_PLACEHOLDER);
  return true;
};

/**
 * Runs `ask`, which settles once the wallet has answered, unless another tab is asking the wallet to pay for this
 * account: then `onWait` is called, and this resolves once that tab has its answer. A payment is only recorded once
 * the wallet has sent it, so until then nothing else tells a second tab that the wallet is already asking. A tab
 * whose wallet never answers holds the lock until it is closed or reloaded. A browser without Web Locks asks
 * unguarded.
 */
export const withPassPaymentLock = async (deployment: PaymentTarget, accountId: string, ask: () => Promise<void>, onWait: () => void): Promise<void> => {
  const locks: LockManager | undefined = navigator.locks;
  if (!locks) return ask();
  const name = getPaymentKey(deployment, accountId);
  const isAsking: boolean = await locks.request(name, { ifAvailable: true }, async (lock) => {
    if (lock) await ask();
    return lock !== null;
  });
  if (isAsking) return;
  onWait();
  await locks.request(name, () => {});
};

/** Forgets the payment with this hash, or without one the note that the wallet was asked. A payment that another tab sent meanwhile stays. */
export const removePassPayment = (deployment: PaymentTarget, accountId: string, hash: Hex | undefined): void => {
  if (parsePassPayment(readPassPayment(deployment, accountId))?.hash !== hash) return;
  localStorage.removeItem(getPaymentKey(deployment, accountId));
  notify();
};

const getPaymentKeys = (accountId: string): string[] => {
  try {
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index) ?? '');
    return keys.filter((key) => key.startsWith(PAYMENT_STORAGE_KEY_PREFIX) && key.endsWith(`:${accountId}`));
  } catch {
    return [];
  }
};

/**
 * The stored text of the Tokens and PINs that an account can have a pass on: the device's own, and the ones kept as
 * unpaid once the wallet was asked for a payment, or next to the device's own, because a login can have stored over
 * paid ones.
 */
export const readPassCodesInUse = (accountId: string): string[] => {
  const stored = readStoredPassCode(accountId);
  const unpaid = stored || getPaymentKeys(accountId).length > 0 ? readUnpaidPassCode(accountId) : '';
  return [...new Set([stored, unpaid])].filter(Boolean);
};

/**
 * Forgets the Tokens and PINs of a deleted account that its user was told to save (`shown`, their stored text), and
 * its payments. Others stored since can be paid ones that nobody has seen: they stay, with the payments.
 */
export const forgetPassCodes = (accountId: string, shown: string[]): void => {
  if (shown.includes(readStoredPassCode(accountId))) removeStoredPassCode(accountId);
  if (shown.includes(readUnpaidPassCode(accountId))) removeUnpaidPassCode(accountId);
  if (readPassCodesInUse(accountId).length > 0) return;
  getPaymentKeys(accountId).forEach((key) => localStorage.removeItem(key));
};
