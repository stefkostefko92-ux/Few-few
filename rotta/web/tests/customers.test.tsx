import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Customers } from '@/pages/Customers';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Клиентите (M24): P.IVA с контролна цифра, грешката е под полето, неуспешният списък не е празен. */
afterEach(() => vi.unstubAllGlobals());

const page = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <Customers />
      </SessionProvider>
    </I18nProvider>,
  );

async function openNew() {
  await userEvent.click(await screen.findByRole('button', { name: /Nuovo cliente/ }));
  return screen.findByRole('dialog', { name: 'Nuovo cliente' });
}

test('an Italian VAT number with a wrong check digit is caught before it is sent', async () => {
  const server = mockServer({ 'GET /customers': () => ({ status: 200, json: { customers: [] } }) });
  page();
  const dialog = await openNew();
  await userEvent.type(within(dialog).getByLabelText('Ragione sociale'), 'Ceramiche Rossi');
  const vat = within(dialog).getByLabelText('Partita IVA');
  await userEvent.type(vat, 'IT09876543210');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Salva' }));
  expect(vat).toHaveAttribute('aria-invalid', 'true');
  expect(within(dialog).getByText(/Partita IVA non valida/)).toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'POST /customers')).toBe(false);
});

test('a field the server refuses is marked under that field; the rest stays typed', async () => {
  mockServer({
    'GET /customers': () => ({ status: 200, json: { customers: [] } }),
    'POST /customers': () => ({
      status: 400,
      json: { error: 'VALIDATION', issues: ['sdiCode:invalid_format'] },
    }),
  });
  page();
  const dialog = await openNew();
  await userEvent.type(within(dialog).getByLabelText('Ragione sociale'), 'Ceramiche Rossi');
  const sdi = within(dialog).getByLabelText(/Codice destinatario/);
  await userEvent.type(sdi, 'AB1');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Salva' }));
  expect(await within(dialog).findByText(/ha 7 caratteri/)).toBeInTheDocument();
  expect(sdi).toHaveAttribute('aria-invalid', 'true');
  expect(within(dialog).getByLabelText('Ragione sociale')).toHaveValue('Ceramiche Rossi');
});

test('a list that does not load says so instead of “no customers yet”', async () => {
  mockServer({ 'GET /customers': () => ({ status: 500, json: { error: 'INTERNAL' } }) });
  page();
  expect(await screen.findByRole('alert')).toHaveTextContent('Qualcosa non ha funzionato');
  expect(screen.queryByText('Ancora nessun cliente.')).not.toBeInTheDocument();
});
