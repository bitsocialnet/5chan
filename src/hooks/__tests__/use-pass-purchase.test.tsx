// vitest.config.ts compiles the hook with the React Compiler, as the app build does: a value the compiler caches
// too long is invisible to a plain test.
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountVoteSigner } from '../../lib/directory-vote-signer';
import { getPassCodePrivateKey, getStoredPassCode, storePassCode, type PassCode } from '../../lib/pass-code';
import { PassPurchaseCancelledError, type PassDeployment, type purchasePass } from '../../lib/pass-contract';
import { usePassPurchase, type PassPurchaseState } from '../use-pass-purchase';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => Promise<void> }).act as (cb: () => void | Promise<void>) => Promise<void>;

type PurchaseOptions = Parameters<typeof purchasePass>[0];

const HASH = `0x${'ab'.repeat(32)}` as const;
const EXPIRES_AT = 2_000_000_000;
const PASS_CODE: PassCode = { token: '0123456789ABCDEFGHJK', pin: '482913' };
const BUILT_IN_ADDRESS = '0xdBfdca8C361C5C77B654feb98faa3F52Ec6732Ac';
const deployment: PassDeployment = { chain: sepolia, address: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', rpcUrls: ['http://rpc.invalid'] };
const addressOf = (passCode: PassCode) => privateKeyToAccount(getPassCodePrivateKey(passCode)).address;

// The accounts store of bitsocial-react-hooks, reduced to one account: a save replaces the account object.
const accountState = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  const state = {
    account: undefined as any,
    set: (account: unknown) => {
      state.account = account;
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return state;
});
const setAccount = vi.hoisted(() => vi.fn());
vi.mock('@bitsocial/bitsocial-react-hooks', async () => {
  const { useSyncExternalStore } = await import('react');
  return {
    useAccount: () => useSyncExternalStore(accountState.subscribe, () => accountState.account),
    setAccount,
    validateEthWallet: vi.fn(async () => {}),
    getAccountEthWallet: vi.fn(),
    isAccountEthWallet: vi.fn(),
  };
});
vi.mock('../../lib/bitsocial-internals/stores', () => ({ accountsStore: { getState: () => ({ accounts: { device: accountState.account } }) } }));
const contractMocks = vi.hoisted(() => ({ purchasePass: vi.fn(), readPassState: vi.fn() }));
vi.mock('../../lib/pass-contract', async (importActual) => ({ ...(await importActual<typeof import('../../lib/pass-contract')>()), ...contractMocks }));

let root: Root;
let state: PassPurchaseState;
/** Addresses that hold a pass on the stand-in contract. */
let holders: Set<string>;

const TestHook = () => {
  state = usePassPurchase(deployment);
  return null;
};

const mount = async () => {
  root = createRoot(document.createElement('div'));
  await act(async () => root.render(<TestHook />));
};

const paidHolders = () => contractMocks.purchasePass.mock.calls.map(([options]) => (options as PurchaseOptions).holder);

describe('usePassPurchase', () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    localStorage.clear();
    holders = new Set();
    (globalThis as { ethereum?: unknown }).ethereum = { request: vi.fn() };
    accountState.account = {
      id: 'device',
      // 31 zero bytes then 0x01: the secp256k1 private key `1`.
      signer: { privateKey: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAE=', address: '12D3KooWK99VoVxNE7XzyBwXEzW7xhK7Gpv85r9F3V3fyKSUKPH5' },
      author: { address: 'name.bso', wallets: { eth: { address: BUILT_IN_ADDRESS } } },
    };
    setAccount.mockImplementation(async (account: unknown) => accountState.set(account));
    contractMocks.readPassState.mockImplementation(async (_deployment: PassDeployment, holder?: Address) => ({
      plans: [{ id: 0, durationSeconds: 1, priceUsdCents: 1, quoteWei: BigInt(1) }],
      expiresAt: holder && holders.has(holder) ? EXPIRES_AT : undefined,
    }));
    contractMocks.purchasePass.mockImplementation(async ({ holder }: PurchaseOptions) => {
      holders.add(holder);
      return HASH;
    });
    await mount();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    vi.restoreAllMocks();
  });

  it('is tested as the React Compiler builds it', () => {
    expect(usePassPurchase.toString()).toMatch(/\$\[0\]/);
  });

  it('buys for the wallet of a new Token and PIN, which posts and votes carry afterwards', async () => {
    await act(() => state.buy(0));
    const passCode = getStoredPassCode('device')!;
    expect(paidHolders()).toEqual([addressOf(passCode)]);
    expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
    expect(state.pass?.expiresAt).toBe(EXPIRES_AT);
    expect(accountState.account.author.wallets.eth.address).toBe(addressOf(passCode));
    expect(getAccountVoteSigner(accountState.account)?.address).toBe(addressOf(passCode));
  });

  it('has the Token and PIN of a first purchase as soon as it lands, without a reload', async () => {
    expect(state.passCode).toBeUndefined();
    await act(() => state.buy(0));
    expect(state.passCode).toEqual(getStoredPassCode('device'));
    expect(state.passCode).toBeDefined();
  });

  it('takes one payment for a double click, and can take another once it is over', async () => {
    await act(async () => {
      await Promise.all([state.buy(0), state.buy(0)]);
    });
    expect(paidHolders()).toHaveLength(1);

    contractMocks.purchasePass.mockRejectedValueOnce(new Error('insufficient funds'));
    await act(() => state.buy(0));
    await act(() => state.buy(0));
    expect(paidHolders()).toHaveLength(3);
  });

  it('is pending from the click, while the account is still being prepared', async () => {
    let finish!: () => void;
    const preparing = new Promise<void>((resolve) => (finish = resolve));
    // Whatever runs before the wallet is asked, the form is already locked.
    setAccount.mockImplementationOnce(async (account: unknown) => {
      await preparing;
      accountState.set(account);
    });
    contractMocks.purchasePass.mockImplementationOnce(async () => {
      await preparing;
      return HASH;
    });
    let buying!: Promise<void>;
    await act(async () => {
      buying = state.buy(0);
    });
    expect(state.purchase).toEqual({ status: 'pending', step: 'connecting' });
    await act(async () => {
      finish();
      await buying;
    });
    expect(state.purchase.status).toBe('purchased');
  });

  it('shows a first Token and PIN before the payment, and switches the account to them only after it', async () => {
    let finish!: (hash: typeof HASH) => void;
    contractMocks.purchasePass.mockImplementationOnce(({ holder }: PurchaseOptions) => {
      holders.add(holder);
      return new Promise((resolve) => (finish = resolve));
    });
    const accountBefore = accountState.account;
    let buying!: Promise<void>;
    await act(async () => {
      buying = state.buy(0);
    });
    const passCode = state.passCode!;
    expect(paidHolders()).toEqual([addressOf(passCode)]);
    expect(accountState.account).toBe(accountBefore);
    expect(getAccountVoteSigner(accountState.account)?.address).toBe(BUILT_IN_ADDRESS);

    // A payment can take minutes: an edit made meanwhile must survive the switch.
    await act(async () => accountState.set({ ...accountBefore, subscriptions: ['music.bso'] }));
    await act(async () => {
      finish(HASH);
      await buying;
    });
    expect(state.passCode).toEqual(passCode);
    expect(accountState.account.subscriptions).toEqual(['music.bso']);
    expect(accountState.account.author.wallets.eth.address).toBe(addressOf(passCode));
    expect(getAccountVoteSigner(accountState.account)?.address).toBe(addressOf(passCode));
  });

  it('leaves the account as it was when nothing was paid, and reuses the unpaid Token and PIN', async () => {
    const accountBefore = accountState.account;
    contractMocks.purchasePass.mockRejectedValueOnce(Object.assign(new Error('User rejected the request'), { code: 4001 }));
    await act(() => state.buy(0));
    expect(accountState.account).toBe(accountBefore);
    expect(getAccountVoteSigner(accountState.account)?.address).toBe(BUILT_IN_ADDRESS);
    expect(getStoredPassCode('device')).toBeUndefined();
    // They hold nothing, so there is nothing to save.
    expect(state.passCode).toBeUndefined();

    await act(() => state.buy(0));
    const [first, second] = paidHolders();
    expect(second).toBe(first);
  });

  it('makes no Token and PIN without a browser wallet to pay with', async () => {
    delete (globalThis as { ethereum?: unknown }).ethereum;
    await act(() => state.buy(0));
    expect(state.purchase).toEqual({ status: 'no-wallet' });
    expect(localStorage.length).toBe(0);
    expect(setAccount).not.toHaveBeenCalled();
  });

  it('renews the pass of the Token and PIN the device already has', async () => {
    await act(async () => root.unmount());
    storePassCode('device', PASS_CODE);
    await mount();
    await act(() => state.buy(0));
    expect(paidHolders()).toEqual([addressOf(PASS_CODE)]);
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
  });

  it('tells a payment declined in the wallet from one that failed', async () => {
    contractMocks.purchasePass.mockRejectedValueOnce(Object.assign(new Error('User rejected the request'), { code: 4001 }));
    await act(() => state.buy(0));
    expect(state.purchase).toEqual({ status: 'rejected' });

    contractMocks.purchasePass.mockRejectedValueOnce(new PassPurchaseCancelledError(HASH));
    await act(() => state.buy(0));
    expect(state.purchase).toEqual({ status: 'rejected' });

    contractMocks.purchasePass.mockRejectedValueOnce(new Error('insufficient funds'));
    await act(() => state.buy(0));
    expect(state.purchase).toMatchObject({ status: 'failed', error: { message: 'insufficient funds' } });
  });
});
