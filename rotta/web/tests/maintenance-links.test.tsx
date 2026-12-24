import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Deadlines } from '@/pages/Deadlines';
import { Margins } from '@/pages/Margins';
import { Reports } from '@/pages/Reports';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Maintenance in the other pages (SPEC inv. 94): km deadlines, margin per vehicle, the report button. */
afterEach(() => vi.unstubAllGlobals());

const MANAGER = ME as Me;
const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const V1 = '7d0e8a52-3f4b-4c6e-9a1d-2b5c8e7f0a13';

function Probe() {
  const state = useLocation().state as { fromReport?: object } | null;
  return <pre data-testid="probe">{JSON.stringify(state?.fromReport ?? null)}</pre>;
}
const wrap = (me: Me, ui: React.ReactNode) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={ui} />
            <Route path="/manutenzione" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

const deadline = (o: object) => ({
  id: 'd1',
  kind: 'TAGLIANDO',
  label: null,
  dueOn: '2027-06-20',
  daysLeft: 200,
  repeatDays: null,
  dueKm: null,
  repeatKm: null,
  kmLeft: null,
  subject: { type: 'VEHICLE', label: 'AB123CD', active: true },
  ...o,
});

test('a km deadline is overdue by km even with a far date; “Done” works for a km repeat', async () => {
  const server = mockServer({
    'GET /deadlines': () => ({
      status: 200,
      json: {
        items: [
          deadline({ id: 'k1', dueKm: 183_000, repeatKm: 30_000, kmLeft: -400 }),
          deadline({ id: 'k2', kind: 'REVISIONE', dueKm: 190_000, kmLeft: 800 }),
        ],
      },
    }),
    'POST /deadlines/k1/done': () => ({ status: 409, json: { error: 'NO_ODOMETER' } }),
  });
  wrap(MANAGER, <Deadlines />);
  const overdue = (await screen.findByRole('heading', { name: 'Scadute' })).closest('section')!;
  expect(overdue).toHaveTextContent('Tagliando');
  expect(overdue).toHaveTextContent('superati di 400 km');
  const soon = screen.getByRole('heading', { name: /Entro 30 giorni/ }).closest('section')!;
  expect(soon).toHaveTextContent('mancano 800 km');
  expect(soon).toHaveTextContent('190.000 km');
  expect(within(soon).queryByRole('button', { name: /Fatto/ })).not.toBeInTheDocument();
  await userEvent.click(within(overdue).getByRole('button', { name: /Fatto/ }));
  expect(await within(overdue).findByRole('alert')).toHaveTextContent(/km/);
  expect(server.calls.some((c) => c.key === 'POST /deadlines/k1/done')).toBe(true);
});

test('a new deadline takes km only for a vehicle', async () => {
  const server = mockServer({
    'GET /deadlines': () => ({ status: 200, json: { items: [] } }),
    'GET /vehicles': () => ({
      status: 200,
      json: { items: [{ id: V1, plate: 'AB123CD', description: null, active: true }] },
    }),
    'GET /trailers': () => ({ status: 200, json: { items: [] } }),
    'GET /drivers': () => ({ status: 200, json: { drivers: [] } }),
    'POST /deadlines': () => ({ status: 201, json: { item: { id: 'x' } } }),
  });
  wrap(MANAGER, <Deadlines />);
  await userEvent.click(await screen.findByRole('button', { name: /Nuova scadenza/ }));
  const dialog = await screen.findByRole('dialog', { name: 'Nuova scadenza' });
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Autisti' }));
  expect(within(dialog).queryByLabelText(/a km/)).not.toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('radio', { name: 'Mezzi' }));
  await userEvent.selectOptions(within(dialog).getByLabelText('Mezzo, rimorchio o autista'), V1);
  await userEvent.selectOptions(within(dialog).getByLabelText('Tipo'), 'TAGLIANDO');
  await userEvent.type(within(dialog).getByLabelText(/a km/), '210000');
  await userEvent.type(within(dialog).getByLabelText('Si ripete ogni (km)'), '30000');
  await userEvent.click(within(dialog).getByRole('button', { name: /Nuova scadenza/ }));
  await vi.waitFor(() =>
    expect(server.calls.find((c) => c.key === 'POST /deadlines')?.body).toMatchObject({
      kind: 'TAGLIANDO',
      vehicleId: V1,
      dueKm: 210_000,
      repeatKm: 30_000,
    }),
  );
});

test('the margin per vehicle counts the maintenance, also without trips', async () => {
  mockServer({
    'GET /reports/margin': () => ({
      status: 200,
      json: {
        rows: [],
        totals: { trips: 0, unpriced: 0, revenueCents: 0, costCents: 0, marginCents: 0 },
        byCustomer: [],
        byVehicle: [
          {
            vehicleId: V1,
            plate: 'AB123CD',
            trips: 0,
            revenueCents: 0,
            tripCostCents: 0,
            maintenanceCents: 48_000,
            fuelCardCents: 0,
            tollCents: 0,
            dieselMl: 0,
            dieselMlPer100Km: null,
            overlap: [],
            marginCents: -48_000,
          },
        ],
        trailers: [{ trailerId: 'r1', plate: 'XA111BB', maintenanceCents: 23_050 }],
        truncated: false,
      },
    }),
  });
  wrap(MANAGER, <Margins />);
  const panel = (await screen.findByRole('heading', { name: 'Per mezzo' })).closest('section')!;
  const row = within(panel).getByText('AB123CD').closest('tr')!;
  expect(row).toHaveTextContent('480,00');
  expect(within(row).getAllByText(/-480,00/)[0]).toHaveClass('text-danger');
  expect(panel).toHaveTextContent('XA111BB');
  expect(panel).toHaveTextContent('230,50');
});

const checklist = (o: object) => ({
  id: 'r2',
  kind: 'CHECKLIST',
  driver: { id: 'd1', name: 'Mario Rossi' },
  trip: {
    id: 't1',
    reference: 'RT-12',
    date: '2026-12-03',
    vehicle: { id: V1, plate: 'AB123CD' },
  },
  stop: null,
  meta: { issues: 2, critical: 1 },
  note: null,
  failedItems: [
    { text: 'Freni', critical: true, note: 'rumore' },
    { text: 'Luci', critical: false, note: null },
  ],
  reportedAt: '2026-12-03T23:30:00.000Z',
  takenAt: null,
  takenBy: null,
  maintenanceId: null,
  ...o,
});

test('“Crea intervento” carries the vehicle, the Rome day and the failed items', async () => {
  mockServer({
    'GET /reports': () => ({ status: 200, json: { reports: [checklist({})], next: null } }),
    'GET /reports/summary': () => ({ status: 200, json: { open: 1 } }),
  });
  wrap(MANAGER, <Reports />);
  await userEvent.click(await screen.findByRole('link', { name: 'Crea intervento' }));
  const state = JSON.parse((await screen.findByTestId('probe')).textContent!) as object;
  expect(state).toEqual({
    reportId: 'r2',
    vehicleId: V1,
    date: '2026-12-04',
    // The driver's free-text notes stay in the report (data minimisation); only the item labels are copied.
    text: 'Freni; Luci',
  });
});

test('a linked report says so; a dispatcher gets no maintenance button', async () => {
  mockServer({
    'GET /reports': () => ({
      status: 200,
      json: { reports: [checklist({ maintenanceId: 'm1' })], next: null },
    }),
    'GET /reports/summary': () => ({ status: 200, json: { open: 1 } }),
  });
  const { unmount } = wrap(MANAGER, <Reports />);
  expect(await screen.findByRole('link', { name: 'Intervento registrato' })).toHaveAttribute(
    'href',
    '/manutenzione',
  );
  expect(screen.queryByRole('link', { name: 'Crea intervento' })).not.toBeInTheDocument();
  unmount();
  mockServer({
    'GET /reports': () => ({ status: 200, json: { reports: [checklist({})], next: null } }),
    'GET /reports/summary': () => ({ status: 200, json: { open: 1 } }),
  });
  wrap(DISPATCHER, <Reports />);
  expect(await screen.findByText('Controllo del mezzo')).toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'Crea intervento' })).not.toBeInTheDocument();
});
