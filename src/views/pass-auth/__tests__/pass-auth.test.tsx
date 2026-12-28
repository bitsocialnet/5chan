import * as React from 'react';
import { verifyAuthorWallet } from '@bitsocial/bitsocial-react-hooks/author-wallet-proof';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { privateKeyToAccount } from 'viem/accounts';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountVoteSigner } from '../../../lib/directory-vote-signer';
import { getPassCodePrivateKey, getStoredPassCode, storePassCode } from '../../../lib/pass-code';
import PassAuth from '../pass-auth';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

// 31 zero bytes then 0x01: the secp256k1 private key `1`, whose Ethereum address is well known.
const PRIVATE_KEY_ONE_BASE64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const BUILT_IN_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
// The key address of the BSIP-22 test vector (BSIPs assets/bsip-22/wallet-proof-vectors.json).
const KEY_ADDRESS = '12D3KooWK99VoVxNE7XzyBwXEzW7xhK7Gpv85r9F3V3fyKSUKPH5';
const PASS_CODE = { token: '0123456789ABCDEFGHJK', pin: '482913' };
const PASS_ADDRESS = privateKeyToAccount(getPassCodePrivateKey(PASS_CODE)).address;
const OUTSIDE_WALLET_ADDRESS = '0x5050A4F4b3f9338C3472dcC01A87C76A144b3c9c';

const hookMocks = vi.hoisted(() => ({
  getAccountEthWallet: vi.fn(),
  isAccountEthWallet: vi.fn(),
  setAccount: vi.fn(),
  useAccount: vi.fn(),
  validateEthWallet: vi.fn(),
}));

// Account writes and the async validator are mocked; the message is the real BSIP-22 code, from its own entry point.
vi.mock('@bitsocial/bitsocial-react-hooks', () => hookMocks);
vi.mock('react-i18next', () => ({
  Trans: ({ i18nKey }: { i18nKey: string }) => <span>{i18nKey}</span>,
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, options?: { address?: string }) => (options?.address ? `${key}:${options.address}` : key),
  }),
}));
const passExpiryMock = vi.hoisted(() => ({ usePassExpiry: vi.fn() }));
vi.mock('../../../hooks/use-pass-expiry', () => passExpiryMock);
const contractMocks = vi.hoisted(() => ({ PASS_DEPLOYMENT: { address: '0xpass' } as { address: string } | undefined, readPassExpiry: vi.fn() }));
vi.mock('../../../lib/pass-contract', () => contractMocks);

const builtInWallet = { address: BUILT_IN_ADDRESS, timestamp: 1, signature: { signature: '0xbuiltin', type: 'eip191' } };
const deviceAccount = {
  id: 'device',
  ethWalletDerivation: 'legacy',
  signerSeedExposed: true,
  author: { address: 'name.bso', wallets: { eth: builtInWallet } },
  signer: { privateKey: PRIVATE_KEY_ONE_BASE64, address: KEY_ADDRESS },
};
const outsideWalletAccount = {
  ...deviceAccount,
  author: { ...deviceAccount.author, wallets: { eth: { address: OUTSIDE_WALLET_ADDRESS, timestamp: 2, signature: { signature: '0xoutside', type: 'eip191' } } } },
};

let root: Root;
let container: HTMLDivElement;

const render = () =>
  act(async () => {
    root.render(
      <MemoryRouter>
        <PassAuth />
      </MemoryRouter>,
    );
  });

const setInputValue = (selector: string, value: string) => {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  act(() => {
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const submitCode = async (token: string, pin: string) => {
  setInputValue('#pass-auth-token', token);
  setInputValue('#pass-auth-pin', pin);
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

const getButton = (label: string) => [...container.querySelectorAll('button')].find((button) => button.textContent === label);

describe('PassAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    hookMocks.useAccount.mockReturnValue(deviceAccount);
    hookMocks.isAccountEthWallet.mockImplementation(async (account) => account.author.wallets.eth.address === BUILT_IN_ADDRESS);
    hookMocks.getAccountEthWallet.mockResolvedValue(builtInWallet);
    hookMocks.validateEthWallet.mockResolvedValue(undefined);
    hookMocks.setAccount.mockResolvedValue(undefined);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'unknown' });
    contractMocks.PASS_DEPLOYMENT = { address: '0xpass' };
    contractMocks.readPassExpiry.mockResolvedValue(1_900_000_000);
    window.scrollTo = vi.fn();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('asks for a Token and a PIN, the PIN hidden, on a device that has none', async () => {
    await render();
    expect(container.querySelector<HTMLInputElement>('#pass-auth-token')!.type).toBe('text');
    expect(container.querySelector<HTMLInputElement>('#pass-auth-pin')!.type).toBe('password');
    expect(container.textContent).not.toContain('pass_auth_success');
    // No pass is looked up for a device without a Token and PIN.
    expect(passExpiryMock.usePassExpiry.mock.lastCall![1]).toBeUndefined();
    expect(hookMocks.isAccountEthWallet).toHaveBeenCalledWith(deviceAccount);
  });

  it('keeps the login field focused when only the account karma changes', async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>('#pass-auth-token')!;
    input.focus();
    hookMocks.useAccount.mockReturnValue({ ...deviceAccount, karmaByCommunity: { 'one.bso': { postScore: 1 } } });
    await render();

    expect(document.activeElement).toBe(input);
    expect(hookMocks.isAccountEthWallet).toHaveBeenCalledTimes(1);
  });

  it('does not offer a login or mutate the account if the wallet check fails', async () => {
    hookMocks.isAccountEthWallet.mockRejectedValueOnce(new Error('invalid signer'));
    await render();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('error');
    expect(container.querySelector('form')).toBeNull();
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
  });

  it('ignores a late login check after switching accounts', async () => {
    let finish!: (builtIn: boolean) => void;
    hookMocks.useAccount.mockReturnValue(outsideWalletAccount);
    hookMocks.isAccountEthWallet.mockReturnValueOnce(
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
    );
    await render();
    expect(container.querySelector('form')).toBeNull();
    hookMocks.useAccount.mockReturnValue(deviceAccount);
    await render();
    await act(async () => finish(false));
    expect(container.querySelector('form')).not.toBeNull();
    expect(container.textContent).not.toContain(OUTSIDE_WALLET_ADDRESS);
  });

  it('rejects something that cannot be a Token and PIN without asking the contract', async () => {
    await render();
    await submitCode('not-a-token', '12');
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_code_invalid');
    expect(contractMocks.readPassExpiry).not.toHaveBeenCalled();
    expect(getStoredPassCode('device')).toBeUndefined();
  });

  it('does not log in with a Token and PIN whose wallet was never issued a pass', async () => {
    contractMocks.readPassExpiry.mockResolvedValue(undefined);
    await render();
    await submitCode(PASS_CODE.token, PASS_CODE.pin);
    expect(contractMocks.readPassExpiry).toHaveBeenCalledWith(contractMocks.PASS_DEPLOYMENT, PASS_ADDRESS);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_code_no_pass');
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
    expect(getStoredPassCode('device')).toBeUndefined();
  });

  it('authorizes the device: keeps the Token and PIN and puts their wallet, with its proof, on the account', async () => {
    await render();
    // Typed in lower case with separators, as a person might.
    await submitCode('0123-4567-89ab-cdef-ghjk', ' 482913 ');
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
    const savedWallet = hookMocks.setAccount.mock.lastCall![0].author.wallets.eth;
    expect(savedWallet.address).toBe(PASS_ADDRESS);
    expect(savedWallet.signature.type).toBe('eip191');
    expect(verifyAuthorWallet(savedWallet, KEY_ADDRESS)).toEqual({ outcome: 'valid' });
    expect(hookMocks.validateEthWallet).toHaveBeenCalledWith(savedWallet, KEY_ADDRESS);
    // The pass of the Token and PIN's wallet is what the page now reports on.
    expect(passExpiryMock.usePassExpiry.mock.lastCall![1]).toBe(PASS_ADDRESS);
    expect(container.textContent).toContain('pass_auth_success');
  });

  it('keeps the Token and PIN from before a login whose account cannot be saved', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    hookMocks.setAccount.mockRejectedValue(new Error('IndexedDB is busy'));
    passExpiryMock.usePassExpiry.mockImplementation((_deployment, address) => ({ status: address === PASS_ADDRESS ? 'valid' : 'none', expiresAt: 1_900_000_000 }));
    await render();
    await submitCode(PASS_CODE.token, PASS_CODE.pin);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('error');
    expect(container.textContent).not.toContain('pass_auth_success');
    expect(container.querySelector('form')).not.toBeNull();
    expect(getStoredPassCode('device')).toBeUndefined();
    // Votes stay with the wallet that posts still carry.
    expect(getAccountVoteSigner(deviceAccount as never)?.address).toBe(BUILT_IN_ADDRESS);

    const previousCode = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
    await act(async () => storePassCode('device', previousCode));
    await submitCode(PASS_CODE.token, PASS_CODE.pin);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('error');
    expect(getStoredPassCode('device')).toEqual(previousCode);
    consoleError.mockRestore();
  });

  it('refuses the login, and says so, when the device was authorized with another Token and PIN after the form was submitted', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    const paidCode = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
    let endExpiryRead!: (expiresAt: number) => void;
    contractMocks.readPassExpiry.mockReturnValue(new Promise<number>((resolve) => (endExpiryRead = resolve)));
    passExpiryMock.usePassExpiry.mockImplementation((_deployment, address) => ({ status: address ? 'valid' : 'none', expiresAt: 1_900_000_000 }));
    await render();
    await submitCode(PASS_CODE.token, PASS_CODE.pin);
    // A payment made on this device is confirmed while the login is still reading the contract.
    await act(async () => storePassCode('device', paidCode));
    await act(async () => endExpiryRead(1_900_000_000));
    await vi.waitFor(() => expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_replaced'));
    expect(getStoredPassCode('device')).toEqual(paidCode);
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
    // The device is authorized, but not by what was typed.
    expect(container.textContent).toContain(paidCode.token);
    expect(container.textContent).not.toContain('pass_auth_success');
    consoleError.mockRestore();
  });

  it('shows an authorized device its pass and its Token and PIN', async () => {
    storePassCode('device', PASS_CODE);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'valid', expiresAt: 1_900_000_000 });
    await render();
    expect(container.textContent).toContain('pass_auth_success');
    expect(container.textContent).toContain('pass_auth_device_pass');
    expect(container.textContent).toContain(PASS_CODE.token);
    expect(container.textContent).toContain(PASS_CODE.pin);
    expect(container.querySelector('form')).toBeNull();

    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'expired', expiresAt: 1_600_000_000 });
    await render();
    expect(container.textContent).toContain('pass_buy_status_expired');
    expect(container.textContent).not.toContain('pass_auth_success');
  });

  it('shows the Token and PIN, and a logout, while their pass is still being looked up', async () => {
    storePassCode('device', PASS_CODE);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'loading' });
    await render();
    expect(container.textContent).toContain(PASS_CODE.token);
    expect(getButton('log_out')).toBeDefined();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).not.toContain('pass_auth_success');
  });

  it('still asks for a Token and PIN when the stored ones hold no pass', async () => {
    storePassCode('device', PASS_CODE);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'none' });
    await render();
    expect(container.querySelector('form')).not.toBeNull();
    expect(container.textContent).not.toContain('pass_auth_success');

    // Their wallet still signs the device's votes, so there is a way out.
    await act(async () => getButton('log_out')!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_logout_warning');
    expect(container.textContent).toContain(PASS_CODE.token);
    await act(async () => getButton('log_out')!.click());
    expect(getStoredPassCode('device')).toBeUndefined();
    expect(hookMocks.setAccount.mock.lastCall![0].author.wallets.eth).toEqual(builtInWallet);
  });

  it('shows the pass of a login with the stored Token and PIN again, whose pass could not be seen when the page was opened', async () => {
    const actual = await vi.importActual<typeof import('../../../hooks/use-pass-expiry')>('../../../hooks/use-pass-expiry');
    passExpiryMock.usePassExpiry.mockImplementation(actual.usePassExpiry);
    storePassCode('device', PASS_CODE);
    // A node a block behind does not know the pass yet.
    contractMocks.readPassExpiry.mockResolvedValueOnce(undefined);
    await render();
    expect(container.querySelector('form')).not.toBeNull();

    await submitCode(PASS_CODE.token, PASS_CODE.pin);
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('pass_auth_success');
  });

  it('warns before a logout, then removes the Token and PIN and puts the device wallet back', async () => {
    storePassCode('device', PASS_CODE);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'valid', expiresAt: 1_900_000_000 });
    await render();
    await act(async () => getButton('log_out')!.click());
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_logout_warning');
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
    expect(hookMocks.setAccount).not.toHaveBeenCalled();

    await act(async () => getButton('log_out')!.click());
    expect(getStoredPassCode('device')).toBeUndefined();
    expect(hookMocks.setAccount.mock.lastCall![0].author.wallets.eth).toEqual(builtInWallet);
    expect(container.querySelector('form')).not.toBeNull();
  });

  it('warns again when another tab replaced the Token and PIN after the first warning', async () => {
    const newerCode = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
    storePassCode('device', PASS_CODE);
    await render();
    await act(async () => getButton('log_out')!.click());
    await act(async () => storePassCode('device', newerCode));
    expect(container.querySelector('[role="alert"]')).toBeNull();

    await act(async () => getButton('log_out')!.click());
    expect(getStoredPassCode('device')).toEqual(newerCode);
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_logout_warning');

    await act(async () => getButton('log_out')!.click());
    expect(getStoredPassCode('device')).toBeUndefined();
  });

  it('shows the Token and PIN of a payment that is confirmed during a logout from other ones, and removes nothing', async () => {
    const paidCode = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
    storePassCode('device', PASS_CODE);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'valid', expiresAt: 1_900_000_000 });
    await render();
    await act(async () => getButton('log_out')!.click());
    hookMocks.getAccountEthWallet.mockImplementationOnce(async () => {
      storePassCode('device', paidCode);
      return builtInWallet;
    });
    await act(async () => getButton('log_out')!.click());
    expect(getStoredPassCode('device')).toEqual(paidCode);
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
    expect(container.textContent).toContain(paidCode.token);
    // They were not what the logout was confirmed for, so another one warns first.
    expect(container.querySelector('[role="alert"]')).toBeNull();
    await act(async () => getButton('log_out')!.click());
    expect(getStoredPassCode('device')).toEqual(paidCode);
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_logout_warning');
  });

  it('lets a device logged in with an outside wallet, from before Tokens, log out in one click', async () => {
    hookMocks.useAccount.mockReturnValue(outsideWalletAccount);
    await render();
    expect(container.textContent).toContain(`pass_auth_logged_in:${OUTSIDE_WALLET_ADDRESS}`);
    await act(async () => getButton('log_out')!.click());
    expect(hookMocks.getAccountEthWallet).toHaveBeenCalledWith(outsideWalletAccount);
    expect(hookMocks.setAccount.mock.lastCall![0].author.wallets.eth).toEqual(builtInWallet);
  });

  it('says the pass is not on sale instead of asking for a Token and PIN nobody can have, and still logs an outside wallet out', async () => {
    contractMocks.PASS_DEPLOYMENT = undefined;
    hookMocks.useAccount.mockReturnValue(outsideWalletAccount);
    await render();
    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('pass_auth_not_on_sale');
    expect(container.textContent).not.toContain('pass_auth_lost');

    await act(async () => getButton('log_out')!.click());
    expect(hookMocks.setAccount.mock.lastCall![0].author.wallets.eth).toEqual(builtInWallet);
  });
});
