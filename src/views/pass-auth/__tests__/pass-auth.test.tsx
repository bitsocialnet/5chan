import * as React from 'react';
import { createRoot, Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PassAuth from '../pass-auth';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

// 31 zero bytes then 0x01: the secp256k1 private key `1`, whose Ethereum address is well known.
const PRIVATE_KEY_ONE_BASE64 = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=';
const BUILT_IN_ADDRESS = '0x7E5F4552091A69125d5DfCb7b8C2659029395Bdf';
// The BSIP-22 test vector (BSIPs assets/bsip-22/wallet-proof-vectors.json). Test keys only.
const KEY_ADDRESS = '12D3KooWK99VoVxNE7XzyBwXEzW7xhK7Gpv85r9F3V3fyKSUKPH5';
const PASS_WALLET_ADDRESS = '0x5050A4F4b3f9338C3472dcC01A87C76A144b3c9c';
const PASS_TIMESTAMP = 1790000000;
const PASS_SIGNATURE = '0xfc705f790e2744d8acbec610783ce999e253392b9699cef1c20b338648a5aa132b8e6f5f836d314ad173ec97bb453d8a2df2fd1207ced2263f5701bdad17f0e31c';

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
vi.mock('../../../components/home-logo', () => ({ default: () => null }));
const passExpiryMock = vi.hoisted(() => ({ usePassExpiry: vi.fn() }));
vi.mock('../../../hooks/use-pass-expiry', () => passExpiryMock);

const builtInWallet = { address: BUILT_IN_ADDRESS, timestamp: 1, signature: { signature: '0xbuiltin', type: 'eip191' } };
const deviceAccount = {
  id: 'device',
  ethWalletDerivation: 'legacy',
  signerSeedExposed: true,
  author: { address: 'name.bso', wallets: { eth: builtInWallet } },
  signer: { privateKey: PRIVATE_KEY_ONE_BASE64, address: KEY_ADDRESS },
};
const createLoggedInAccount = (signature: string) => ({
  ...deviceAccount,
  author: { ...deviceAccount.author, wallets: { eth: { address: PASS_WALLET_ADDRESS, timestamp: PASS_TIMESTAMP, signature: { signature, type: 'eip191' } } } },
});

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

const getMessage = () => container.querySelector<HTMLTextAreaElement>('#pass-auth-message')?.value;

const setInputValue = (selector: string, value: string) => {
  const input = container.querySelector<HTMLInputElement>(selector)!;
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

const submit = async () => {
  await act(async () => {
    container.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
};

const clickButton = async (label: string) => {
  await act(async () => {
    Array.from(container.querySelectorAll('button'))
      .find((button) => button.textContent === label)!
      .click();
  });
};

describe('PassAuth', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    hookMocks.useAccount.mockReturnValue(deviceAccount);
    hookMocks.isAccountEthWallet.mockImplementation(async (account) => account.author.wallets.eth.address === BUILT_IN_ADDRESS);
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'unknown' });
    hookMocks.setAccount.mockResolvedValue(undefined);
    hookMocks.validateEthWallet.mockResolvedValue(undefined);
    hookMocks.getAccountEthWallet.mockResolvedValue(builtInWallet);
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows the BSIP-22 message to sign once a wallet address is entered, while only the device wallet is present', async () => {
    await render();

    expect(hookMocks.isAccountEthWallet).toHaveBeenCalledWith(deviceAccount);
    expect(container.querySelector('form')).not.toBeNull();
    expect(container.textContent).not.toContain('pass_auth_logged_in');
    expect(getMessage()).toBe('');

    act(() => setInputValue('#pass-auth-wallet', ` ${PASS_WALLET_ADDRESS} `));

    // Signed over the key address, not author.address, and the wallet address in lowercase.
    expect(getMessage()).toMatch(
      new RegExp(
        `^\\{"domainSeparator":"bitsocial-author-wallet","authorPublicKey":"${KEY_ADDRESS}","walletAddress":"${PASS_WALLET_ADDRESS.toLowerCase()}","timestamp":\\d+\\}$`,
      ),
    );
  });

  it('keeps the login field focused when only the account karma changes', async () => {
    await render();
    const input = container.querySelector<HTMLInputElement>('#pass-auth-wallet')!;
    input.focus();
    hookMocks.useAccount.mockReturnValue({ ...deviceAccount, karmaByCommunity: { 'one.bso': { postScore: 1 } } });
    await render();

    expect(document.activeElement).toBe(input);
    expect(hookMocks.isAccountEthWallet).toHaveBeenCalledTimes(1);
  });

  it('rejects something that is not a wallet address before checking the signature', async () => {
    await render();
    act(() => setInputValue('#pass-auth-wallet', 'vitalik.bso'));
    act(() => setInputValue('#pass-auth-signature', '0xsig'));

    await submit();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_invalid_address');
    expect(hookMocks.validateEthWallet).not.toHaveBeenCalled();
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
  });

  it('does not log in with a signature that does not match the wallet', async () => {
    hookMocks.validateEthWallet.mockRejectedValue(new Error('validateEthWallet invalid wallet: signature does not recover the wallet address'));
    await render();
    act(() => setInputValue('#pass-auth-wallet', PASS_WALLET_ADDRESS));
    act(() => setInputValue('#pass-auth-signature', '0xwrong'));

    await submit();

    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_invalid_signature');
    expect(hookMocks.setAccount).not.toHaveBeenCalled();
  });

  it('stores the wallet with its proof once the signature checks out against the key address', async () => {
    await render();
    act(() => setInputValue('#pass-auth-wallet', ` ${PASS_WALLET_ADDRESS} `));
    act(() => setInputValue('#pass-auth-signature', '0xsig'));
    const timestamp = (JSON.parse(getMessage()!) as { timestamp: number }).timestamp;

    await submit();

    const wallet = { address: PASS_WALLET_ADDRESS, timestamp, signature: { signature: '0xsig', type: 'eip191' } };
    expect(hookMocks.validateEthWallet).toHaveBeenCalledWith(wallet, KEY_ADDRESS);
    expect(hookMocks.setAccount).toHaveBeenCalledWith({ ...deviceAccount, author: { ...deviceAccount.author, wallets: { eth: wallet } } });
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
    hookMocks.useAccount.mockReturnValue(createLoggedInAccount(PASS_SIGNATURE));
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
    expect(container.textContent).not.toContain(PASS_WALLET_ADDRESS);
  });

  describe('with a browser wallet', () => {
    const request = vi.fn();

    beforeEach(() => {
      request.mockReset();
      (globalThis as { ethereum?: unknown }).ethereum = { request };
    });

    afterEach(() => {
      delete (globalThis as { ethereum?: unknown }).ethereum;
    });

    it('logs in from one button: the wallet gives its address and signs the BSIP-22 message', async () => {
      request.mockImplementation(async ({ method }: { method: string }) => (method === 'eth_requestAccounts' ? [PASS_WALLET_ADDRESS] : PASS_SIGNATURE));
      await render();

      await clickButton('pass_auth_connect_wallet');

      const [signedHex, signingAddress] = request.mock.calls.find(([call]) => call.method === 'personal_sign')![0].params as [string, string];
      const signed = JSON.parse(new TextDecoder().decode(Uint8Array.from(signedHex.slice(2).match(/../g)!, (byte) => parseInt(byte, 16))));
      expect(signingAddress).toBe(PASS_WALLET_ADDRESS);
      expect(signed).toMatchObject({ domainSeparator: 'bitsocial-author-wallet', authorPublicKey: KEY_ADDRESS, walletAddress: PASS_WALLET_ADDRESS.toLowerCase() });
      const wallet = { address: PASS_WALLET_ADDRESS, timestamp: signed.timestamp, signature: { signature: PASS_SIGNATURE, type: 'eip191' } };
      expect(hookMocks.validateEthWallet).toHaveBeenCalledWith(wallet, KEY_ADDRESS);
      expect(hookMocks.setAccount).toHaveBeenCalledWith({ ...deviceAccount, author: { ...deviceAccount.author, wallets: { eth: wallet } } });
    });

    it('says so when the signature is cancelled in the wallet, and stores nothing', async () => {
      request.mockImplementation(async ({ method }: { method: string }) => {
        if (method === 'eth_requestAccounts') return [PASS_WALLET_ADDRESS];
        throw Object.assign(new Error('User rejected the request.'), { code: 4001 });
      });
      await render();

      await clickButton('pass_auth_connect_wallet');

      expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_auth_rejected');
      expect(hookMocks.setAccount).not.toHaveBeenCalled();
    });
  });

  it('points to the manual form when the browser has no wallet', async () => {
    await render();

    await clickButton('pass_auth_connect_wallet');

    expect(container.querySelector('[role="alert"]')?.textContent).toBe('pass_buy_no_wallet');
    expect(container.querySelector('details form')).not.toBeNull();
  });

  it('says whether the logged in wallet holds a pass once the contract answers', async () => {
    hookMocks.useAccount.mockReturnValue(createLoggedInAccount(PASS_SIGNATURE));
    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'valid', expiresAt: 1_900_000_000 });
    await render();
    expect(passExpiryMock.usePassExpiry.mock.lastCall![1]).toBe(PASS_WALLET_ADDRESS);
    expect(container.textContent).toContain('pass_auth_pass_valid');

    passExpiryMock.usePassExpiry.mockReturnValue({ status: 'none' });
    await render();
    expect(container.textContent).toContain('pass_auth_pass_none');
    expect(container.textContent).not.toContain('pass_auth_success');
  });

  it('offers no login on a device whose own address holds a pass', () => {
    passExpiryMock.usePassExpiry.mockImplementation((_deployment: unknown, address?: string) =>
      address === BUILT_IN_ADDRESS ? { status: 'valid', expiresAt: 1_900_000_000 } : { status: 'unknown' },
    );
    render();
    expect(container.textContent).toContain('pass_auth_device_pass');
    expect(container.textContent).toContain('pass_auth_device_pass_no_login');
    expect(container.querySelector('button')).toBeNull();
    expect(container.querySelector('form')).toBeNull();
  });

  it('tells a wallet login without a pass that the device has its own, unused until logout', () => {
    hookMocks.useAccount.mockReturnValue(createLoggedInAccount(PASS_SIGNATURE));
    passExpiryMock.usePassExpiry.mockImplementation((_deployment: unknown, address?: string) =>
      address === BUILT_IN_ADDRESS ? { status: 'valid', expiresAt: 1_900_000_000 } : { status: 'none' },
    );
    render();
    expect(container.textContent).toContain('pass_auth_pass_none');
    expect(container.textContent).toContain('pass_auth_device_pass_unused');
    expect(container.textContent).toContain('log_out');
  });

  it('shows the logged in wallet, and logging out puts the device wallet back', async () => {
    const loggedInAccount = createLoggedInAccount(PASS_SIGNATURE);
    hookMocks.useAccount.mockReturnValue(loggedInAccount);
    await render();

    expect(container.querySelector('form')).toBeNull();
    expect(container.textContent).toContain('pass_auth_success');
    expect(container.textContent).toContain(`pass_auth_logged_in:${PASS_WALLET_ADDRESS}`);
    expect(container.textContent).not.toContain('pass_auth_pass_');

    await clickButton('log_out');

    expect(hookMocks.getAccountEthWallet).toHaveBeenCalledWith(loggedInAccount);
    expect(hookMocks.setAccount).toHaveBeenCalledWith({ ...loggedInAccount, author: { ...loggedInAccount.author, wallets: { eth: builtInWallet } } });
  });
});
