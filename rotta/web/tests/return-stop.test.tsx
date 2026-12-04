import { afterEach, expect, test, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import type { Me } from '@/api/schemas';
import { StopKind } from '@/api/trip-schemas';
import { I18nProvider } from '@/i18n/I18n';
import { TripDetailPage } from '@/pages/TripDetail';
import { TripEditor } from '@/pages/TripEditor';
import { DepotSettings } from '@/settings/Depot';
import { ME, mockServer, renderWithQuery } from './helpers';

/** „Rientro in sede“ (SPEC инв. 89): адресът в Impostazioni, редът в редактора, видът в курса. */
afterEach(() => vi.unstubAllGlobals());

const emptyDepot = {
  address: null,
  postalCode: null,
  city: null,
  province: null,
  country: 'IT',
  autoReturn: false,
};
const depot = {
  address: 'Via del Lavoro 8',
  postalCode: '40056',
  city: 'Valsamoggia',
  province: 'BO',
  country: 'IT',
  autoReturn: true,
};
const profile = {
  name: 'Trasporti Esempio Srl',
  vatNumber: 'IT01234567890',
  legalName: 'Trasporti Esempio S.r.l.',
  taxCode: null,
  address: 'Via Emilia 120',
  postalCode: '40026',
  city: 'Imola',
  province: 'BO',
  country: 'IT',
  phone: null,
  email: null,
  pec: null,
  alboNumber: null,
  iban: null,
  reaOffice: null,
  reaNumber: null,
};

const settings = (me: Me) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter>
          <DepotSettings />
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('89: the admin copies the legal seat, turns on the automatic return and saves', async () => {
  const server = mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot: emptyDepot } }),
    'GET /company-profile': () => ({ status: 200, json: { profile } }),
    'PUT /company-depot': (b) => ({
      status: 200,
      json: { depot: { ...emptyDepot, ...(b as object) } },
    }),
  });
  settings({ ...ME, role: 'ADMIN' } as Me);
  await userEvent.click(await screen.findByRole('button', { name: 'Copia dalla sede legale' }));
  expect(screen.getByLabelText('Indirizzo')).toHaveValue('Via Emilia 120');
  await userEvent.click(screen.getByLabelText('Aggiungi il rientro a ogni nuovo viaggio'));
  await userEvent.click(screen.getByRole('button', { name: 'Salva la sede' }));
  expect(await screen.findByText('Sede salvata.')).toBeInTheDocument();
  expect(server.calls.find((c) => c.key === 'PUT /company-depot')?.body).toEqual({
    address: 'Via Emilia 120',
    postalCode: '40026',
    city: 'Imola',
    province: 'BO',
    country: 'IT',
    autoReturn: true,
  });
  expect(screen.getByText(/app 0\.2\.6/)).toBeInTheDocument();
});

test('89: without an address the automatic return is refused with a clear message', async () => {
  mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot: emptyDepot } }),
    'GET /company-profile': () => ({ status: 200, json: { profile } }),
    'PUT /company-depot': () => ({ status: 422, json: { error: 'DEPOT_MISSING' } }),
  });
  settings({ ...ME, role: 'ADMIN' } as Me);
  await userEvent.click(await screen.findByLabelText('Aggiungi il rientro a ogni nuovo viaggio'));
  await userEvent.click(screen.getByRole('button', { name: 'Salva la sede' }));
  expect(
    await screen.findByText('Per il rientro automatico serve l’indirizzo della sede.'),
  ).toBeInTheDocument();
});

test('89: a dispatcher reads the depot but cannot change it', async () => {
  mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot } }),
    'GET /company-profile': () => ({ status: 200, json: { profile } }),
  });
  settings({ ...ME, role: 'DISPATCHER' } as Me);
  expect(await screen.findByLabelText('Indirizzo')).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Salva la sede' })).not.toBeInTheDocument();
});

const editor = (path: string) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/viaggi/nuovo" element={<TripEditor />} />
            <Route path="/viaggi/:id/modifica" element={<TripEditor />} />
            <Route path="/viaggi/:id" element={<p>saved</p>} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

async function fillStops() {
  const names = await screen.findAllByLabelText('Nome sulla fermata');
  const addresses = screen.getAllByLabelText('Indirizzo');
  for (const [i, n] of names.entries()) {
    await userEvent.type(n, `Ditta ${i + 1}`);
    await userEvent.type(addresses[i]!, `Via Roma ${i + 1}`);
  }
}

test('89: a new trip ends with the return when the company has it on; it can be removed', async () => {
  const server = mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot } }),
    'POST /trips': () => ({ status: 201, json: { trip: { id: 't1' } } }),
  });
  editor('/viaggi/nuovo?d=2026-12-08');
  const toggle = await screen.findByRole('checkbox', {
    name: 'Finisci il viaggio con il rientro in sede',
  });
  expect(toggle).toBeChecked();
  expect(screen.getByText(/Via del Lavoro 8, 40056 Valsamoggia/)).toBeInTheDocument();
  await fillStops();
  await userEvent.click(toggle);
  await userEvent.click(screen.getByRole('button', { name: /Salva viaggio/ }));
  await vi.waitFor(() => expect(server.calls.some((c) => c.key === 'POST /trips')).toBe(true));
  const body = server.calls.find((c) => c.key === 'POST /trips')?.body as Record<string, unknown>;
  expect(body.returnToBase).toBe(false);
});

test('89: without a depot address the return cannot be added and the editor says where to set it', async () => {
  const server = mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot: emptyDepot } }),
    'POST /trips': () => ({ status: 201, json: { trip: { id: 't1' } } }),
  });
  editor('/viaggi/nuovo?d=2026-12-08');
  const toggle = await screen.findByRole('checkbox', {
    name: 'Finisci il viaggio con il rientro in sede',
  });
  expect(toggle).toBeDisabled();
  expect(toggle).not.toBeChecked();
  expect(screen.getByRole('link', { name: 'Imposta la sede' })).toHaveAttribute(
    'href',
    '/impostazioni',
  );
  await fillStops();
  await userEvent.click(screen.getByRole('button', { name: /Salva viaggio/ }));
  await vi.waitFor(() => expect(server.calls.some((c) => c.key === 'POST /trips')).toBe(true));
  const body = server.calls.find((c) => c.key === 'POST /trips')?.body as Record<string, unknown>;
  expect(body.returnToBase).toBe(false);
});

const stop = (id: string, seq: number, over: Record<string, unknown> = {}) => ({
  id,
  seq,
  kind: 'DELIVERY',
  customerId: null,
  name: `Fermata ${seq}`,
  address: 'Via Roma 1',
  city: 'Modena',
  postalCode: null,
  province: 'MO',
  country: 'IT',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  notes: null,
  goodsDescription: null,
  packageCount: null,
  expectedCents: null,
  collectedCents: null,
  status: 'PENDING',
  outcomeCode: null,
  outcomeNote: null,
  completedAt: null,
  podEmailedAt: null,
  delayReason: null,
  delayNote: null,
  delayAt: null,
  delayEtaAt: null,
  parcels: [],
  attachments: [],
  needs: [],
  loadingDm: null,
  readVersion: null,
  version: 0,
  ...over,
});
const home = (over: Record<string, unknown> = {}) =>
  stop('home', 3, {
    kind: 'RETURN',
    name: 'Trasporti Esempio Srl',
    address: 'Via del Lavoro 8',
    city: 'Valsamoggia',
    province: 'BO',
    ...over,
  });
const tripWith = (stops: unknown[]) => ({
  trip: {
    id: 't1',
    date: '2026-12-08T00:00:00.000Z',
    reference: null,
    status: 'PLANNED',
    driverId: null,
    vehicleId: null,
    trailerId: null,
    notes: null,
    version: 2,
    driver: null,
    vehicle: null,
    trailer: null,
    stops,
  },
});

test('89: the editor keeps the return out of the stop cards and sends the flag only when changed', async () => {
  const trip = tripWith([stop('s1', 1, { kind: 'PICKUP' }), stop('s2', 2), home()]);
  const server = mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot } }),
    'GET /trips/t1': () => ({ status: 200, json: trip }),
    'PUT /trips/t1': () => ({ status: 200, json: { trip: { id: 't1' } } }),
  });
  editor('/viaggi/t1/modifica');
  const toggle = await screen.findByRole('checkbox', {
    name: 'Finisci il viaggio con il rientro in sede',
  });
  expect(toggle).toBeChecked();
  expect(screen.getAllByLabelText('Nome sulla fermata')).toHaveLength(2);
  await userEvent.click(screen.getByRole('button', { name: /Salva viaggio/ }));
  await vi.waitFor(() => expect(server.calls.some((c) => c.key === 'PUT /trips/t1')).toBe(true));
  const first = server.calls.find((c) => c.key === 'PUT /trips/t1')?.body as {
    returnToBase?: boolean;
    stops: { id?: string }[];
  };
  expect('returnToBase' in first).toBe(false);
  expect(first.stops.map((s) => s.id)).toEqual(['s1', 's2']);
});

test('89: an arrived return stays and cannot be removed', async () => {
  mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot } }),
    'GET /trips/t1': () => ({
      status: 200,
      json: tripWith([stop('s1', 1, { status: 'DONE' }), home({ status: 'DONE' })]),
    }),
  });
  editor('/viaggi/t1/modifica');
  expect(await screen.findByText('L’autista è già rientrato in sede.')).toBeInTheDocument();
  expect(
    screen.getByRole('checkbox', { name: 'Finisci il viaggio con il rientro in sede' }),
  ).toBeDisabled();
});

test('89: a closed trip gets no return: the switch is locked and says why', async () => {
  const closed = tripWith([stop('s1', 1, { status: 'DONE' })]);
  mockServer({
    'GET /company-depot': () => ({ status: 200, json: { depot } }),
    'GET /trips/t1': () => ({
      status: 200,
      json: { trip: { ...closed.trip, status: 'COMPLETED' } },
    }),
  });
  editor('/viaggi/t1/modifica');
  const toggle = await screen.findByRole('checkbox', {
    name: 'Finisci il viaggio con il rientro in sede',
  });
  expect(toggle).toBeDisabled();
  expect(toggle).not.toBeChecked();
  expect(
    screen.getByText('Il viaggio è chiuso: il rientro non si aggiunge più.'),
  ).toBeInTheDocument();
});

test('89: the trip page names the return and offers no POD for it', async () => {
  mockServer({
    'GET /trips/t1': () => ({
      status: 200,
      json: tripWith([stop('s1', 1, { status: 'DONE' }), home({ status: 'DONE' })]),
    }),
  });
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={{ ...ME, role: 'DISPATCHER' } as Me}>
        <MemoryRouter initialEntries={['/viaggi/t1']}>
          <Routes>
            <Route path="/viaggi/:id" element={<TripDetailPage />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );
  const row = (await screen.findByRole('heading', { name: 'Trasporti Esempio Srl' })).closest(
    'li',
  )!;
  expect(within(row).getByText('Rientro in sede')).toBeInTheDocument();
  expect(within(row).queryByText('Prova di consegna (PDF)')).not.toBeInTheDocument();
  expect(StopKind.parse('RETURN')).toBe('RETURN');
});
