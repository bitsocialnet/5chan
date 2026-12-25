import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PassNotice from '../pass-notice';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

const hookMock = vi.hoisted(() => ({ usePostingPass: vi.fn() }));
vi.mock('../../../hooks/use-posting-pass', () => hookMock);
vi.mock('react-router-dom', () => ({ Link: ({ to, children }: { to: string; children: React.ReactNode }) => <a href={to}>{children}</a> }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let root: Root;
let container: HTMLDivElement;

describe('PassNotice', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows nothing until the posting wallet is known to hold a valid pass', () => {
    hookMock.usePostingPass.mockReturnValue({ isUsingPass: false, canLogOut: false });
    act(() => root.render(<PassNotice />));
    expect(container.textContent).toBe('');
  });

  it('says a pass is in use, without a logout when there is no login to undo', () => {
    hookMock.usePostingPass.mockReturnValue({ isUsingPass: true, canLogOut: false });
    act(() => root.render(<PassNotice />));
    expect(container.textContent).toBe('pass_notice_using');
    expect(container.querySelector('a')).toBeNull();
  });

  it('links [Logout] to the login page, which warns before removing the Token and PIN', () => {
    hookMock.usePostingPass.mockReturnValue({ isUsingPass: true, canLogOut: true });
    act(() => root.render(<PassNotice />));
    expect(container.textContent).toBe('pass_notice_using [log_out]');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/pass/auth');
  });

  it('renders as a table row for the post form', () => {
    hookMock.usePostingPass.mockReturnValue({ isUsingPass: true, canLogOut: false });
    const table = document.createElement('table');
    const tbody = table.appendChild(document.createElement('tbody'));
    container.appendChild(table);
    const rowRoot = createRoot(tbody);
    act(() => rowRoot.render(<PassNotice row />));
    expect(tbody.querySelector('tr > td[colspan="2"]')?.textContent).toBe('pass_notice_using');
    // post-form.module.css takes the look of a field's title off the cells of these rows.
    expect(tbody.querySelector('tr')?.className).toBe('rules');
    act(() => rowRoot.unmount());
  });
});
