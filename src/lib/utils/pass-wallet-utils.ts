import { isAccountEthWallet, type Account } from '@bitsocial/bitsocial-react-hooks';
import { getWalletMessageToSign } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';

export interface PassWallet {
  address: string;
  timestamp: number;
  signature: { signature: string; type: 'eip191' };
}

export const isEthWalletAddress = (value: string): boolean => /^0x[0-9a-fA-F]{40}$/.test(value);

/**
 * The text a wallet signs to prove it belongs to this device, as BSIP-22 specifies it: it names the device's key
 * address (`signer.address`, never `author.address`) and the wallet itself, so there is nothing to sign until the
 * wallet address is entered. Empty until then, and for a signer address that is not a key address, which only
 * hand-edited raw data can produce.
 */
export const getPassWalletMessage = (authorPublicKey: string | undefined, walletAddress: string, timestamp: number): string => {
  if (!authorPublicKey || !isEthWalletAddress(walletAddress)) return '';
  try {
    return getWalletMessageToSign(authorPublicKey, walletAddress, timestamp);
  } catch {
    return '';
  }
};

/**
 * The wallet a 5chan Pass login put on this device, or undefined when the device only has the wallet
 * derived from its own key, which is there from the start and is not a login.
 */
export const getPassLoginWalletAddress = async (account?: Account): Promise<string | undefined> => {
  const walletAddress = account?.author?.wallets?.eth?.address;
  // Raw data edits and imported backups are saved unchecked, so the address may not be a string.
  if (!account || typeof walletAddress !== 'string' || !walletAddress) return undefined;
  return (await isAccountEthWallet(account)) ? undefined : walletAddress;
};

interface BrowserWallet {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

export class PassLoginWalletMissingError extends Error {}
export class PassLoginRejectedError extends Error {}

const toUtf8Hex = (text: string) => `0x${Array.from(new TextEncoder().encode(text), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;

/**
 * Ask the browser wallet for its address and for the BSIP-22 proof, in one go: what the login form otherwise has
 * the user copy to a signing tool and paste back. Plain EIP-1193 calls, so the login page does not load a wallet
 * library. The caller still validates the proof before storing it.
 */
export const signPassLoginWithBrowserWallet = async (
  authorPublicKey: string,
  provider: BrowserWallet | undefined = (globalThis as { ethereum?: BrowserWallet }).ethereum,
): Promise<PassWallet> => {
  if (!provider) throw new PassLoginWalletMissingError('No browser wallet found');
  try {
    const [address] = (await provider.request({ method: 'eth_requestAccounts' })) as string[];
    const timestamp = Math.floor(Date.now() / 1000);
    const message = getPassWalletMessage(authorPublicKey, address ?? '', timestamp);
    if (!message) throw new Error('The browser wallet returned no usable address');
    const signature = (await provider.request({ method: 'personal_sign', params: [toUtf8Hex(message), address] })) as string;
    return { address, timestamp, signature: { signature, type: 'eip191' } };
  } catch (error) {
    // EIP-1193 code 4001: the user closed the wallet's prompt.
    if ((error as { code?: unknown } | undefined)?.code === 4001) throw new PassLoginRejectedError('Cancelled in the wallet');
    throw error;
  }
};
