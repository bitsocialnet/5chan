import * as React from 'react';
import { Fragment, cloneElement, createElement, isValidElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../public/translations/en/default.json';
import Pass from '../pass';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const renderTransTemplate = (template: string, components?: Record<string, React.ReactElement>, keyPrefix = 'trans'): React.ReactNode => {
  const match = template.match(/<(\w+)>(.*?)<\/\1>/s);
  if (!match || match.index === undefined) {
    return template;
  }

  const before = template.slice(0, match.index);
  const [, componentName, inner] = match;
  const after = template.slice(match.index + match[0].length);
  const component = components?.[componentName];

  return createElement(
    Fragment,
    {},
    before,
    component && isValidElement(component)
      ? cloneElement(component, { key: `${keyPrefix}-${componentName}` }, renderTransTemplate(inner, components, `${keyPrefix}-${componentName}`))
      : inner,
    renderTransTemplate(after, components, `${keyPrefix}-after`),
  );
};

vi.mock('react-router-hash-link', () => ({
  HashLink: ({ children, to }: { children: React.ReactNode; to: string }) => createElement('a', { href: to }, children),
}));

vi.mock('react-i18next', () => ({
  Trans: ({ components, i18nKey }: { components?: Record<string, React.ReactElement>; i18nKey: string }) =>
    createElement(Fragment, {}, renderTransTemplate((en as Record<string, string>)[i18nKey] ?? i18nKey, components)),
  useTranslation: () => ({
    t: (key: string) => (en as Record<string, string>)[key] ?? key,
  }),
}));

vi.mock('../../../components/home-footer', () => ({
  default: () => createElement('div', { 'data-testid': 'footer' }, 'footer'),
}));

vi.mock('../../../components/home-logo', () => ({
  default: () => createElement('div', { 'data-testid': 'home-logo' }, 'home-logo'),
}));

// Set per test: the page before the pass goes on sale, and after.
const contractMocks = vi.hoisted(() => ({ PASS_DEPLOYMENT: undefined as object | undefined }));
vi.mock('../../../lib/pass-contract', () => contractMocks);
vi.mock('../pass-purchase', () => ({ default: () => createElement('div', { 'data-testid': 'purchase' }) }));

let container: HTMLDivElement;
let root: Root;

const renderPass = async () => {
  await act(async () => {
    root.render(createElement(MemoryRouter, {}, createElement(Pass)));
  });
};

describe('Pass', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    contractMocks.PASS_DEPLOYMENT = undefined;
    window.scrollTo = vi.fn();
    document.title = 'before';

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('renders the placeholder 5chan Pass details and marks the route as coming soon', async () => {
    await renderPass();

    expect(container.querySelector('[data-testid="home-logo"]')).toBeTruthy();
    expect(container.querySelector('[data-testid="footer"]')).toBeTruthy();
    expect(container.textContent).toContain((en as Record<string, string>).pass_heading);
    expect(container.textContent).toContain('not available yet');
    expect(container.textContent).toContain('crypto only');
    expect(container.textContent).toContain('directory voting');
    expect(container.textContent).toContain('BSO-holder alignment');
    expect(container.textContent).toContain('pass-only final control');
    expect(container.textContent).toContain('/vip/');
    expect(container.textContent).toContain('zero-friction');
    expect(container.textContent).toContain('CAPTCHA verification');
    expect(container.textContent).toContain('$30 for 1 year');
    expect(container.textContent).toContain('$60 for 3 years');
    expect(container.textContent).toContain('MintPass');
    expect(container.textContent).toContain('support the continued development and operation of 5chan');
    expect(container.textContent).toContain('compensating core contributors');
    expect(container.textContent).toContain('Any future allocation to buying or burning BSO will be disclosed separately');
    expect(container.textContent).not.toContain('automatically in the smart contract');
    expect(container.textContent).toContain('purchase wallet activity can be publicly visible');
    expect(container.querySelector('a[href="/rules"]')?.textContent).toBe('rules');
    expect(container.querySelector('a[href="/vip"]')?.textContent).toBe('/vip/');
    expect(container.querySelector('a[href="https://github.com/bitsocialnet/mintpass"]')?.textContent).toBe('MintPass');
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.title).toBe((en as Record<string, string>).pass_document_title);
  });

  it('does not say the pass is unavailable once it is on sale', async () => {
    contractMocks.PASS_DEPLOYMENT = { address: '0xpass' };
    await renderPass();
    expect(container.querySelector('[data-testid="purchase"]')).toBeTruthy();
    expect(container.textContent).toContain('on sale now');
    // Reporting is still "not available yet", so the pass is named.
    for (const claim of ['It is not available yet', 'no live purchase', 'nothing to buy', 'has not launched yet']) expect(container.textContent).not.toContain(claim);
    for (const claim of ['upcoming', 'When it launches', 'When 5chan Pass launches', 'when it becomes available', 'planned pricing model'])
      expect(container.textContent).not.toContain(claim);
    for (const claim of ['is planned as', 'will be able to', 'the current plan']) expect(container.textContent).not.toContain(claim);
    // Both plans: a 3-year pass is still valid after its first year.
    expect(container.textContent).not.toContain('older than one year');
    expect(container.textContent).toContain('a purchase adds 1 year or 3 years');
    expect(container.querySelector('a[href="https://github.com/bitsocialnet/mintpass"]')?.textContent).toBe('MintPass');
    expect(container.querySelector('a[href="/rules"]')?.textContent).toBe('rules');
    expect(container.querySelector('a[href="/vip"]')?.textContent).toBe('/vip/');
  });
});
