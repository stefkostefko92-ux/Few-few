import { afterEach, expect, test, vi } from 'vitest';
import { lazy, Suspense } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nProvider } from '@/i18n/I18n';
import { PageBoundary } from '@/app/PageBoundary';

/**
 * After a deploy the old page files are gone: a tab opened before it fails to load the next page. The office sees
 * a message with "Ricarica", not a blank screen; another page (a new key) starts clean.
 */
afterEach(() => vi.restoreAllMocks());

const Gone = lazy(() =>
  Promise.reject(new TypeError('Failed to fetch dynamically imported module')),
);
const Fine = () => <p>Pagina pronta</p>;

function at(key: string, page: 'gone' | 'fine', onReload = () => undefined) {
  return (
    <I18nProvider locale="it">
      <PageBoundary resetKey={key} onReload={onReload}>
        <Suspense fallback={<p>…</p>}>{page === 'gone' ? <Gone /> : <Fine />}</Suspense>
      </PageBoundary>
    </I18nProvider>
  );
}

test('a page that cannot load shows a message and a reload button, not a blank screen', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  const reload = vi.fn();
  const view = render(at('/viaggi', 'gone', reload));
  expect(await screen.findByRole('alert')).toHaveTextContent(/nuova versione di Rotta/);
  await userEvent.click(screen.getByRole('button', { name: 'Ricarica' }));
  expect(reload).toHaveBeenCalledOnce();
  view.rerender(at('/autisti', 'fine'));
  expect(await screen.findByText('Pagina pronta')).toBeInTheDocument();
  expect(screen.queryByRole('alert')).toBeNull();
});
