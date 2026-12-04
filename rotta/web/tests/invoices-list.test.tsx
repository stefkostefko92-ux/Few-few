import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Invoices } from '@/pages/Invoices';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Списъкът с фактури и новата фактура (M24): грешките от сървъра казват какво, а не „не стана“. */
afterEach(() => vi.unstubAllGlobals());

const C1 = '11111111-1111-4111-8111-111111111111';
const customer = {
  id: C1,
  name: 'Ceramiche Sassuolo S.p.A.',
  vatNumber: null,
  email: null,
  phone: null,
  address: null,
  podEmail: false,
};
const trip = (id: string, reference: string) => ({
  id,
  date: '2026-12-01',
  reference,
  priceCents: 45_000,
  status: 'COMPLETED',
});

const page = () =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter>
          <Invoices />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('a trip invoiced meanwhile is said, the list is read again and the choice drops it', async () => {
  let invoiced = false;
  mockServer({
    'GET /invoices': () => ({ status: 200, json: { invoices: [] } }),
    'GET /customers': () => ({ status: 200, json: { customers: [customer] } }),
    'GET /invoices/billable': () => ({
      status: 200,
      json: { trips: invoiced ? [trip('t2', 'B-2')] : [trip('t1', 'A-1'), trip('t2', 'B-2')] },
    }),
    'POST /invoices': () => {
      invoiced = true;
      return { status: 409, json: { error: 'TRIP_INVOICED' } };
    },
  });
  const user = userEvent.setup();
  page();
  await user.click(await screen.findByRole('button', { name: 'Nuova fattura' }));
  const dialog = await screen.findByRole('dialog');
  await user.selectOptions(within(dialog).getByRole('combobox'), C1);
  await user.click(await within(dialog).findByRole('button', { name: 'Scegli tutti' }));
  expect(within(dialog).getByText('Scelti 2 di massimo 200')).toBeInTheDocument();
  await user.click(within(dialog).getByRole('button', { name: 'Crea la bozza' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('già in un’altra fattura');
  await vi.waitFor(() => expect(within(dialog).queryByText('A-1')).not.toBeInTheDocument());
  expect(within(dialog).getByRole('checkbox', { name: /B-2/ })).toBeChecked();
});

test('a failed list is an alert; the years reach ten back', async () => {
  mockServer({ 'GET /invoices': () => ({ status: 500, json: { error: 'INTERNAL' } }) });
  page();
  expect(await screen.findByRole('alert')).toHaveTextContent('Qualcosa non ha funzionato');
  expect(within(screen.getByLabelText('Anno')).getAllByRole('option')).toHaveLength(11);
});
