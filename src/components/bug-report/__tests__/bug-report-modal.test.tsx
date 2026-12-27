import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import { expect, it, vi } from 'vitest';
import translation from '../../../../public/translations/en/default.json';
import BugReportModal from '../bug-report-modal';

vi.mock('../../../hooks/use-active-account-field', () => ({ useActiveAccountField: () => ({}) }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it('offers a single description, collapsed details and a real localized discussion link inside the frame', async () => {
  const i18n = createInstance();
  await i18n.init({ lng: 'en', resources: { en: { translation } } });
  const app = document.createElement('div');
  app.id = 'root';
  document.body.append(app);
  const root = createRoot(app);
  const close = vi.fn();
  const behind = vi.fn();
  document.addEventListener('keydown', behind);
  try {
    act(() =>
      root.render(
        <I18nextProvider i18n={i18n}>
          <MemoryRouter>
            <BugReportModal onClose={close} />
          </MemoryRouter>
        </I18nextProvider>,
      ),
    );
    const dialog = document.querySelector('dialog')!;
    expect(dialog.querySelectorAll('textarea,input:not([type=file])')).toHaveLength(1);
    expect(dialog.querySelector('details')?.open).toBe(false);
    expect(dialog.querySelector('a[href="/q"]')?.textContent).toBe('Feedback');
    expect(dialog.querySelector<HTMLButtonElement>('button[type=submit]')?.disabled).toBe(true);
    act(() => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(close).toHaveBeenCalledOnce();
    expect(behind).not.toHaveBeenCalled();
  } finally {
    document.removeEventListener('keydown', behind);
    act(() => root.unmount());
    app.remove();
  }
});
