// vitest.config.ts compiles the hook with the React Compiler, as the app build does: a value the compiler caches
// too long is invisible to a plain test.
import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import type { Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getAccountVoteSigner } from '../../lib/directory-vote-signer';
import {
  getPassCodePrivateKey,
  getStoredPassCode,
  parsePassPayment,
  parseStoredPassCode,
  readPassCodesInUse,
  readPassPayment,
  readUnpaidPassCode,
  removeStoredPassCode,
  storePassCode,
  storePassPayment,
  type PassCode,
  type PassPayment,
} from '../../lib/pass-code';
import { PassPurchaseCancelledError, PassPurchaseRevertedError, type PassDeployment, type purchasePass } from '../../lib/pass-contract';
import { authorizePaidPass, authorizePassCode, logOutOfPass, PassCodeReplacedError } from '../../lib/posting-pass';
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
const contractMocks = vi.hoisted(() => ({
  purchasePass: vi.fn(),
  confirmPassPurchase: vi.fn(),
  hasPassPaymentLanded: vi.fn(),
  readPassState: vi.fn(),
  readPassExpiry: vi.fn(),
}));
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

/** Makes each account save wait for the test to end it, as two tabs that save at once would see them. */
const holdSaves = () => {
  const saves: { succeed: () => void; fail: () => void }[] = [];
  setAccount.mockImplementation(
    (account: unknown) =>
      new Promise<void>((resolve, reject) =>
        saves.push({
          succeed: () => resolve(accountState.set(account)),
          fail: () => reject(new Error('IndexedDB is busy')),
        }),
      ),
  );
  return saves;
};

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
    contractMocks.readPassExpiry.mockImplementation(async (_deployment: PassDeployment, holder: Address) => (holders.has(holder) ? EXPIRES_AT : undefined));
    contractMocks.hasPassPaymentLanded.mockImplementation(async ({ holder, expiryBefore }: PassPayment) => (holders.has(holder) ? EXPIRES_AT : 0) > expiryBefore);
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

  it('follows the stored Token and PIN while the account stays the same', async () => {
    await act(async () => storePassCode('device', PASS_CODE));
    expect(state.passCode).toEqual(PASS_CODE);
    expect(state.holder).toBe(addressOf(PASS_CODE));
    await act(async () => removeStoredPassCode('device'));
    expect(state.passCode).toBeUndefined();
    expect(state.holder).toBe(BUILT_IN_ADDRESS);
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

  it('asks for no payment when the Token and PIN cannot be kept, and can try again', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
      throw new Error('The quota has been exceeded');
    });
    await act(() => state.buy(0));
    expect(state.purchase).toMatchObject({ status: 'failed', error: { message: 'The quota has been exceeded' } });
    expect(paidHolders()).toEqual([]);

    await act(() => state.buy(0));
    expect(state.purchase.status).toBe('purchased');
  });

  it('asks for no payment when a sent payment could not be recorded, and can try again', async () => {
    // A renewal: the Token and PIN are already stored, so nothing else is written before the wallet is asked.
    await act(async () => storePassCode('device', PASS_CODE));
    const setItem = Storage.prototype.setItem;
    const fullStorage = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
      if (key.startsWith('5chan-pass-payment:')) throw new Error('The quota has been exceeded');
      setItem.call(this, key, value);
    });
    await act(() => state.buy(0));
    expect(paidHolders()).toEqual([]);
    expect(state.purchase).toMatchObject({ status: 'failed', error: { message: 'The quota has been exceeded' } });

    fullStorage.mockRestore();
    contractMocks.purchasePass.mockRejectedValueOnce(Object.assign(new Error('User rejected the request'), { code: 4001 }));
    await act(() => state.buy(0));
    expect(state.purchase).toEqual({ status: 'rejected' });
    // Trying the storage out leaves no record of a payment behind. Read by index: Object.keys(localStorage) is always
    // empty in this test environment.
    const storedKeys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));
    expect(storedKeys).toContain('5chan-pass-code:device');
    expect(storedKeys.filter((key) => key?.startsWith('5chan-pass-payment:'))).toEqual([]);

    await act(() => state.buy(0));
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

  it('shows no Token and PIN when the purchase failed before anything was sent, and reuses them', async () => {
    contractMocks.purchasePass.mockRejectedValueOnce(new Error('insufficient funds'));
    await act(() => state.buy(0));
    expect(state.purchase.status).toBe('failed');
    expect(state.passCode).toBeUndefined();

    await act(() => state.buy(0));
    const [first, second] = paidHolders();
    expect(second).toBe(first);
    expect(addressOf(state.passCode!)).toBe(first);
  });

  describe('while the wallet is asked to pay', () => {
    // What the warning before the account is deleted goes by.
    const inUse = () => readPassCodesInUse('device');
    let answer: { fail: (error: Error) => void };

    beforeEach(async () => {
      contractMocks.purchasePass.mockImplementationOnce(({ onStep }: PurchaseOptions) => {
        onStep!('confirming');
        return new Promise((_resolve, reject) => (answer = { fail: reject }));
      });
      await act(async () => void state.buy(0));
    });

    it('counts the unpaid Token and PIN as ones that can be paid for, also when the page is closed before the answer', async () => {
      const unpaid = readUnpaidPassCode('device');
      expect(unpaid).not.toBe('');
      expect(inUse()).toEqual([unpaid]);
      await act(async () => root.unmount());
      await mount();
      expect(inUse()).toEqual([unpaid]);
      // It is not a payment: nothing is shown as sent, and the buyer can ask again.
      expect(state.purchase).toEqual({ status: 'idle' });

      // The wallet sent it after all, and the next visit finds the pass.
      const [holder] = paidHolders();
      holders.add(holder);
      await act(async () => root.unmount());
      await mount();
      expect(state.purchase.status).toBe('purchased');
      expect(inUse()).toEqual([unpaid]);
      expect(readPassPayment(deployment, 'device')).toBe('');
    });

    it('no longer counts them once the buyer declined', async () => {
      await act(async () => answer.fail(Object.assign(new Error('User rejected the request'), { code: 4001 })));
      expect(state.purchase).toEqual({ status: 'rejected' });
      expect(inUse()).toEqual([]);
    });

    it('still counts them when the buyer declines a second request while the first is unanswered', async () => {
      await act(async () => root.unmount());
      await mount();
      contractMocks.purchasePass.mockImplementationOnce(async ({ onStep }: PurchaseOptions) => {
        onStep!('confirming');
        throw Object.assign(new Error('User rejected the request'), { code: 4001 });
      });
      await act(() => state.buy(0));
      expect(state.purchase).toEqual({ status: 'rejected' });
      expect(inUse()).toEqual([readUnpaidPassCode('device')]);
    });

    it('leaves room for the record of a payment, however full the storage is by the next request', async () => {
      await act(async () => root.unmount());
      const longestRecord = `${HASH}:${BUILT_IN_ADDRESS}:${EXPIRES_AT}:given-up`;
      expect(readPassPayment(deployment, 'device').length).toBeGreaterThanOrEqual(longestRecord.length);
      await mount();
    });

    it('still counts them when the wallet failed without saying whether it sent the payment', async () => {
      await act(async () => answer.fail(new Error('Request timed out')));
      expect(state.purchase.status).toBe('failed');
      expect(inUse()).toEqual([readUnpaidPassCode('device')]);
    });
  });

  it('keeps the record of a payment that was given up on when the buyer declines the next one', async () => {
    const [holder, stored] = [BUILT_IN_ADDRESS as Address, () => parsePassPayment(readPassPayment(deployment, 'device'))];
    await act(async () => storePassPayment(deployment, 'device', { hash: HASH, holder, expiryBefore: 0, isGivenUp: true }));
    contractMocks.purchasePass.mockImplementationOnce(async ({ onStep }: PurchaseOptions) => {
      onStep!('confirming');
      throw Object.assign(new Error('User rejected the request'), { code: 4001 });
    });
    await act(() => state.buy(0));
    expect(state.purchase).toEqual({ status: 'rejected' });
    expect(stored()).toMatchObject({ hash: HASH, isGivenUp: true });
  });

  it('makes no Token and PIN without a browser wallet to pay with', async () => {
    delete (globalThis as { ethereum?: unknown }).ethereum;
    await act(() => state.buy(0));
    expect(state.purchase).toEqual({ status: 'no-wallet' });
    expect(localStorage.length).toBe(0);
    expect(setAccount).not.toHaveBeenCalled();
  });

  describe('once the wallet has sent the payment', () => {
    const sendWithoutConfirmation = async ({ holder, onSent }: PurchaseOptions) => {
      onSent!({ hash: HASH, holder, expiryBefore: holders.has(holder) ? EXPIRES_AT : 0 });
      // Mined only after the wait gave up.
      holders.add(holder);
      throw new Error('Timed out while waiting for transaction');
    };

    beforeEach(async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      contractMocks.purchasePass.mockImplementationOnce(sendWithoutConfirmation);
      contractMocks.confirmPassPurchase.mockResolvedValue(HASH);
      await act(() => state.buy(0));
    });

    it('does not call a wait that failed a failed payment, and takes no second one', async () => {
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: HASH });
      expect(addressOf(state.passCode!)).toBe(paidHolders()[0]);
      await act(() => state.buy(0));
      expect(paidHolders()).toHaveLength(1);
      expect(accountState.account.author.wallets.eth.address).toBe(BUILT_IN_ADDRESS);
    });

    it('remembers the payment through a reload, and authorizes the device when a check confirms it', async () => {
      await act(async () => root.unmount());
      await mount();
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: HASH });

      const [holder] = paidHolders();
      await act(() => state.checkPayment());
      expect(contractMocks.confirmPassPurchase).toHaveBeenCalledWith({ deployment, holder, hash: HASH, expiryBefore: 0 });
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
      expect(state.pass?.expiresAt).toBe(EXPIRES_AT);
      expect(accountState.account.author.wallets.eth.address).toBe(holder);

      // Nothing is left to check, so the next payment is a renewal.
      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder, holder]);
    });

    // The stand-in contract of this test used to keep a pass on the wallet through all three endings, as if each of
    // those payments had landed. None of them issues a pass, and a pass that is found there is not paid for again.
    it('lets the buyer pay again when the payment reverted, was cancelled or is given up on', async () => {
      const [holder] = paidHolders();
      holders.delete(holder);
      contractMocks.confirmPassPurchase.mockRejectedValueOnce(new PassPurchaseRevertedError(HASH));
      await act(() => state.checkPayment());
      expect(state.purchase.status).toBe('failed');

      contractMocks.purchasePass.mockImplementationOnce(sendWithoutConfirmation);
      await act(() => state.buy(0));
      holders.delete(holder);
      contractMocks.confirmPassPurchase.mockRejectedValueOnce(new PassPurchaseCancelledError(HASH));
      await act(() => state.checkPayment());
      expect(state.purchase).toEqual({ status: 'rejected' });

      contractMocks.purchasePass.mockImplementationOnce(sendWithoutConfirmation);
      await act(() => state.buy(0));
      holders.delete(holder);
      await act(async () => state.forgetPayment());
      expect(state.purchase).toEqual({ status: 'idle' });

      await act(() => state.buy(0));
      expect(state.purchase.status).toBe('purchased');
      expect(new Set(paidHolders()).size).toBe(1);
    });

    it('does not let the buyer pay again when the pass shows that the payment landed', async () => {
      const [holder] = paidHolders();
      await act(() => state.forgetPayment());
      // No hash: what landed is not the transaction the wallet first sent.
      expect(state.purchase).toEqual({ status: 'purchased', hash: undefined });
      expect(state.pass?.expiresAt).toBe(EXPIRES_AT);
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
    });

    it('keeps the payment while the contract cannot say whether it landed', async () => {
      contractMocks.hasPassPaymentLanded.mockRejectedValueOnce(new Error('HTTP request failed'));
      await act(() => state.forgetPayment());
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: HASH });
      await act(() => state.buy(0));
      expect(paidHolders()).toHaveLength(1);
    });

    // The pass getting longer is all the page can see, whether the payment given up on landed after all or another
    // device renewed the pass. Either way this click paid nothing, and it used to be reported as a confirmed payment.
    it('takes no second payment when the pass got longer after a payment was given up on, and says that this click paid nothing', async () => {
      const [holder] = paidHolders();
      holders.delete(holder);
      await act(() => state.forgetPayment());
      expect(state.purchase).toEqual({ status: 'idle' });

      await act(async () => root.unmount());
      await mount();
      expect(state.purchase).toEqual({ status: 'idle' });
      holders.add(holder);
      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder]);
      expect(state.purchase).toEqual({ status: 'purchased', hash: undefined, isEarlier: true });
      expect(accountState.account.author.wallets.eth.address).toBe(holder);

      // That payment is settled, so the next one is a renewal.
      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder, holder]);
    });

    it('authorizes the device on load when the payment given up on has landed since, and forgets its record', async () => {
      const [holder] = paidHolders();
      holders.delete(holder);
      await act(() => state.forgetPayment());
      expect(state.purchase).toEqual({ status: 'idle' });
      holders.add(holder);

      await act(async () => root.unmount());
      await mount();
      expect(state.purchase.status).toBe('purchased');
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
      expect(readPassPayment(deployment, 'device')).toBe('');
      expect(paidHolders()).toEqual([holder]);
    });

    it.each([
      ['is still pending', `The payment ${HASH} is still pending`],
      ['cannot be looked up', '429 Too Many Requests'],
    ])('shows a payment given up on as unconfirmed again when the buyer pays again while it %s', async (_name, message) => {
      const [holder] = paidHolders();
      const { passCode } = state;
      holders.delete(holder);
      await act(() => state.forgetPayment());
      expect(state.purchase).toEqual({ status: 'idle' });

      contractMocks.hasPassPaymentLanded.mockRejectedValue(new Error(message));
      await act(() => state.buy(0));
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: HASH, holder });
      expect(passCode).toBeDefined();
      expect(state.passCode).toEqual(passCode);
      expect(paidHolders()).toEqual([holder]);

      // It is checked again like any other sent payment.
      await act(() => state.checkPayment());
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
    });

    it('does not write over a payment that another tab sent while this one was being given up on', async () => {
      const [holder] = paidHolders();
      const newerHash = `0x${'cd'.repeat(32)}` as const;
      contractMocks.hasPassPaymentLanded.mockImplementationOnce(async () => {
        storePassPayment(deployment, 'device', { hash: newerHash, holder, expiryBefore: EXPIRES_AT });
        return false;
      });
      await act(() => state.forgetPayment());
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: newerHash });
    });

    it.each([
      ['lands', async () => HASH],
      ['is cancelled', async () => Promise.reject(new PassPurchaseCancelledError(HASH))],
    ])('keeps the record of a payment that another tab sent when this one %s after it', async (_name, end) => {
      const [holder] = paidHolders();
      const newerHash = `0x${'cd'.repeat(32)}` as const;
      contractMocks.confirmPassPurchase.mockImplementationOnce(async () => {
        storePassPayment(deployment, 'device', { hash: newerHash, holder, expiryBefore: 0 });
        return end();
      });
      await act(() => state.checkPayment());
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: newerHash });

      // The newer payment is settled by its own check.
      await act(() => state.checkPayment());
      expect(contractMocks.confirmPassPurchase).toHaveBeenLastCalledWith({ deployment, holder, hash: newerHash, expiryBefore: 0 });
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
    });

    it('is not locked for good when the record of a settled payment cannot be removed', async () => {
      contractMocks.confirmPassPurchase.mockRejectedValue(new PassPurchaseCancelledError(HASH));
      vi.spyOn(Storage.prototype, 'removeItem').mockImplementationOnce(() => {
        throw new Error('Storage is not available');
      });
      await act(() => state.checkPayment());
      // The record is still there, so it can be checked again or given up on.
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: HASH });

      await act(() => state.checkPayment());
      expect(state.purchase).toEqual({ status: 'rejected' });
    });

    // This test used to expect 'submitted' after the failed save. That reported a confirmed payment as unconfirmed,
    // with an offer to pay again, and showed the error nowhere.
    it('says that the device could not be authorized when the account cannot be saved after a confirmed payment, and tries again', async () => {
      setAccount.mockRejectedValueOnce(new Error('IndexedDB is busy'));
      await act(() => state.checkPayment());
      const [holder] = paidHolders();
      const payment = { hash: HASH, holder, expiryBefore: 0 };
      expect(state.purchase).toEqual({ status: 'unauthorized', holder, hash: HASH, payment, error: expect.objectContaining({ message: 'IndexedDB is busy' }) });
      // Still recorded, for another tab and a reload. The pass is issued to them, so they are still there to save.
      expect(parsePassPayment(readPassPayment(deployment, 'device'))).toEqual(payment);
      expect(addressOf(state.passCode!)).toBe(holder);
      expect(accountState.account.author.wallets.eth.address).toBe(BUILT_IN_ADDRESS);

      await act(() => state.checkPayment());
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
      expect(readPassPayment(deployment, 'device')).toBe('');
    });

    it('keeps the record of a confirmed payment until the device is authorized, so a reload takes no second payment', async () => {
      setAccount.mockRejectedValueOnce(new Error('IndexedDB is busy'));
      await act(() => state.checkPayment());
      expect(state.purchase.status).toBe('unauthorized');
      await act(async () => root.unmount());
      await mount();
      // A reload only knows that the payment was sent, and checks it like any other.
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: HASH });
      await act(() => state.buy(0));
      expect(paidHolders()).toHaveLength(1);

      await act(() => state.checkPayment());
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
      expect(accountState.account.author.wallets.eth.address).toBe(paidHolders()[0]);
      expect(readPassPayment(deployment, 'device')).toBe('');
    });
  });

  describe('with a second tab open', () => {
    let otherRoot: Root;
    let otherState: PassPurchaseState;
    const OtherTab = () => {
      otherState = usePassPurchase(deployment);
      return null;
    };

    beforeEach(async () => {
      // Web Locks as browsers have them and jsdom does not: one holder per name, the next request waits for it, and a
      // request that must not wait gets no lock.
      const queues = new Map<string, Promise<void>>();
      const request = (name: string, ...rest: unknown[]) => {
        const callback = rest.at(-1) as (lock: { name: string } | null) => unknown;
        const { ifAvailable } = (rest.length > 1 ? rest[0] : {}) as LockOptions;
        const held = queues.get(name);
        if (held && ifAvailable) return Promise.resolve(callback(null));
        const result = (held ?? Promise.resolve()).then(() => callback({ name }));
        const released = result.then(
          () => {},
          () => {},
        );
        queues.set(name, released);
        void released.then(() => queues.get(name) === released && queues.delete(name));
        return result;
      };
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
      otherRoot = createRoot(document.createElement('div'));
      await act(async () => otherRoot.render(<OtherTab />));
    });

    afterEach(async () => {
      await act(async () => otherRoot.unmount());
      delete (navigator as { locks?: unknown }).locks;
    });

    it('takes one payment when the second tab is asked to pay while the wallet is still asking for the first, and shows it there', async () => {
      let send!: () => void;
      let finish!: (hash: typeof HASH) => void;
      // Until the wallet has sent the payment, no record of it is there for the second tab to see.
      contractMocks.purchasePass.mockImplementationOnce(async ({ holder, onSent }: PurchaseOptions) => {
        await new Promise<void>((resolve) => (send = resolve));
        onSent!({ hash: HASH, holder, expiryBefore: 0 });
        holders.add(holder);
        return new Promise((resolve) => (finish = resolve));
      });
      let buying!: Promise<void>;
      let otherBuying!: Promise<void>;
      await act(async () => {
        buying = state.buy(0);
      });
      await act(async () => {
        otherBuying = otherState.buy(0);
      });
      expect(paidHolders()).toHaveLength(1);
      // The wallet is asking, whichever tab asked it: a click that did nothing would look like a broken button.
      expect(otherState.purchase).toEqual({ status: 'pending', step: 'confirming' });

      await act(async () => {
        send();
        await otherBuying;
      });
      expect(otherState.purchase).toMatchObject({ status: 'submitted', hash: HASH });
      expect(paidHolders()).toHaveLength(1);

      await act(async () => {
        finish(HASH);
        await buying;
      });
      expect(state.purchase.status).toBe('purchased');
      // Once the first payment is over, the second tab can pay for a renewal.
      await act(() => otherState.buy(0));
      expect(paidHolders()).toHaveLength(2);
    });

    it('shows the second tab the new expiry when the first has renewed the pass', async () => {
      await act(async () => storePassCode('device', PASS_CODE));
      expect(otherState.pass?.expiresAt).toBeUndefined();
      contractMocks.purchasePass.mockImplementationOnce(async ({ holder, onSent }: PurchaseOptions) => {
        onSent!({ hash: HASH, holder, expiryBefore: 0 });
        holders.add(holder);
        return HASH;
      });
      await act(() => state.buy(0));
      expect(state.purchase.status).toBe('purchased');
      // The holder is the same as before, so only the end of the payment tells this tab.
      expect(otherState.purchase).toEqual({ status: 'idle' });
      expect(otherState.pass?.expiresAt).toBe(EXPIRES_AT);
    });

    it('lets the second tab pay when the payment was declined in the wallet of the first', async () => {
      let decline!: (error: Error) => void;
      contractMocks.purchasePass.mockImplementationOnce(() => new Promise((_resolve, reject) => (decline = reject)));
      let buying!: Promise<void>;
      let otherBuying!: Promise<void>;
      await act(async () => {
        buying = state.buy(0);
      });
      await act(async () => {
        otherBuying = otherState.buy(0);
      });
      await act(async () => {
        decline(Object.assign(new Error('User rejected the request'), { code: 4001 }));
        await Promise.all([buying, otherBuying]);
      });
      expect(state.purchase).toEqual({ status: 'rejected' });
      // Nothing is paid by having waited: the buyer asks again.
      expect(otherState.purchase).toEqual({ status: 'idle' });
      expect(paidHolders()).toHaveLength(1);
      await act(() => otherState.buy(0));
      expect(paidHolders()).toHaveLength(2);
      expect(otherState.purchase.status).toBe('purchased');
    });

    it('takes no second payment from the other tab when the first could not authorize the device with a confirmed payment', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      contractMocks.purchasePass.mockImplementationOnce(async ({ holder, onSent }: PurchaseOptions) => {
        onSent!({ hash: HASH, holder, expiryBefore: 0 });
        holders.add(holder);
        throw new Error('Timed out while waiting for transaction');
      });
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      expect(otherState.purchase).toMatchObject({ status: 'submitted', hash: HASH });

      contractMocks.confirmPassPurchase.mockResolvedValue(HASH);
      setAccount.mockRejectedValue(new Error('IndexedDB is busy'));
      await act(() => state.checkPayment());
      expect(state.purchase.status).toBe('unauthorized');
      // Its record is still what the other tab goes by: the form stays locked, with the Token and PIN.
      expect(otherState.purchase).toMatchObject({ status: 'submitted', hash: HASH });
      expect(addressOf(otherState.passCode!)).toBe(holder);
      await act(() => otherState.buy(0));
      expect(paidHolders()).toEqual([holder]);

      // Giving up on it there finds the pass, and pays nothing either.
      await act(() => otherState.forgetPayment());
      expect(otherState.purchase).toMatchObject({ status: 'unauthorized', holder });
      await act(() => otherState.buy(0));
      expect(paidHolders()).toEqual([holder]);
    });

    it('keeps the record of a later payment when the tab that could not authorize the device checks again', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const newerHash = `0x${'cd'.repeat(32)}` as const;
      const sendWithoutConfirmation =
        (hash: typeof HASH | typeof newerHash) =>
        async ({ holder, onSent }: PurchaseOptions) => {
          onSent!({ hash, holder, expiryBefore: holders.has(holder) ? EXPIRES_AT : 0 });
          holders.add(holder);
          throw new Error('Timed out while waiting for transaction');
        };
      contractMocks.purchasePass.mockImplementationOnce(sendWithoutConfirmation(HASH));
      await act(() => state.buy(0));
      contractMocks.confirmPassPurchase.mockResolvedValue(HASH);
      setAccount.mockRejectedValueOnce(new Error('IndexedDB is busy'));
      await act(() => state.checkPayment());
      expect(state.purchase.status).toBe('unauthorized');

      // The other tab authorizes the device with that payment, then sends a renewal that is not confirmed yet.
      await act(() => otherState.checkPayment());
      expect(otherState.purchase.status).toBe('purchased');
      contractMocks.purchasePass.mockImplementationOnce(sendWithoutConfirmation(newerHash));
      await act(() => otherState.buy(0));
      expect(otherState.purchase).toMatchObject({ status: 'submitted', hash: newerHash });

      await act(() => state.checkPayment());
      expect(parsePassPayment(readPassPayment(deployment, 'device'))?.hash).toBe(newerHash);
      expect(state.purchase).toMatchObject({ status: 'submitted', hash: newerHash });
      await act(() => state.buy(0));
      expect(paidHolders()).toHaveLength(2);
    });

    it('says that it failed, and asks for no payment, when the browser refuses the lock', async () => {
      const refuse = async () => {
        throw new DOMException('The operation is insecure.', 'SecurityError');
      };
      Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: refuse } });
      await act(() => state.buy(0));
      expect(state.purchase).toMatchObject({ status: 'failed', error: expect.objectContaining({ message: expect.stringContaining('The operation is insecure.') }) });
      expect(paidHolders()).toHaveLength(0);
    });
  });

  describe('with an unpaid Token and PIN from an earlier visit', () => {
    it('authorizes the device on load when they were issued a pass that it has no record of', async () => {
      // The wallet sent the payment and then failed to say so. A page reloaded while the wallet was still asking ends
      // up the same: a pass on the wallet of the unpaid Token and PIN, and no record of a payment.
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      expect(state.purchase.status).toBe('failed');
      // Included only after the wallet gave up.
      holders.add(holder);

      await act(async () => root.unmount());
      await mount();
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
      expect(addressOf(state.passCode!)).toBe(holder);
      expect(getStoredPassCode('device')).toEqual(state.passCode);
      expect(state.purchase.status).toBe('purchased');
      expect(state.pass?.expiresAt).toBe(EXPIRES_AT);
      // Nothing is paid by finding it, and the next payment renews that pass.
      expect(paidHolders()).toHaveLength(1);
      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder, holder]);
    });

    it('takes no second payment for a pass that was issued without a reload, and authorizes the device', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      expect(state.purchase.status).toBe('failed');
      holders.add(holder);

      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder]);
      // Not a payment that this click made.
      expect(state.purchase).toEqual({ status: 'purchased', hash: undefined, isEarlier: true });
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
      expect(addressOf(getStoredPassCode('device')!)).toBe(holder);

      // The payment that follows is this click's own.
      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder, holder]);
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
    });

    it('asks for no payment while the contract cannot say whether they were issued a pass', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      contractMocks.readPassExpiry.mockRejectedValueOnce(new Error('HTTP request failed'));
      await act(() => state.buy(0));
      expect(state.purchase).toMatchObject({ status: 'failed', error: expect.objectContaining({ message: 'HTTP request failed' }) });
      expect(paidHolders()).toHaveLength(1);

      // They were not, so the buyer can pay once that is known.
      await act(() => state.buy(0));
      expect(paidHolders()).toHaveLength(2);
      expect(state.purchase.status).toBe('purchased');
    });

    it('pays for a renewal, and announces nothing on load, when the pass they were issued has run out', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      contractMocks.readPassExpiry.mockImplementation(async (_deployment: PassDeployment, address: Address) => (address === holder ? 1 : undefined));
      await act(async () => root.unmount());
      await mount();
      expect(state.purchase).toEqual({ status: 'idle' });
      expect(getStoredPassCode('device')).toBeUndefined();

      await act(() => state.buy(0));
      expect(paidHolders()).toEqual([holder, holder]);
      expect(state.purchase.status).toBe('purchased');
    });

    // Until 2026-12-27 this test expected the opposite: the login stayed, and the paid Token and PIN were kept unseen.
    // The maintainer decided that a paid Token and PIN replaces the login here too.
    it('replaces a login made with another Token and PIN on load, says so, and does not go back to it on a later load', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      holders.add(holder);
      await act(async () => root.unmount());
      await authorizePassCode(accountState.account, PASS_CODE);
      // The login it replaces has a valid pass of its own.
      holders.add(addressOf(PASS_CODE));
      await mount();
      expect(state.purchase).toEqual({ status: 'purchased', hash: undefined, replacedLogin: true });
      expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
      expect(readUnpaidPassCode('device')).toBe('');

      await act(async () => root.unmount());
      const savesBefore = setAccount.mock.calls.length;
      await mount();
      expect(state.purchase).toEqual({ status: 'idle' });
      expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
      expect(setAccount).toHaveBeenCalledTimes(savesBefore);
    });

    it('takes no payment for the login when a click finds them paid, and replaces the login', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      await authorizePassCode(accountState.account, PASS_CODE);
      holders.add(addressOf(PASS_CODE));
      // Paid without a reload, so only the click can find it.
      holders.add(holder);
      await act(() => state.buy(0));
      expect(contractMocks.purchasePass).toHaveBeenCalledTimes(1);
      expect(state.purchase).toEqual({ status: 'purchased', hash: undefined, isEarlier: true, replacedLogin: true });
      expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
    });

    it('still renews the pass of the login when the unpaid Token and PIN hold none', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      await authorizePassCode(accountState.account, PASS_CODE);
      holders.add(addressOf(PASS_CODE));
      await act(() => state.buy(0));
      expect(paidHolders()[1]).toBe(addressOf(PASS_CODE));
      expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
      expect(getStoredPassCode('device')).toEqual(PASS_CODE);
    });

    it('stays logged out after a logout when the buyer had logged in with them by hand', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      holders.add(paidHolders()[0]);
      await act(async () => root.unmount());
      await authorizePassCode(accountState.account, parseStoredPassCode(readUnpaidPassCode('device'))!);
      await logOutOfPass(accountState.account, getStoredPassCode('device'));
      await mount();
      expect(state.purchase).toEqual({ status: 'idle' });
      expect(getStoredPassCode('device')).toBeUndefined();
      expect(state.passCode).toBeUndefined();
    });

    it('tries once to authorize the device with a pass found on load while the account cannot be saved', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      holders.add(holder);
      await act(async () => root.unmount());
      // As IndexedDB and a node answer: after the page has rendered what was stored in the meantime.
      const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
      setAccount.mockImplementation(async () => {
        await later();
        throw new Error('IndexedDB is busy');
      });
      contractMocks.readPassExpiry.mockImplementation(async (_deployment: PassDeployment, address: Address) => {
        await later();
        return holders.has(address) ? EXPIRES_AT : undefined;
      });
      await mount();
      for (let turn = 0; turn < 12; turn++) await act(later);
      expect(setAccount).toHaveBeenCalledTimes(1);
      expect(state.purchase).toMatchObject({ status: 'unauthorized', holder });
      expect(addressOf(state.passCode!)).toBe(holder);
    });

    describe("stored as the device's own by a page that closed before the account was saved", () => {
      let holder: Address;
      beforeEach(async () => {
        contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
        await act(() => state.buy(0));
        [holder] = paidHolders();
        holders.add(holder);
        await act(async () => root.unmount());
        storePassCode('device', parseStoredPassCode(readUnpaidPassCode('device'))!);
      });

      it('finishes that authorization on load', async () => {
        await mount();
        expect(accountState.account.author.wallets.eth.address).toBe(holder);
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(readUnpaidPassCode('device')).toBe('');
        expect(paidHolders()).toEqual([holder]);
      });

      it('finishes it instead of taking a payment when the load could not tell', async () => {
        contractMocks.readPassExpiry.mockRejectedValueOnce(new Error('HTTP request failed'));
        await mount();
        expect(accountState.account.author.wallets.eth.address).toBe(BUILT_IN_ADDRESS);
        await act(() => state.buy(0));
        expect(paidHolders()).toEqual([holder]);
        expect(state.purchase.status).toBe('purchased');
        expect(accountState.account.author.wallets.eth.address).toBe(holder);
        expect(readUnpaidPassCode('device')).toBe('');
      });

      it('stays logged out after a logout from that state', async () => {
        await logOutOfPass(accountState.account, getStoredPassCode('device'));
        await mount();
        expect(state.purchase).toEqual({ status: 'idle' });
        expect(getStoredPassCode('device')).toBeUndefined();
        expect(setAccount).toHaveBeenCalledTimes(1);
      });
    });

    describe('while two tabs change the login at once', () => {
      let holder: Address;
      /** Whichever key holds them: a Token and PIN that nobody typed in must stay on the device. */
      const kept = () => [getStoredPassCode('device'), parseStoredPassCode(readUnpaidPassCode('device'))].filter((code) => code && addressOf(code) === holder);
      beforeEach(async () => {
        contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
        await act(() => state.buy(0));
        [holder] = paidHolders();
        holders.add(holder);
        await act(async () => root.unmount());
      });

      it.each(['after', 'before'])('keeps the paid Token and PIN when one tab cannot save the account %s the other did', async (order) => {
        const saves = holdSaves();
        const failing = authorizePaidPass('device', holder).catch((error: Error) => error);
        const saving = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        if (order === 'after') {
          saves[1].succeed();
          await saving;
          saves[0].fail();
        } else {
          saves[0].fail();
          await failing;
          saves[1].succeed();
        }
        expect(await failing).toMatchObject({ message: 'IndexedDB is busy' });
        await saving;
        expect(kept()).not.toHaveLength(0);
        expect(accountState.account.author.wallets.eth.address).toBe(holder);

        // The next visit leaves them as the device's own either way.
        setAccount.mockImplementation(async (account: unknown) => accountState.set(account));
        await mount();
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(readUnpaidPassCode('device')).toBe('');
      });

      it.each(['is saved', 'cannot be saved'])('keeps them when a login with another Token and PIN %s after the device was authorized with them', async (ending) => {
        const saves = holdSaves();
        const login = authorizePassCode(accountState.account, PASS_CODE).catch((error: Error) => error);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const authorizing = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        saves[1].succeed();
        await authorizing;
        if (ending === 'is saved') saves[0].succeed();
        else saves[0].fail();
        await login;
        expect(kept()).not.toHaveLength(0);
      });

      // The login page passes the Token and PIN it showed when the form was submitted (none here).
      it('refuses a login that was submitted before the device was authorized with them, and saves nothing', async () => {
        const login = authorizePassCode(accountState.account, PASS_CODE, { shown: undefined }).catch((error: Error) => error);
        // The login is still signing its proof when the tab that took the payment stores them as the device's own.
        storePassCode('device', parseStoredPassCode(readUnpaidPassCode('device'))!);
        expect(await login).toBeInstanceOf(PassCodeReplacedError);
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(setAccount).not.toHaveBeenCalled();
        expect(accountState.account.author.wallets.eth.address).toBe(BUILT_IN_ADDRESS);
      });

      it('puts their wallet back on the account when the save of such a login lands after the save that authorized the device with them', async () => {
        const saves = holdSaves();
        const login = authorizePassCode(accountState.account, PASS_CODE, { shown: undefined }).catch((error: Error) => error);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const authorizing = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        saves[1].succeed();
        await authorizing;
        saves[0].succeed();
        // The login's save put the typed ones' wallet on the account: one more save undoes that.
        await vi.waitFor(() => expect(saves).toHaveLength(3));
        expect(accountState.account.author.wallets.eth.address).toBe(addressOf(PASS_CODE));
        saves[2].succeed();
        expect(await login).toBeInstanceOf(PassCodeReplacedError);
        expect(accountState.account.author.wallets.eth.address).toBe(holder);
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
      });

      it('does not store the ones it puts back on the account over paid ones that were stored while it was doing so', async () => {
        const other = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
        const { validateEthWallet } = await import('@bitsocial/bitsocial-react-hooks');
        const saves = holdSaves();
        const login = authorizePassCode(accountState.account, PASS_CODE, { shown: undefined }).catch((error: Error) => error);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        // Another tab logs in with other ones during the save, so the login puts those back on the account. While it
        // signs their proof, the payment is confirmed and the paid ones are stored.
        storePassCode('device', other);
        vi.mocked(validateEthWallet).mockImplementationOnce(async () => storePassCode('device', parseStoredPassCode(readUnpaidPassCode('device'))!));
        saves[0].succeed();
        expect(await login).toBeInstanceOf(PassCodeReplacedError);
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(saves).toHaveLength(1);
      });

      it('keeps them, unseen by nobody for long, when a login stores over them because its page read no pass for them yet', async () => {
        await authorizePaidPass('device', holder);
        expect(readUnpaidPassCode('device')).toBe('');
        const paid = getStoredPassCode('device')!;
        // A node one block behind: the login page showed them without a pass, above its form.
        await authorizePassCode(accountState.account, PASS_CODE, { shown: paid });
        expect(getStoredPassCode('device')).toEqual(PASS_CODE);
        expect(kept()).toEqual([paid]);
        // The next visit to the pass page finds their pass and authorizes the device with them again.
        await mount();
        expect(state.purchase).toEqual({ status: 'purchased', hash: undefined, replacedLogin: true });
        expect(getStoredPassCode('device')).toEqual(paid);
        expect(accountState.account.author.wallets.eth.address).toBe(holder);
      });

      it('says that the login was replaced, and has the next visit put their wallet on the account, when that could not be saved after a late login save', async () => {
        const saves = holdSaves();
        const login = authorizePassCode(accountState.account, PASS_CODE, { shown: undefined }).catch((error: Error) => error);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const authorizing = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        saves[1].succeed();
        await authorizing;
        saves[0].succeed();
        await vi.waitFor(() => expect(saves).toHaveLength(3));
        saves[2].fail();
        expect(await login).toBeInstanceOf(PassCodeReplacedError);
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(accountState.account.author.wallets.eth.address).toBe(addressOf(PASS_CODE));

        setAccount.mockImplementation(async (account: unknown) => accountState.set(account));
        await mount();
        expect(accountState.account.author.wallets.eth.address).toBe(holder);
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(readUnpaidPassCode('device')).toBe('');
      });

      it('still logs in over a Token and PIN that the login page showed, and with the ones another tab stored meanwhile', async () => {
        const shown = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
        storePassCode('device', shown);
        await authorizePassCode(accountState.account, PASS_CODE, { shown });
        expect(getStoredPassCode('device')).toEqual(PASS_CODE);
        // Another tab logged in with the same ones first.
        await authorizePassCode(accountState.account, PASS_CODE, { shown });
        expect(getStoredPassCode('device')).toEqual(PASS_CODE);
        expect(accountState.account.author.wallets.eth.address).toBe(addressOf(PASS_CODE));
      });

      /** They are on the device, on the pass page and on the account that posts, and nothing is left to be settled. */
      const expectUsable = async () => {
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
        expect(accountState.account.author.wallets.eth.address).toBe(holder);
        setAccount.mockImplementation(async (account: unknown) => accountState.set(account));
        await mount();
        expect(addressOf(state.passCode!)).toBe(holder);
        expect(readUnpaidPassCode('device')).toBe('');
      };

      it('keeps them when their payment is confirmed while a logout from other ones derives the wallet it puts back', async () => {
        const { getAccountEthWallet } = await import('@bitsocial/bitsocial-react-hooks');
        await authorizePassCode(accountState.account, PASS_CODE);
        vi.mocked(getAccountEthWallet).mockImplementationOnce(async () => {
          await authorizePaidPass('device', holder);
          return { address: BUILT_IN_ADDRESS } as never;
        });
        await logOutOfPass(accountState.account, PASS_CODE);
        await expectUsable();
      });

      it('keeps them when they were stored after the logout was confirmed for other ones and before it began', async () => {
        await authorizePassCode(accountState.account, PASS_CODE);
        const loggedIn = accountState.account;
        await authorizePaidPass('device', holder);
        await logOutOfPass(loggedIn, PASS_CODE);
        await expectUsable();
      });

      // Until 2026-12-28 this test only asked that they stay on the device: the logout's save left the account posting
      // with its own wallet, without their pass.
      it('keeps them, with their wallet on the account, when a logout that began before the device was authorized with them ends after', async () => {
        await authorizePassCode(accountState.account, PASS_CODE);
        const saves = holdSaves();
        const loggingOut = logOutOfPass(accountState.account, PASS_CODE);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const authorizing = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        saves[1].succeed();
        await authorizing;
        saves[0].succeed();
        await vi.waitFor(() => expect(saves).toHaveLength(3));
        saves[2].succeed();
        await loggingOut;
        await expectUsable();
      });

      it('has the next visit put their wallet on the account when that could not be saved after a late logout save', async () => {
        await authorizePassCode(accountState.account, PASS_CODE);
        const saves = holdSaves();
        const loggingOut = logOutOfPass(accountState.account, PASS_CODE);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const authorizing = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        saves[1].succeed();
        await authorizing;
        saves[0].succeed();
        await vi.waitFor(() => expect(saves).toHaveLength(3));
        saves[2].fail();
        await loggingOut;
        expect(addressOf(getStoredPassCode('device')!)).toBe(holder);

        setAccount.mockImplementation(async (account: unknown) => accountState.set(account));
        await mount();
        await act(async () => root.unmount());
        await expectUsable();
      });

      it('keeps them when they are stored while a device with an outside wallet, from before Tokens, logs out', async () => {
        const saves = holdSaves();
        const loggingOut = logOutOfPass(accountState.account, undefined);
        await vi.waitFor(() => expect(saves).toHaveLength(1));
        const authorizing = authorizePaidPass('device', holder);
        await vi.waitFor(() => expect(saves).toHaveLength(2));
        saves[1].succeed();
        await authorizing;
        saves[0].succeed();
        await vi.waitFor(() => expect(saves).toHaveLength(3));
        saves[2].succeed();
        await loggingOut;
        await expectUsable();
      });

      it('does not try again to authorize the device because a login in another tab failed', async () => {
        const later = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
        setAccount.mockImplementation(async () => {
          await later();
          throw new Error('IndexedDB is busy');
        });
        await mount();
        for (let turn = 0; turn < 6; turn++) await act(later);
        expect(state.purchase).toMatchObject({ status: 'unauthorized', holder });
        expect(setAccount).toHaveBeenCalledTimes(1);

        await act(async () => {
          await authorizePassCode(accountState.account, PASS_CODE).catch(() => {});
        });
        for (let turn = 0; turn < 12; turn++) await act(later);
        // That login's own save, and none by this page.
        expect(setAccount).toHaveBeenCalledTimes(2);
        expect(state.purchase).toMatchObject({ status: 'unauthorized', holder });
      });
    });

    it('leaves the device as it was on load when they hold no pass', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(Object.assign(new Error('User rejected the request'), { code: 4001 }));
      await act(() => state.buy(0));
      await act(async () => root.unmount());
      await mount();
      expect(state.purchase).toEqual({ status: 'idle' });
      expect(state.passCode).toBeUndefined();
      expect(getStoredPassCode('device')).toBeUndefined();
      expect(accountState.account.author.wallets.eth.address).toBe(BUILT_IN_ADDRESS);
    });

    it('says so when the device cannot be authorized with a pass found on load, and shows the Token and PIN', async () => {
      contractMocks.purchasePass.mockRejectedValueOnce(new Error('Request timed out'));
      await act(() => state.buy(0));
      const [holder] = paidHolders();
      holders.add(holder);
      await act(async () => root.unmount());
      setAccount.mockRejectedValueOnce(new Error('IndexedDB is busy'));
      await mount();
      expect(state.purchase).toEqual({ status: 'unauthorized', holder, error: expect.objectContaining({ message: 'IndexedDB is busy' }) });
      expect(addressOf(state.passCode!)).toBe(holder);

      await act(() => state.checkPayment());
      expect(state.purchase.status).toBe('purchased');
      expect(accountState.account.author.wallets.eth.address).toBe(holder);
    });
  });

  // Deliberate: the paid Token and PIN were never typed in, so as the login they are shown on this page and on the
  // login page, and a logout warns before it removes them. The ones they replace were typed in by whoever holds them.
  it('authorizes the paid Token and PIN even when the device was logged in with other ones while the payment was pending', async () => {
    let finish!: (hash: typeof HASH) => void;
    contractMocks.purchasePass.mockImplementationOnce(({ holder }: PurchaseOptions) => {
      holders.add(holder);
      return new Promise((resolve) => (finish = resolve));
    });
    let buying!: Promise<void>;
    await act(async () => {
      buying = state.buy(0);
    });
    const [holder] = paidHolders();
    await act(async () => {
      storePassCode('device', PASS_CODE);
      accountState.set({ ...accountState.account, author: { ...accountState.account.author, wallets: { eth: { address: addressOf(PASS_CODE) } } } });
    });
    await act(async () => {
      finish(HASH);
      await buying;
    });
    expect(addressOf(getStoredPassCode('device')!)).toBe(holder);
    expect(accountState.account.author.wallets.eth.address).toBe(holder);
    expect(addressOf(state.passCode!)).toBe(holder);
    expect(state.purchase).toEqual({ status: 'purchased', hash: HASH, replacedLogin: true });
  });

  it('does not say that a login was replaced when the pass paid for is one whose Token and PIN left the device meanwhile', async () => {
    const renewed = { token: 'KJHGFEDCBA9876543210', pin: '000000' };
    await act(() => authorizePassCode(accountState.account, renewed));
    holders.add(addressOf(renewed));
    let finish!: (hash: typeof HASH) => void;
    contractMocks.purchasePass.mockImplementationOnce(() => new Promise((resolve) => (finish = resolve)));
    let buying!: Promise<void>;
    await act(async () => {
      buying = state.buy(0);
    });
    expect(paidHolders()).toEqual([addressOf(renewed)]);
    // Logged out and logged in with other ones while the renewal was pending.
    await act(async () => {
      storePassCode('device', PASS_CODE);
      accountState.set({ ...accountState.account, author: { ...accountState.account.author, wallets: { eth: { address: addressOf(PASS_CODE) } } } });
    });
    await act(async () => {
      finish(HASH);
      await buying;
    });
    expect(state.purchase).toEqual({ status: 'purchased', hash: HASH });
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
  });

  it('shows the paid Token and PIN, not the ones the device is logged in with, when it could not be authorized with them', async () => {
    let finish!: (hash: typeof HASH) => void;
    contractMocks.purchasePass.mockImplementationOnce(({ holder, onSent }: PurchaseOptions) => {
      onSent!({ hash: HASH, holder, expiryBefore: 0 });
      holders.add(holder);
      return new Promise((resolve) => (finish = resolve));
    });
    let buying!: Promise<void>;
    await act(async () => {
      buying = state.buy(0);
    });
    const [holder] = paidHolders();
    await act(() => authorizePassCode(accountState.account, PASS_CODE));
    setAccount.mockRejectedValueOnce(new Error('IndexedDB is busy'));
    await act(async () => {
      finish(HASH);
      await buying;
    });
    expect(state.purchase).toMatchObject({ status: 'unauthorized', holder });
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
    // Nothing else shows the Token and PIN that the pass was issued to.
    expect(addressOf(state.passCode!)).toBe(holder);

    // Nor after a reload, which only knows that the payment was sent.
    await act(async () => root.unmount());
    await mount();
    expect(state.purchase).toMatchObject({ status: 'submitted', holder });
    expect(addressOf(state.passCode!)).toBe(holder);
  });

  it('renews the pass of the Token and PIN the device already has', async () => {
    await act(async () => root.unmount());
    storePassCode('device', PASS_CODE);
    await mount();
    await act(() => state.buy(0));
    expect(paidHolders()).toEqual([addressOf(PASS_CODE)]);
    expect(getStoredPassCode('device')).toEqual(PASS_CODE);
  });

  it('extends only the pass of a stored Token and PIN, not one of the built-in wallet', async () => {
    await act(async () => root.unmount());
    holders.add(BUILT_IN_ADDRESS);
    await mount();
    expect(state.pass?.expiresAt).toBe(EXPIRES_AT);
    expect(state.isRenewable).toBe(false);
    await act(() => state.buy(0));
    expect(paidHolders()).not.toContain(BUILT_IN_ADDRESS);
    expect(state.isRenewable).toBe(true);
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
