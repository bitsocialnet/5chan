import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { expect, it, vi } from 'vitest';
import latestBlotter from '../../../data/5chan-blotter-latest.json';
import { sortBlotterEntries } from '../../../lib/utils/blotter-utils';
import BoardBlotter from '../board-blotter';

const testState = vi.hoisted(() => ({ fullBlotterLoaded: false }));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('../../../data/5chan-blotter.json', async (importOriginal) => {
  testState.fullBlotterLoaded = true;
  return importOriginal();
});

it('shows the three newest blotter entries without loading the older ones', async () => {
  const host = document.createElement('div');
  host.innerHTML = renderToStaticMarkup(
    <MemoryRouter>
      <BoardBlotter />
    </MemoryRouter>,
  );
  expect(testState.fullBlotterLoaded).toBe(false);

  const { default: fullBlotter } = await import('../../../data/5chan-blotter.json');
  const newest = sortBlotterEntries(fullBlotter.entries).slice(0, 3);
  expect(latestBlotter.entries).toEqual(newest);
  const rows = [...host.querySelectorAll('tbody tr')].map((row) => row.textContent?.trim().replace(/^\S+ /, ''));
  expect(rows).toEqual(newest.map((entry) => entry.message));
  expect(host.querySelector('a[href="/blotter"]')?.textContent).toBe('show_all');
});
