import * as React from 'react';
import { createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DirectoryBoardBanner from '../directory-board-banner';
import useCreateBoardModalStore from '../../../stores/use-create-board-modal-store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const act = (React as { act?: (cb: () => void | Promise<void>) => void | Promise<void> }).act as (cb: () => void | Promise<void>) => void | Promise<void>;

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) => (options ? `${key}:${JSON.stringify(options)}` : key),
  }),
}));

vi.mock('../../../hooks/use-directories', () => ({
  useDirectories: () => [{ address: 'paranormal.bso', directoryCode: 'x', title: '/x/ - Paranormal' }],
}));

let container: HTMLDivElement;
let root: Root;

const renderAt = async (pathname: string) => {
  const element = createElement(DirectoryBoardBanner);
  await act(async () => {
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: [pathname] },
        createElement(
          Routes,
          null,
          createElement(Route, { path: '/all', element }),
          createElement(Route, { path: '/:boardIdentifier', element }),
          createElement(Route, { path: '/:boardIdentifier/thread/:commentCid', element }),
        ),
      ),
    );
  });
};

describe('DirectoryBoardBanner', () => {
  beforeEach(() => {
    useCreateBoardModalStore.setState({ showModal: false });
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('invites readers of a directory board to create their own and compete for it', async () => {
    await renderAt('/x');

    expect(container.textContent).toContain('directory_banner_headline:{"boardIdentifier":"x"}');
    expect(container.textContent).toContain('directory_banner_cta:{"boardIdentifier":"x"}');
    expect(container.querySelector('a')?.getAttribute('href')).toBe('/x/directory');

    await act(async () => {
      container.querySelector('button')?.click();
    });
    expect(useCreateBoardModalStore.getState()).toMatchObject({ showModal: true, directoryCode: 'x' });
  });

  it('shows on directory thread pages too', async () => {
    await renderAt('/x/thread/QmThread');

    expect(container.querySelector('button')).not.toBeNull();
  });

  it('stays hidden on boards opened by address and on multiboard views', async () => {
    await renderAt('/paranormal.bso');
    expect(container.innerHTML).toBe('');

    await renderAt('/all');
    expect(container.innerHTML).toBe('');
  });
});
