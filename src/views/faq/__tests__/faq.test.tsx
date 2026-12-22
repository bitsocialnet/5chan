import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The answers are built when the module loads, so each state loads its own copy of the page.
const deploymentMocks = vi.hoisted(() => ({ PASS_DEPLOYMENT_ID: undefined as string | undefined }));
vi.mock('../../../lib/pass-deployment-id', () => deploymentMocks);

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-router-hash-link', () => ({
  HashLink: ({ children, to }: { children: React.ReactNode; to: string }) => createElement('a', { href: to }, children),
}));

vi.mock('../../../components/home-footer', () => ({
  default: () => createElement('div', { 'data-testid': 'footer' }, 'footer'),
}));

vi.mock('../../../components/home-logo', () => ({
  default: () => createElement('div', { 'data-testid': 'home-logo' }, 'home-logo'),
}));

let container: HTMLDivElement;
let root: Root;
let scrollIntoViewMock: ReturnType<typeof vi.fn>;

const renderFAQ = async (initialEntry = '/faq') => {
  vi.resetModules();
  const { default: FAQ } = await import('../faq');
  await act(async () => {
    root.render(createElement(MemoryRouter, { initialEntries: [initialEntry] }, createElement(FAQ)));
  });
};

describe('FAQ', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    deploymentMocks.PASS_DEPLOYMENT_ID = undefined;
    window.scrollTo = vi.fn();
    scrollIntoViewMock = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoViewMock as unknown as typeof Element.prototype.scrollIntoView;
    document.title = 'before';

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('scrolls to the FAQ hash target on direct hash routes', async () => {
    await renderFAQ('/faq#sage');

    const sageQuestion = document.getElementById('sage');
    expect(sageQuestion?.textContent).toBe('What is "sage"?');
    expect(scrollIntoViewMock).toHaveBeenCalledTimes(1);
    expect(scrollIntoViewMock.mock.contexts[0]).toBe(sageQuestion);
    expect(window.scrollTo).not.toHaveBeenCalled();
    expect(document.title).toBe('FAQ - 5chan');
  });

  it('says that pass holders vote on directories now', async () => {
    deploymentMocks.PASS_DEPLOYMENT_ID = '1:0xpass';
    await renderFAQ();

    const answer = document.getElementById('submitdirectory')?.nextElementSibling?.textContent;
    expect(answer).not.toContain('voting is planned');
    expect(answer).toContain('5chan Pass holders can also submit boards and vote for them');

    // The same page must not say elsewhere that voting is yet to come. Votes order a directory's page;
    // the board a short path opens still comes from the reviewed lists.
    const directories = document.getElementById('directories')?.nextElementSibling?.textContent;
    expect(directories).not.toContain('until directory voting is available');
    expect(directories).toContain("5chan Pass holders' votes order each directory's page");
  });

  it('scrolls to the top when there is no FAQ hash target', async () => {
    await renderFAQ();

    expect(scrollIntoViewMock).not.toHaveBeenCalled();
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
    expect(document.title).toBe('FAQ - 5chan');
  });

  it('says that the pass cannot be bought while no pass is on sale', async () => {
    await renderFAQ();

    expect(document.getElementById('pass')?.nextElementSibling?.textContent).toContain('not available to buy');
    expect(document.getElementById('donations')?.nextElementSibling?.textContent).toContain('not live yet');
    expect(container.textContent).not.toContain('on sale now');
  });

  it('says that the pass is on sale once a deployment is set', async () => {
    deploymentMocks.PASS_DEPLOYMENT_ID = '1:0xpass';
    await renderFAQ();

    for (const claim of ['not available to buy', 'not live yet', 'planned supporter', 'The current plan']) expect(container.textContent).not.toContain(claim);
    for (const id of ['pass', 'donations']) {
      const answer = document.getElementById(id)?.nextElementSibling;
      expect(answer?.textContent).toContain('on sale now');
      expect(answer?.querySelector('a[href="/pass"]')).toBeTruthy();
    }
  });
});
