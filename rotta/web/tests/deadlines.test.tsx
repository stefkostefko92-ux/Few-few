import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Deadlines } from '@/pages/Deadlines';
import type { Me } from '@/api/schemas';
import { MemoryRouter } from 'react-router';
import { ME, mockServer, renderWithQuery, type Route } from './helpers';

/** Сроковете в уеба (SPEC инв. 68). */
afterEach(() => vi.unstubAllGlobals());

const MANAGER = ME as Me;
const V1 = '7d0e8a52-3f4b-4c6e-9a1d-2b5c8e7f0a13';
const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const item = (o: object) => ({
  id: 'd1',
  kind: 'REVISIONE',
  label: null,
  dueOn: '2026-12-20',
  daysLeft: 18,
  repeatDays: null,
  subject: { type: 'VEHICLE', label: 'AB123CD', active: true },
  ...o,
});
/** Pallet vouchers falling due are on this page too (SPEC inv. 100): none unless a test says so. */
const serve = (routes: Record<string, Route | Route[]>) =>
  mockServer({
    'GET /pallets/due': () => ({ status: 200, json: { vouchers: [] } }),
    ...routes,
  });
const page = (me: Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter>
          <Deadlines />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('grouped by urgency; “Done” only for repeating ones; dispatchers only read', async () => {
  const server = serve({
    'GET /deadlines': () => ({
      status: 200,
      json: {
        items: [
          item({
            id: 'd0',
            kind: 'TACHIGRAFO_SCARICO_CARTA',
            daysLeft: -3,
            repeatDays: 28,
            subject: { type: 'DRIVER', label: 'Mario Rossi', active: true },
          }),
          item({}),
          item({ id: 'd2', kind: 'ASSICURAZIONE', daysLeft: 200, dueOn: '2027-06-20' }),
        ],
      },
    }),
    'POST /deadlines/d0/done': () => ({ status: 200, json: { dueOn: '2026-12-30' } }),
  });
  page(MANAGER);
  const overdue = (await screen.findByRole('heading', { name: 'Scadute' })).closest('section')!;
  expect(overdue).toHaveTextContent('Scarico dati carta tachigrafica');
  expect(overdue).toHaveTextContent('scaduta da 3 giorni');
  expect(
    screen.getByRole('heading', { name: /Entro 30 giorni/ }).closest('section'),
  ).toHaveTextContent('tra 18 giorni');
  expect(screen.getAllByRole('button', { name: /Fatto/ })).toHaveLength(1);
  await userEvent.click(within(overdue).getByRole('button', { name: /Fatto/ }));
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.key === 'POST /deadlines/d0/done')).toBe(true),
  );
});

test('a dispatcher sees the list without editing', async () => {
  serve({ 'GET /deadlines': () => ({ status: 200, json: { items: [item({})] } }) });
  page(DISPATCHER);
  expect(await screen.findByText('Revisione')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Nuova scadenza/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /Elimina/ })).not.toBeInTheDocument();
});

test('a new deadline: the type list follows the subject, tachograph downloads repeat by themselves', async () => {
  const server = serve({
    'GET /deadlines': () => ({ status: 200, json: { items: [] } }),
    'GET /vehicles': () => ({ status: 200, json: { items: [] } }),
    'GET /trailers': () => ({ status: 200, json: { items: [] } }),
    'GET /drivers': () => ({
      status: 200,
      json: {
        drivers: [
          {
            id: 'dr1',
            firstName: 'Mario',
            lastName: 'Rossi',
            phone: null,
            locale: 'it',
            active: true,
            devices: [],
            account: null,
          },
        ],
      },
    }),
    'POST /deadlines': () => ({ status: 201, json: { item: { id: 'x' } } }),
  });
  page(MANAGER);
  expect(await screen.findByText(/Rotta ti avvisa per email/)).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: /Nuova scadenza/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuova scadenza' });
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Autisti' }));
  await userEvent.selectOptions(within(dialog).getByLabelText('Mezzo, rimorchio o autista'), 'dr1');
  await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'TACHIGRAFO_SCARICO_CARTA');
  expect(within(dialog).getByLabelText('Si ripete ogni (giorni)')).toHaveValue('28');
  await userEvent.click(within(dialog).getByRole('button', { name: /Nuova scadenza/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /deadlines')?.body).toMatchObject({
      kind: 'TACHIGRAFO_SCARICO_CARTA',
      driverId: 'dr1',
      repeatDays: 28,
    }),
  );
});

/** MANAGER also sees the open invoices (SPEC inv. 95): empty, so they add no alert of their own. */
const NO_OPEN_ITEMS = {
  'GET /receivables': () => ({ status: 200, json: { items: [] } }),
  'GET /payables': () => ({ status: 200, json: { items: [] } }),
};

test('a date the server refuses goes back to the saved one and says why (M24)', async () => {
  serve({
    ...NO_OPEN_ITEMS,
    'GET /deadlines': () => ({ status: 200, json: { items: [item({})] } }),
    'PATCH /deadlines/d1': () => ({ status: 403, json: { error: 'FORBIDDEN' } }),
  });
  page(MANAGER);
  const field = await screen.findByLabelText('Nuova data', { selector: 'input' });
  expect(field).toHaveValue('2026-12-20');
  await userEvent.clear(field);
  await userEvent.type(field, '2027-01-15');
  expect(await screen.findByRole('alert')).toHaveTextContent('Il tuo ruolo non può');
  expect(field).toHaveValue('2026-12-20');
});

test('a list that does not load says so instead of looking empty (M24)', async () => {
  serve({
    ...NO_OPEN_ITEMS,
    'GET /deadlines': () => ({ status: 500, json: { error: 'INTERNAL' } }),
  });
  page(MANAGER);
  expect(await screen.findByRole('alert')).toHaveTextContent('Qualcosa non ha funzionato');
  expect(screen.queryByText(/Rotta ti avvisa per email/)).not.toBeInTheDocument();
});

test('a repeat outside 1–3650 days is caught before it is sent (M24)', async () => {
  const server = serve({
    'GET /deadlines': () => ({ status: 200, json: { items: [] } }),
    'GET /vehicles': () => ({
      status: 200,
      json: {
        items: [{ id: V1, plate: 'AB123CD', description: null, active: true }],
      },
    }),
    'GET /trailers': () => ({ status: 200, json: { items: [] } }),
    'GET /drivers': () => ({ status: 200, json: { drivers: [] } }),
  });
  page(MANAGER);
  await userEvent.click(await screen.findByRole('button', { name: /Nuova scadenza/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuova scadenza' });
  await userEvent.selectOptions(within(dialog).getByLabelText('Mezzo, rimorchio o autista'), V1);
  const repeat = within(dialog).getByLabelText('Si ripete ogni (giorni)');
  await userEvent.type(repeat, '0');
  expect(repeat).toHaveAttribute('aria-invalid', 'true');
  await userEvent.click(within(dialog).getByRole('button', { name: /Nuova scadenza/ }));
  expect(server.calls.some((c) => c.key === 'POST /deadlines')).toBe(false);
});

test('pallet vouchers falling due are listed with their stage and lead to the pallets page (SPEC inv. 100)', async () => {
  serve({
    'GET /deadlines': () => ({ status: 200, json: { items: [] } }),
    'GET /pallets/due': () => ({
      status: 200,
      json: {
        vouchers: [
          {
            id: 'v1',
            direction: 'ISSUED',
            number: '3/2026',
            issuedOn: '2026-06-10',
            dueOn: '2026-12-10',
            obligorName: 'Trasporti Esempio Srl',
            obligorTaxId: 'IT01234567890',
            obligorEmail: 'pec@trasporti.it',
            beneficiaryName: 'Magazzini Reno Srl',
            beneficiaryTaxId: 'IT09876543210',
            palletType: 'EPAL',
            palletTypeName: null,
            quantity: 8,
            quality: null,
            customerId: null,
            stopId: null,
            status: 'OPEN',
            returnedQty: 3,
            recoveryRequestedOn: null,
            paidCents: null,
            paidOn: null,
            cancelReason: null,
            createdByName: 'Giulia Bianchi',
            missing: [],
            stage: { stage: 'RETURN', daysLeft: 4 },
            indicative: null,
          },
        ],
      },
    }),
  });
  page(DISPATCHER);
  const link = await screen.findByRole('link', { name: 'Buoni pallet' });
  expect(link).toHaveAttribute('href', '/pallet');
  const row = screen.getByText('3/2026').closest('li')!;
  expect(row).toHaveTextContent('Magazzini Reno Srl');
  expect(row).toHaveTextContent('5 EPAL');
  expect(row).toHaveTextContent('Restituisci i pallet entro 4 giorni');
});
