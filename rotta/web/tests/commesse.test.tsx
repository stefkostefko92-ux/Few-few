import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Commesse } from '@/pages/Commesse';
import { CommessaEditor } from '@/commesse/CommessaEditor';
import { TripEditor } from '@/pages/TripEditor';
import { draftOf, mergeStops } from '@/editor/model';
import type { Me, Stop } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Commesse в уеба (SPEC инв. 84): списъкът, редакторът, вносът и изборът в курса. */
afterEach(() => vi.unstubAllGlobals());

const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const VIEWER = { ...ME, role: 'VIEWER' } as Me;

const planStop = (kind: 'PICKUP' | 'DELIVERY', city: string, o: object = {}) => ({
  id: `${kind}-${city}`,
  seq: kind === 'PICKUP' ? 1 : 2,
  kind,
  customerId: null,
  name: `${city} Srl`,
  address: `Via ${city} 1`,
  city,
  postalCode: null,
  province: null,
  country: 'IT',
  windowFrom: null,
  windowTo: null,
  requiredAt: null,
  notes: null,
  goodsDescription: 'Piastrelle',
  packageCount: 12,
  consignorName: null,
  consignorAddress: null,
  consigneeName: null,
  packaging: null,
  marks: null,
  dangerousGoods: null,
  grossWeightGrams: null,
  expectedCents: null,
  ...o,
});

const commessa = (o: Record<string, unknown> = {}) => ({
  id: 'k1',
  number: 7,
  year: 2026,
  code: '7/2026',
  state: 'DA_PIANIFICARE',
  status: 'OPEN',
  reference: 'PO-551',
  loadDate: '2026-12-10T00:00:00.000Z',
  deliveryDate: null,
  priceCents: 45000,
  notes: null,
  tripId: null,
  version: 1,
  customerId: 'cu1',
  customer: { id: 'cu1', name: 'Ceramiche Rossi' },
  trip: null,
  stops: [planStop('PICKUP', 'Sassuolo'), planStop('DELIVERY', 'Milano')],
  ...o,
});

const K2 = commessa({
  id: 'k2',
  number: 8,
  code: '8/2026',
  reference: 'PO-552',
  loadDate: '2026-12-08T00:00:00.000Z',
  priceCents: 30000,
  stops: [planStop('PICKUP', 'Fiorano'), planStop('DELIVERY', 'Torino')],
});
const K3 = commessa({
  id: 'k3',
  number: 9,
  code: '9/2026',
  state: 'PIANIFICATA',
  tripId: 't9',
  trip: {
    id: 't9',
    date: '2026-12-09T00:00:00.000Z',
    status: 'PLANNED',
    reference: null,
    driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
    vehicle: { id: 'v1', plate: 'AB123CD' },
  },
});

const CUSTOMERS = {
  customers: [
    {
      id: 'cu1',
      name: 'Ceramiche Rossi',
      vatNumber: null,
      email: null,
      phone: null,
      address: null,
      podEmail: false,
    },
  ],
};

function Probe() {
  const l = useLocation();
  return <p data-testid="at">{l.pathname + l.search}</p>;
}

const at = (path: string, me: Me = DISPATCHER, trip = <Probe />) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/commesse" element={<Commesse />} />
            <Route path="/commesse/nuova" element={<CommessaEditor />} />
            <Route path="/commesse/:id" element={<CommessaEditor />} />
            <Route path="/viaggi/nuovo" element={trip} />
            <Route path="/viaggi/:id/modifica" element={<TripEditor />} />
            <Route path="/viaggi/:id" element={<Probe />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

test('84: the list shows the computed state; only free commesse can be picked for a new trip', async () => {
  mockServer({
    'GET /commesse': () => ({ status: 200, json: { commesse: [commessa(), K2, K3] } }),
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
  });
  at('/commesse');
  const planned = (await screen.findByText('9/2026')).closest('tr')!;
  expect(planned).toHaveTextContent('Pianificata');
  expect(planned).toHaveTextContent('Mario Rossi');
  expect(within(planned).queryByRole('checkbox')).toBeNull();
  expect(screen.getByText('7/2026').closest('tr')).toHaveTextContent('Sassuolo → Milano');
  expect(screen.getByRole('button', { name: 'Crea viaggio' })).toBeDisabled();

  await userEvent.click(screen.getByRole('checkbox', { name: 'Seleziona la commessa 7/2026' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Seleziona la commessa 8/2026' }));
  expect(screen.getByText('2 selezionate')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Crea viaggio' }));
  // Най-ранното товарене е първо и дава деня на курса.
  expect(screen.getByTestId('at')).toHaveTextContent('/viaggi/nuovo?commesse=k2,k1&d=2026-12-08');
});

test('84: a viewer only reads — no selection, no new commessa, no import', async () => {
  mockServer({
    'GET /commesse': () => ({ status: 200, json: { commesse: [commessa()] } }),
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
  });
  at('/commesse', VIEWER);
  expect(await screen.findByText('7/2026')).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).toBeNull();
  expect(screen.queryByRole('link', { name: 'Nuova commessa' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Importa CSV' })).toBeNull();
});

test('84: the editor checks customer, delivery and dates; times follow the load and delivery days', async () => {
  const server = mockServer({
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'POST /commesse': () => ({ status: 201, json: { commessa: commessa() } }),
    'GET /commesse': () => ({ status: 200, json: { commesse: [commessa()] } }),
  });
  at('/commesse/nuova');
  await screen.findAllByRole('option', { name: 'Ceramiche Rossi' });
  const save = screen.getByRole('button', { name: 'Salva commessa' });
  await userEvent.click(save);
  expect(await screen.findByText('Scegli il cliente.')).toBeInTheDocument();

  await userEvent.selectOptions(screen.getByLabelText('Cliente che ordina'), 'cu1');
  fireEvent.change(screen.getByLabelText('Data di carico'), { target: { value: '2026-12-10' } });
  fireEvent.change(screen.getByLabelText('Data di consegna (facoltativa)'), {
    target: { value: '2026-12-09' },
  });
  const names = screen.getAllByLabelText('Nome sulla fermata');
  const addresses = screen.getAllByLabelText('Indirizzo');
  await userEvent.type(names[0]!, 'Ceramiche Rossi');
  await userEvent.type(addresses[0]!, 'Via Radici 3, Sassuolo');
  await userEvent.type(names[1]!, 'Edilizia Bianchi');
  await userEvent.type(addresses[1]!, 'Via Torino 8, Milano');
  await userEvent.type(screen.getAllByLabelText('Entro le')[1]!, '17:00');
  await userEvent.type(screen.getByLabelText('Prezzo concordato (IVA esclusa)'), '450');
  await userEvent.click(save);
  expect(
    await screen.findByText('La consegna non può essere prima del carico.'),
  ).toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'POST /commesse')).toBe(false);

  fireEvent.change(screen.getByLabelText('Data di consegna (facoltativa)'), {
    target: { value: '2026-12-11' },
  });
  await userEvent.click(save);
  expect(await screen.findByText('7/2026')).toBeInTheDocument();
  const post = server.calls.find((c) => c.key === 'POST /commesse');
  expect(post?.body).toMatchObject({
    customerId: 'cu1',
    loadDate: '2026-12-10',
    deliveryDate: '2026-12-11',
    priceCents: 45000,
  });
  const stops = (post?.body as { stops: Record<string, unknown>[] }).stops;
  expect(stops.map((s) => s.kind)).toEqual(['PICKUP', 'DELIVERY']);
  expect(stops.every((s) => !('id' in s))).toBe(true);
  // 17:00 в Рим на деня на доставката (CET = UTC+1).
  expect(stops[1]!.requiredAt).toBe('2026-12-11T16:00:00.000Z');
});

test('84: a commessa needs at least one delivery', async () => {
  const server = mockServer({ 'GET /customers': () => ({ status: 200, json: CUSTOMERS }) });
  at('/commesse/nuova');
  await screen.findAllByRole('option', { name: 'Ceramiche Rossi' });
  await userEvent.selectOptions(screen.getByLabelText('Cliente che ordina'), 'cu1');
  fireEvent.change(screen.getByLabelText('Data di carico'), { target: { value: '2026-12-10' } });
  const removes = screen.getAllByRole('button', { name: 'Togli fermata' });
  await userEvent.click(removes[1]!);
  await userEvent.type(screen.getByLabelText('Nome sulla fermata'), 'Ceramiche Rossi');
  await userEvent.type(screen.getByLabelText('Indirizzo'), 'Via Radici 3, Sassuolo');
  await userEvent.click(screen.getByRole('button', { name: 'Salva commessa' }));
  expect(await screen.findByText('Serve almeno una consegna.')).toBeInTheDocument();
  expect(server.calls.some((c) => c.key === 'POST /commesse')).toBe(false);
});

test('84: a commessa in a trip is read-only here and points to the trip', async () => {
  mockServer({
    'GET /commesse/k3': () => ({ status: 200, json: { commessa: K3 } }),
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
  });
  at('/commesse/k3');
  expect(
    await screen.findByText('In viaggio: le fermate si cambiano nel viaggio.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Apri il viaggio' })).toHaveAttribute(
    'href',
    '/viaggi/t9',
  );
  expect(screen.queryByRole('button', { name: 'Salva commessa' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Elimina' })).toBeNull();
});

test('84: a new trip takes the commesse in order and proposes their customer and total price', async () => {
  const server = mockServer({
    'GET /commesse': () => ({ status: 200, json: { commesse: [commessa(), K2] } }),
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'POST /trips': () => ({ status: 201, json: { trip: { id: 't1' } } }),
  });
  at('/viaggi/nuovo?commesse=k2,k1&d=2026-12-08', DISPATCHER, <TripEditor />);
  const section = (await screen.findByRole('heading', { name: 'Commesse' })).closest('section')!;
  const rows = await within(section).findAllByRole('listitem');
  expect(rows.map((r) => within(r).getByText(/\/2026/).textContent)).toEqual(['8/2026', '7/2026']);
  expect(screen.getByLabelText('Committente (fattura)')).toHaveValue('cu1');
  expect(screen.getByLabelText('Prezzo concordato (IVA esclusa)')).toHaveValue('750,00');
  expect(screen.queryByLabelText('Nome sulla fermata')).toBeNull();

  await userEvent.click(screen.getByRole('button', { name: 'Salva viaggio' }));
  expect(await screen.findByTestId('at')).toHaveTextContent('/viaggi/t1');
  const post = server.calls.find((c) => c.key === 'POST /trips');
  expect(post?.body).toMatchObject({
    date: '2026-12-08',
    commessaIds: ['k2', 'k1'],
    stops: [],
    customerId: 'cu1',
    priceCents: 75000,
  });
});

test('84: in a planned trip a commessa is removed whole; a stop closed by the phone keeps it', async () => {
  const stop = (o: Partial<Stop>): Stop => ({
    ...planStop('DELIVERY', 'Milano'),
    lat: null,
    lng: null,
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
    ...o,
  });
  const ref = { id: 'k1', number: 7, year: 2026, reference: 'PO-551' };
  const trip = (stops: Stop[], commesse: unknown[]) => ({
    trip: {
      id: 't1',
      date: '2026-12-10T00:00:00.000Z',
      reference: null,
      status: 'PLANNED',
      driverId: null,
      vehicleId: null,
      trailerId: null,
      notes: null,
      version: 3,
      customerId: null,
      priceCents: null,
      driver: null,
      vehicle: null,
      trailer: null,
      stops,
      commesse,
    },
  });
  const own = stop({ id: 's1', seq: 1, kind: 'PICKUP', name: 'Magazzino' });
  const fromCommessa = stop({ id: 's2', seq: 2, name: 'Edilizia Bianchi', commessa: ref });
  const server = mockServer({
    'GET /trips/t1': () => ({
      status: 200,
      json: trip(
        [own, fromCommessa],
        [{ ...ref, priceCents: 45000, customer: { id: 'cu1', name: 'Ceramiche Rossi' } }],
      ),
    }),
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'DELETE /trips/t1/commesse/k1': [
      () => ({ status: 409, json: { error: 'STOP_CLOSED' } }),
      () => ({ status: 200, json: trip([own], []) }),
    ],
  });
  at('/viaggi/t1/modifica');
  expect(await screen.findByText('Commessa 7/2026')).toBeInTheDocument();
  expect(screen.getAllByLabelText('Nome sulla fermata')).toHaveLength(2);

  await userEvent.click(screen.getByRole('button', { name: 'Togli 7/2026' }));
  const dialog = screen.getByRole('dialog');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Togli dal viaggio' }));
  expect(
    await screen.findByText(
      'Una fermata di questa commessa è già chiusa dal telefono: la commessa resta nel viaggio.',
    ),
  ).toBeInTheDocument();

  await userEvent.click(screen.getByRole('button', { name: 'Togli 7/2026' }));
  await userEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Togli dal viaggio' }),
  );
  expect(await screen.findByText('Nessuna commessa in questo viaggio.')).toBeInTheDocument();
  expect(screen.getAllByLabelText('Nome sulla fermata')).toHaveLength(1);
  expect(server.calls.filter((c) => c.key === 'DELETE /trips/t1/commesse/k1')).toHaveLength(2);
});

test('84: the CSV of commesse is checked first, then imported all at once', async () => {
  const server = mockServer({
    'GET /commesse': () => ({ status: 200, json: { commesse: [] } }),
    'GET /customers': () => ({ status: 200, json: CUSTOMERS }),
    'POST /commesse/import': [
      () => ({
        status: 200,
        json: {
          dryRun: true,
          commesse: 2,
          stops: 3,
          errors: [],
          preview: [
            {
              loadDate: '2026-12-10',
              reference: 'PO-551',
              customerName: 'Ceramiche Rossi',
              priceCents: 45000,
              stops: 2,
            },
            {
              loadDate: '2026-12-11',
              reference: 'PO-552',
              customerName: 'Ceramiche Rossi',
              priceCents: null,
              stops: 1,
            },
          ],
        },
      }),
      () => ({ status: 201, json: { commesse: 2, stops: 3 } }),
    ],
  });
  at('/commesse');
  await userEvent.click(await screen.findByRole('button', { name: 'Importa CSV' }));
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByRole('heading', { name: 'Importa commesse da CSV' })).toBeVisible();
  const file = new File(['data;cliente;consegna_nome;consegna_indirizzo\n'], 'ordini.csv', {
    type: 'text/csv',
  });
  await userEvent.upload(within(dialog).getByLabelText(/File CSV/), file);
  expect(await within(dialog).findByText('Pronte 2 commesse con 3 fermate.')).toBeInTheDocument();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Importa' }));
  expect(await within(dialog).findByText('Importate 2 commesse con 3 fermate.')).toBeVisible();
  const calls = server.calls.filter((c) => c.key === 'POST /commesse/import');
  expect(calls.map((c) => c.search)).toEqual(['?dryRun=1', '']);
});

test('84: stops merged after a commessa change keep local edits and follow the server', () => {
  const base = planStop('PICKUP', 'Sassuolo');
  const server = (id: string, o: object = {}) =>
    ({ ...base, id, status: 'PENDING', ...o }) as unknown as Stop & { kind: 'PICKUP' };
  const a = { ...draftOf(server('a')), name: 'modificato' };
  const gone = draftOf(server('gone'));
  const fresh = { ...draftOf(server('x')), id: undefined, key: 'new' };
  const merged = mergeStops([a, gone, fresh], [server('a'), server('b')]);
  expect(merged.map((d) => d.id ?? d.key)).toEqual(['a', 'new', 'b']);
  expect(merged[0]!.name).toBe('modificato');
});
