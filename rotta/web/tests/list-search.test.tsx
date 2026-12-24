import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Deadlines } from '@/pages/Deadlines';
import { Drivers } from '@/pages/Drivers';
import { Fleet } from '@/pages/Fleet';
import { Invoices } from '@/pages/Invoices';
import { Margins } from '@/pages/Margins';
import { Trips } from '@/pages/Trips';
import type { Me } from '@/api/schemas';
import { todayIso } from '@/lib/format';
import { ME, mockServer, renderWithQuery } from './helpers';

/** The search box on the office lists filters the loaded rows; nothing goes to the server. */
afterEach(() => vi.unstubAllGlobals());

const wrap = (ui: ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter>{ui}</MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

const search = (text: string) =>
  userEvent.type(screen.getByRole('searchbox', { name: 'Cerca' }), text);

const person = (id: string, firstName: string, lastName: string) => ({ id, firstName, lastName });
const trip = (id: string, reference: string, driver: ReturnType<typeof person>, plate: string) => ({
  id,
  date: `${todayIso()}T00:00:00.000Z`,
  reference,
  status: 'PLANNED',
  driverId: driver.id,
  vehicleId: `v-${id}`,
  trailerId: null,
  notes: null,
  version: 1,
  driver,
  vehicle: { id: `v-${id}`, plate },
  _count: { stops: 2 },
});
const driver = (id: string, firstName: string, lastName: string, email: string | null) => ({
  id,
  firstName,
  lastName,
  phone: null,
  locale: 'it',
  active: true,
  account: email ? { email, mustChangePassword: false, locked: false } : null,
});
const invoice = (id: string, number: string, customer: string) => ({
  id,
  status: 'ISSUED',
  number,
  issueDate: '2026-12-02',
  dueDate: null,
  paymentMethod: 'MP05',
  bollo: false,
  splitPayment: false,
  bolloSuggested: false,
  causale: null,
  taxableCents: 45_000,
  vatCents: 9_900,
  totalCents: 54_900,
  customer: { id: `c-${id}`, name: customer },
  fileName: null,
  issuedAt: '2026-12-02T10:00:00.000Z',
  sentAt: null,
  paidAt: null,
  dueCents: 0,
  paidCents: 0,
  outstandingCents: 0,
  payments: [] as { id: string; paidOn: string; amountCents: number; note: string | null }[],
  warnings: [] as string[],
  lines: [],
  fuelPending: false,
  problems: [],
});

test('trips: driver, plate and reference in any order and case; no match names the searched period', async () => {
  const server = mockServer({
    'GET /trips': () => ({
      status: 200,
      json: {
        trips: [
          trip('t1', 'BO-17', person('d1', 'Mario', 'Rossi'), 'FX123AB'),
          trip('t2', 'MO-4', person('d2', 'Luca', 'Bianchi'), 'GG456CD'),
        ],
      },
    }),
  });
  wrap(<Trips />);
  expect(await screen.findByText('BO-17')).toBeInTheDocument();
  await search('rossi fx 123');
  expect(screen.getByText('BO-17')).toBeInTheDocument();
  expect(screen.queryByText('MO-4')).not.toBeInTheDocument();
  await userEvent.clear(screen.getByRole('searchbox', { name: 'Cerca' }));
  await search('Verdi');
  expect(screen.getByText(/Nessun risultato per «Verdi»/)).toHaveTextContent('periodo scelto');
  expect(server.calls.filter((c) => c.key === 'GET /trips')).toHaveLength(1);
});

test('drivers: found by email and by the truck they drive today', async () => {
  mockServer({
    'GET /drivers': () => ({
      status: 200,
      json: {
        drivers: [
          driver('d1', 'Mario', 'Rossi', 'mario@trasporti.it'),
          driver('d2', 'Luca', 'Bianchi', null),
        ],
      },
    }),
    'GET /vehicle-assignments': () => ({
      status: 200,
      json: {
        assignments: [
          {
            id: 'a1',
            driverId: 'd2',
            vehicleId: 'v1',
            plate: 'GG456CD',
            fromDate: todayIso(),
            toDate: null,
          },
        ],
      },
    }),
  });
  wrap(<Drivers />);
  expect(await screen.findByText('Mario Rossi')).toBeInTheDocument();
  await search('gg456');
  expect(await screen.findByText('Luca Bianchi')).toBeInTheDocument();
  expect(screen.queryByText('Mario Rossi')).not.toBeInTheDocument();
  await userEvent.clear(screen.getByRole('searchbox', { name: 'Cerca' }));
  await search('MARIO@');
  expect(screen.getByText('Mario Rossi')).toBeInTheDocument();
  expect(screen.queryByText('Luca Bianchi')).not.toBeInTheDocument();
});

test('fleet: by plate or description', async () => {
  mockServer({
    'GET /vehicles': () => ({
      status: 200,
      json: {
        items: [
          { id: 'v1', plate: 'FX123AB', description: 'Volvo FH frigo', active: true },
          { id: 'v2', plate: 'GG456CD', description: 'Iveco S-Way', active: true },
        ],
      },
    }),
    'GET /drivers': () => ({ status: 200, json: { drivers: [] } }),
    'GET /vehicle-assignments': () => ({ status: 200, json: { assignments: [] } }),
  });
  wrap(<Fleet />);
  expect(await screen.findByText('FX123AB')).toBeInTheDocument();
  await search('iveco');
  expect(screen.getByText('GG456CD')).toBeInTheDocument();
  expect(screen.queryByText('FX123AB')).not.toBeInTheDocument();
});

test('deadlines: by type and subject; the empty state says it is the search, not the list', async () => {
  const item = (id: string, kind: string, label: string) => ({
    id,
    kind,
    label: null,
    dueOn: '2026-12-20',
    daysLeft: 18,
    repeatDays: null,
    subject: { type: 'VEHICLE', label, active: true },
  });
  mockServer({
    'GET /deadlines': () => ({
      status: 200,
      json: { items: [item('d1', 'REVISIONE', 'FX123AB'), item('d2', 'ASSICURAZIONE', 'GG456CD')] },
    }),
  });
  wrap(<Deadlines />);
  expect(await screen.findByText('Revisione')).toBeInTheDocument();
  await search('assicur');
  expect(screen.getByText('Assicurazione')).toBeInTheDocument();
  expect(screen.queryByText('Revisione')).not.toBeInTheDocument();
  await search('zzz');
  expect(screen.getByText('Nessun risultato per «assicurzzz».')).toBeInTheDocument();
});

test('invoices: by customer, number or state', async () => {
  mockServer({
    'GET /invoices': () => ({
      status: 200,
      json: {
        invoices: [
          invoice('i1', '1/2026', 'Ceramiche Sassuolo S.p.A.'),
          invoice('i2', '2/2026', 'Logistica Emilia Srl'),
        ],
      },
    }),
  });
  wrap(<Invoices />);
  expect(await screen.findByText('Ceramiche Sassuolo S.p.A.')).toBeInTheDocument();
  await search('emilia');
  expect(screen.getByText('2/2026')).toBeInTheDocument();
  expect(screen.queryByText('1/2026')).not.toBeInTheDocument();
});

test('margins: the tables filter, the period totals stay', async () => {
  const row = (id: string, reference: string, name: string, priceCents: number) => ({
    id,
    date: '2026-12-01',
    reference,
    customer: { id: `c-${id}`, name },
    priceCents,
    km: 100,
    totalCostCents: 5_000,
    marginCents: priceCents - 5_000,
    marginPermille: 500,
    revenuePerKmCents: 100,
    costPerKmCents: 50,
  });
  const cust = (id: string, name: string, revenueCents: number) => ({
    customerId: `c-${id}`,
    name,
    trips: 1,
    revenueCents,
    costCents: 5_000,
    marginCents: revenueCents - 5_000,
  });
  mockServer({
    'GET /reports/margin': () => ({
      status: 200,
      json: {
        rows: [row('t1', 'BO-17', 'Ceramiche', 10_000), row('t2', 'MO-4', 'Logistica', 20_000)],
        totals: {
          trips: 2,
          unpriced: 0,
          revenueCents: 30_000,
          costCents: 10_000,
          marginCents: 20_000,
        },
        byCustomer: [cust('t1', 'Ceramiche', 10_000), cust('t2', 'Logistica', 20_000)],
        byVehicle: [],
        trailers: [],
        truncated: false,
      },
    }),
  });
  wrap(<Margins />);
  expect(await screen.findByText('Per cliente')).toBeInTheDocument();
  await search('ceramiche');
  expect(screen.queryByText('Logistica')).not.toBeInTheDocument();
  expect(screen.getAllByText('Ceramiche')).toHaveLength(2);
  expect(screen.getByText(/300,00/)).toBeInTheDocument();
});

test('trips: the period can be chosen; a reversed or too long one is said and not asked (M24)', async () => {
  const server = mockServer({ 'GET /trips': () => ({ status: 200, json: { trips: [] } }) });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={ME as Me}>
        <MemoryRouter>
          <Trips />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  expect(await screen.findByText(/Nessun viaggio dal/)).toBeInTheDocument();
  const to = screen.getByLabelText('Al');
  fireEvent.change(screen.getByLabelText('Dal'), { target: { value: '2026-01-10' } });
  fireEvent.change(to, { target: { value: '2026-01-01' } });
  expect(to).toHaveAttribute('aria-invalid', 'true');
  fireEvent.change(to, { target: { value: '2026-03-01' } });
  expect(screen.getByText('Scegli un periodo di 30 giorni al massimo.')).toBeInTheDocument();
  fireEvent.change(to, { target: { value: '2026-02-05' } });
  await vi.waitFor(() =>
    expect(server.calls.some((c) => c.search === '?from=2026-01-10&to=2026-02-05')).toBe(true),
  );
  expect(server.calls.filter((c) => c.key === 'GET /trips')).toHaveLength(2);
});
