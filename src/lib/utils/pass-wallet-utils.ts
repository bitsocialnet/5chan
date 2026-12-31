import { isAccountEthWallet, type Account } from '@bitsocial/bitsocial-react-hooks';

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
