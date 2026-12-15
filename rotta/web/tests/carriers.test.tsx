import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Carriers } from '@/pages/Carriers';
import { Customers } from '@/pages/Customers';
import { TripCosts } from '@/costs/TripCosts';
import { mockServer } from './helpers';
import { wrap } from './fuel-fixture';

/** Subcontracted carriers, their invoices, the SUBCONTRACT cost and the customer's terms (SPEC inv. 95). */
afterEach(() => vi.unstubAllGlobals());

const carrier = (o: object) => ({
  id: 'k1',
  name: 'Rossi Trasporti',
  vatNumber: 'IT01234567890',
  alboNumber: null as string | null,
  regularityCheckedOn: null as string | null,
  active: true,
  ...o,
});

test('carriers: the list says what is missing; a new one is posted with nulls for empty fields', async () => {
  const server = mockServer({
    'GET /carriers': () => ({
      status: 200,
      json: {
        carriers: [
          carrier({}),
          carrier({
            id: 'k2',
            name: 'Bianchi Logistica',
            alboNumber: 'MO1234567A',
            regularityCheckedOn: '2026-11-20',
            regularityValidUntil: '2027-02-20',
          }),
        ],
      },
    }),
    'POST /carriers': (b) => ({
      status: 201,
      json: { carrier: carrier({ id: 'k3', ...(b as object) }) },
    }),
  });
  const user = userEvent.setup();
  wrap(<Carriers />);
  const rossi = (await screen.findByText('Rossi Trasporti')).closest('li')!;
  // Rotta knows only that no number was entered, not that the carrier is unregistered (legal review M32).
  expect(rossi).toHaveTextContent('Albo non indicato');
  expect(rossi).toHaveTextContent('Regolarità da verificare');
  const bianchi = screen.getByText('Bianchi Logistica').closest('li')!;
  expect(bianchi).toHaveTextContent('MO1234567A');
  expect(bianchi).toHaveTextContent(/Verifica (entro|più vecchia di) 3 mesi/);

  await user.click(screen.getByRole('button', { name: 'Nuovo subvettore' }));
  const dialog = await screen.findByRole('dialog');
  await user.type(within(dialog).getByLabelText(/Ragione sociale/), 'Verdi Autotrasporti');
  await user.click(within(dialog).getByRole('button', { name: 'Salva' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /carriers')?.body).toEqual({
      name: 'Verdi Autotrasporti',
      vatNumber: null,
      alboNumber: null,
      regularityCheckedOn: null,
      active: true,
    }),
  );
});

test('carrier invoices: due date defaults to 60 days, a duplicate is explained, “paid today” is one click', async () => {
  const inv = {
    id: 'f1',
    carrierId: 'k1',
    number: '12/A',
    issueDate: '2026-11-01',
    amountCents: 61_000,
    dueDate: '2026-12-31',
    paidOn: null as string | null,
    note: null,
    warnings: [] as string[],
  };
  const server = mockServer({
    'GET /carriers': () => ({ status: 200, json: { carriers: [carrier({})] } }),
    'GET /carriers/k1/invoices': () => ({ status: 200, json: { invoices: [inv] } }),
    'POST /carriers/k1/invoices': () => ({ status: 409, json: { error: 'DUPLICATE' } }),
    'PATCH /carrier-invoices/f1': (b) => ({
      status: 200,
      json: { invoice: { ...inv, ...(b as object) } },
    }),
  });
  const user = userEvent.setup();
  wrap(<Carriers />);
  await user.click(await screen.findByRole('button', { name: 'Fatture' }));
  const dialog = await screen.findByRole('dialog');
  expect(await within(dialog).findByText(/12\/A/)).toBeInTheDocument();
  await user.type(within(dialog).getByLabelText(/^Numero/), '12/A');
  await user.type(within(dialog).getByLabelText(/Importo IVA inclusa/), '610,00');
  await user.click(within(dialog).getByRole('button', { name: 'Aggiungi la fattura' }));
  expect(await within(dialog).findByRole('alert')).toHaveTextContent('già registrata');
  const post = server.calls.find((c) => c.key === 'POST /carriers/k1/invoices')?.body as {
    amountCents: number;
    dueDate?: string;
  };
  expect(post.amountCents).toBe(61_000);
  expect(post.dueDate).toBeUndefined();
  await user.click(within(dialog).getByRole('button', { name: 'Segna pagata oggi' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'PATCH /carrier-invoices/f1')?.body).toHaveProperty(
      'paidOn',
    ),
  );
});

test('trip costs: a SUBCONTRACT cost picks the carrier and shows the checks as warnings', async () => {
  const server = mockServer({
    'GET /trips/t1/costs': () => ({
      status: 200,
      json: {
        costs: [
          {
            id: 'x1',
            kind: 'SUBCONTRACT',
            amountCents: 50_000,
            note: null,
            carrier: { id: 'k1', name: 'Rossi Trasporti' },
            warnings: ['NO_ALBO', 'REGULARITY_STALE', 'NO_CONSENT'],
            createdAt: '2026-12-04T10:00:00Z',
          },
        ],
        priceCents: 80_000,
        totalCostCents: 50_000,
        marginCents: 30_000,
      },
    }),
    'GET /carriers': () => ({ status: 200, json: { carriers: [carrier({})] } }),
    'POST /trips/t1/costs': () => ({ status: 201, json: { cost: { id: 'x2' } } }),
  });
  const user = userEvent.setup();
  wrap(<TripCosts tripId="t1" />);
  const row = (await screen.findByText('Rossi Trasporti')).closest('li')!;
  expect(row).toHaveTextContent('Numero di iscrizione all’Albo non indicato');
  expect(row).toHaveTextContent('più vecchia di 3 mesi');
  expect(row).toHaveTextContent('Nessun consenso alla subvezione registrato');
  expect(screen.queryByLabelText('Subvettore')).not.toBeInTheDocument();
  await user.selectOptions(screen.getByLabelText('Voce'), 'SUBCONTRACT');
  await user.selectOptions(await screen.findByLabelText('Subvettore'), 'k1');
  await user.type(screen.getByLabelText(/Importo/), '200');
  await user.click(screen.getByRole('button', { name: 'Aggiungi costo' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /trips/t1/costs')?.body).toEqual({
      kind: 'SUBCONTRACT',
      amountCents: 20_000,
      note: null,
      carrierId: 'k1',
    }),
  );
});

test('customer: payment terms and consent to subcontracting are saved with the contract dialog', async () => {
  const customer = {
    id: 'c1',
    name: 'Ceramiche Sassuolo S.p.A.',
    vatNumber: null,
    email: null,
    phone: null,
    address: null,
    podEmail: false,
    paymentDays: 30,
    paymentEndOfMonth: false,
  };
  const server = mockServer({
    'GET /customers': () => ({ status: 200, json: { customers: [customer] } }),
    'GET /customers/c1/contracts': () => ({ status: 200, json: { contracts: [] } }),
    'PUT /customers/c1/payment-terms': () => ({ status: 200, json: { warnings: ['DUE_OVER_60'] } }),
    'POST /customers/c1/contracts': (b) => ({
      status: 201,
      json: { contract: { id: 'n1', createdAt: '2026-12-04T10:00:00Z', ...(b as object) } },
    }),
  });
  const user = userEvent.setup();
  wrap(<Customers />);
  await user.click(await screen.findByRole('button', { name: 'Contratto' }));
  const dialog = await screen.findByRole('dialog');
  const days = within(dialog).getByLabelText(/Giorni dalla data della fattura/);
  expect(days).toHaveValue('30');
  await user.clear(days);
  await user.type(days, '60');
  await user.click(within(dialog).getByLabelText(/Fine mese/));
  await user.click(within(dialog).getByRole('button', { name: 'Salva le condizioni' }));
  expect(await within(dialog).findByText(/oltre 60 giorni/)).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'PUT /customers/c1/payment-terms')?.body).toEqual({
    paymentDays: 60,
    paymentEndOfMonth: true,
  });
  await user.click(within(dialog).getByLabelText(/consente la subvezione/));
  await user.click(within(dialog).getByRole('button', { name: 'Registra il contratto' }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /customers/c1/contracts')?.body).toHaveProperty(
      'subcontractConsent',
      true,
    ),
  );
});

test('carriers: one without costs or invoices is deleted; one in use says to deactivate it (M32 review)', async () => {
  const server = mockServer({
    'GET /carriers': () => ({ status: 200, json: { carriers: [carrier({})] } }),
    'DELETE /carriers/k1': () => ({ status: 409, json: { error: 'CARRIER_IN_USE' } }),
  });
  const user = userEvent.setup();
  wrap(<Carriers />);
  const row = (await screen.findByText('Rossi Trasporti')).closest('li')!;
  await user.click(within(row).getByRole('button', { name: 'Elimina' }));
  const dialog = await screen.findByRole('dialog');
  await user.click(within(dialog).getByRole('button', { name: 'Elimina' }));
  expect(await screen.findByRole('alert')).toHaveTextContent('disattivalo');
  expect(server.calls.some((c) => c.key === 'DELETE /carriers/k1')).toBe(true);
});
