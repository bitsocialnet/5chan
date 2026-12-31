import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { BaseError, ContractFunctionExecutionError, ContractFunctionRevertedError, encodeErrorResult } from 'viem';
import { sepolia } from 'viem/chains';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../public/translations/en/default.json';
import type { PassPurchaseState } from '../../../hooks/use-pass-purchase';
import { passAbi, type PassDeployment } from '../../../lib/pass-contract';
import PassPurchase from '../pass-purchase';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const strings = en as Record<string, string>;
const HOLDER = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8';
const HASH = `0x${'ab'.repeat(32)}` as const;
const YEAR = 365 * 24 * 60 * 60;
const deployment: PassDeployment = { chain: sepolia, address: '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512', rpcUrls: ['http://rpc.invalid'] };

const buy = vi.fn(async () => {});
const reload = vi.fn();
const checkPayment = vi.fn(async () => {});
const forgetPayment = vi.fn();
let hookState: PassPurchaseState;

vi.mock('../../../hooks/use-pass-purchase', () => ({ usePassPurchase: () => hookState }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (key: string, values: Record<string, unknown> = {}) => (strings[key] ?? key).replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(values[name])),
  }),
}));

const loadedState = (overrides: Partial<PassPurchaseState> = {}): PassPurchaseState => ({
  holder: HOLDER,
  // The usual holder: only a pass that a purchase extends may be said to be extended by one.
  isRenewable: true,
  pass: {
    plans: [
      { id: 0, durationSeconds: YEAR, priceUsdCents: 3000, quoteWei: BigInt('10000000000000000') },
      { id: 1, durationSeconds: 3 * YEAR, priceUsdCents: 6000, quoteWei: BigInt('20000000000000000') },
    ],
  },
  reload,
  purchase: { status: 'idle' },
  buy,
  checkPayment,
  forgetPayment,
  ...overrides,
});

let container: HTMLDivElement;
let root: Root;

const render = async (state: PassPurchaseState) => {
  hookState = state;
  await act(async () => {
    root.render(createElement(PassPurchase, { deployment }));
  });
};

describe('PassPurchase', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('says a Token and PIN come with the pass, shows the plans, and buys the chosen plan', async () => {
    await render(loadedState());

    expect(container.textContent).toContain(strings.pass_buy_code_notice);
    // A Token and PIN that hold no pass yet are not shown: there is nothing to save.
    expect(container.textContent).not.toContain(strings.pass_code_keep_secret);
    expect(container.textContent).toContain('Sepolia');
    expect(container.textContent).toContain('365 days for $30 (about 0.0100 ETH)');
    expect(container.textContent).toContain('1095 days for $60 (about 0.0200 ETH)');

    const radios = container.querySelectorAll<HTMLInputElement>('input[type="radio"]');
    expect(radios[0].checked).toBe(true);
    await act(async () => radios[1].click());
    await act(async () => container.querySelector<HTMLButtonElement>('button[type="submit"]')!.click());
    expect(buy).toHaveBeenCalledWith(1);
  });

  it('says whether an existing pass is valid or expired', async () => {
    await render(loadedState({ pass: { plans: [], expiresAt: Math.floor(Date.now() / 1000) + YEAR } }));
    expect(container.textContent).toContain('valid until');

    // Local noon, so the day shown is the same in every time zone.
    await render(loadedState({ pass: { plans: [], expiresAt: Math.floor(new Date(2023, 10, 14, 12).getTime() / 1000) } }));
    expect(container.textContent).toContain('expired on November 14, 2023');
  });

  it('does not promise to extend a pass that a purchase would not extend', async () => {
    await render(loadedState({ isRenewable: false, pass: { plans: [], expiresAt: Math.floor(new Date(2090, 10, 14, 12).getTime() / 1000) } }));
    expect(container.textContent).toContain('valid until November 14, 2090');
    expect(container.textContent).not.toContain('Buying again');

    await render(loadedState({ isRenewable: false, pass: { plans: [], expiresAt: Math.floor(new Date(2023, 10, 14, 12).getTime() / 1000) } }));
    expect(container.textContent).not.toContain('Buying again');
    expect(container.textContent).not.toContain('expired');
  });

  it('locks the form while a payment is pending and shows its step', async () => {
    await render(loadedState({ purchase: { status: 'pending', step: 'confirming' } }));
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    expect(container.querySelector<HTMLFieldSetElement>('fieldset')!.disabled).toBe(true);
    const steps = [...container.querySelectorAll('[role="status"] li')];
    expect(steps.map((step) => step.textContent)).toEqual([
      'Connecting to your wallet',
      'Confirm the payment in your wallet',
      'Waiting for the transaction to be included',
    ]);
    expect(steps.findIndex((step) => step.getAttribute('aria-current') === 'step')).toBe(1);
  });

  it('links the transaction after a purchase and reports failures as alerts', async () => {
    await render(loadedState({ purchase: { status: 'purchased', hash: HASH } }));
    expect(container.querySelector<HTMLAnchorElement>('[role="status"] a')?.href).toBe(`https://sepolia.etherscan.io/tx/${HASH}`);
    expect(container.querySelector('[role="status"]')?.textContent).toContain(strings.pass_buy_success);

    // The expiry read after the payment moves into the confirmation, and is not repeated above the form.
    await render(loadedState({ pass: { plans: [], expiresAt: Math.floor(Date.now() / 1000) + YEAR }, purchase: { status: 'purchased', hash: HASH } }));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('valid until');
    expect(container.textContent!.split('valid until')).toHaveLength(2);

    // A click that found an earlier payment paid nothing, and is not shown as a payment that was confirmed.
    await render(loadedState({ purchase: { status: 'purchased', isEarlier: true } }));
    expect(container.querySelector('[role="status"]')?.textContent).toContain('An earlier payment for your 5chan Pass was confirmed. Nothing was paid now.');
    expect(container.querySelector('[role="status"]')?.textContent).not.toContain(strings.pass_buy_success);

    // A login with another Token and PIN that the paid ones replaced is not replaced silently.
    expect(container.querySelector('[role="status"]')?.textContent).not.toContain('logged in with another Token and PIN');
    await render(loadedState({ purchase: { status: 'purchased', hash: HASH, replacedLogin: true } }));
    expect(container.querySelector('[role="status"]')?.textContent).toContain(strings.pass_buy_success);
    expect(container.querySelector('[role="status"]')?.textContent).toContain('This device was logged in with another Token and PIN.');

    await render(loadedState({ purchase: { status: 'no-wallet' } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.pass_buy_no_wallet);

    await render(loadedState({ purchase: { status: 'failed', error: new Error('insufficient funds') } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('The payment failed: insufficient funds');
  });

  it('says in plain words why the contract refuses a payment, without viem diagnostics', async () => {
    const reverted = (errorName: 'PrepaidLimitExceeded' | 'StalePrice', args: readonly bigint[]) =>
      new ContractFunctionExecutionError(
        new ContractFunctionRevertedError({ abi: passAbi, functionName: 'purchase', data: encodeErrorResult({ abi: passAbi, errorName, args } as never) }),
        { abi: passAbi, args: [HOLDER, BigInt(0)], functionName: 'purchase' },
      );
    await render(loadedState({ purchase: { status: 'failed', error: reverted('PrepaidLimitExceeded', [BigInt(2), BigInt(1)]) } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.pass_buy_prepaid_limit);
    await render(loadedState({ purchase: { status: 'failed', error: reverted('StalePrice', [BigInt(1)]) } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe(strings.pass_buy_price_unavailable);

    const error = new BaseError('The wallet is locked.', { metaMessages: ['Request Arguments:', '  from: 0x1234'] });
    await render(loadedState({ purchase: { status: 'failed', error } }));
    expect(container.querySelector('[role="alert"]')?.textContent).toBe('The payment failed: The wallet is locked.');
  });

  it('links a sent payment, and offers a check instead of a second payment while it is unconfirmed', async () => {
    const transactionUrl = `https://sepolia.etherscan.io/tx/${HASH}`;
    await render(loadedState({ purchase: { status: 'pending', step: 'mining', hash: HASH } }));
    expect(container.querySelector<HTMLAnchorElement>('[role="status"] a')?.href).toBe(transactionUrl);

    await render(loadedState({ purchase: { status: 'submitted', hash: HASH, holder: HOLDER, expiryBefore: 0 } }));
    expect(container.querySelector<HTMLAnchorElement>('[role="alert"] a')?.href).toBe(transactionUrl);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(strings.pass_buy_unconfirmed);
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    const [check, forget] = container.querySelectorAll<HTMLButtonElement>('[role="alert"] button');
    await act(async () => check.click());
    expect(checkPayment).toHaveBeenCalled();
    await act(async () => forget.click());
    expect(forgetPayment).toHaveBeenCalled();
  });

  it('says that a confirmed payment could not authorize the device, with the Token and PIN and a way to try again', async () => {
    const passCode = { token: '0123456789ABCDEFGHJK', pin: '482913' };
    await render(loadedState({ passCode, purchase: { status: 'unauthorized', holder: HOLDER, hash: HASH, error: new Error('IndexedDB is busy') } }));
    const alert = container.querySelector('[role="alert"]')!;
    expect(alert.textContent).toContain(strings.pass_buy_unauthorized.replace('{{error}}', 'IndexedDB is busy'));
    // Neither unconfirmed nor failed: it was paid, and paying again would not help.
    expect(alert.textContent).not.toContain(strings.pass_buy_unconfirmed);
    expect(alert.textContent).not.toContain('The payment failed');
    expect(alert.querySelector<HTMLAnchorElement>('a')?.href).toBe(`https://sepolia.etherscan.io/tx/${HASH}`);
    expect(container.textContent).toContain(passCode.token);
    expect(container.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true);
    const buttons = alert.querySelectorAll<HTMLButtonElement>('button');
    expect(buttons).toHaveLength(1);
    await act(async () => buttons[0].click());
    expect(checkPayment).toHaveBeenCalled();
  });

  it('offers a reload when the prices cannot be read', async () => {
    await render(loadedState({ pass: undefined, loadError: new Error('rpc down') }));
    expect(container.querySelector('form')).toBeNull();
    await act(async () => container.querySelector<HTMLButtonElement>('[role="alert"] button')!.click());
    expect(reload).toHaveBeenCalled();
  });

  it('shows the Token and PIN to save once they hold a pass', async () => {
    const passCode = { token: '0123456789ABCDEFGHJK', pin: '482913' };
    await render(loadedState({ passCode }));
    expect(container.textContent).not.toContain(passCode.token);

    await render(loadedState({ passCode, pass: { ...loadedState().pass!, expiresAt: Math.floor(Date.now() / 1000) + YEAR } }));
    expect(container.textContent).toContain(passCode.token);
    expect(container.textContent).toContain(passCode.pin);
    expect(container.textContent).toContain(strings.pass_code_keep_secret);

    // From the moment a payment starts: the page may not live to see it confirmed.
    await render(loadedState({ passCode, purchase: { status: 'pending', step: 'confirming' } }));
    expect(container.textContent).toContain(passCode.token);
  });
});
