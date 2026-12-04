import { afterEach, expect, test, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Planning } from '@/pages/Planning';
import { HOUR_PX, LANE_PX } from '@/planning/Timeline';
import { blockOf, lanesOf } from '@/planning/timeline';
import { clockOf, minuteOf } from '@/lib/format';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Планът по часове (SPEC инв. 85): ден × шофьори × 00–23, commesse отдясно, влачене и „Pianifica“. */
afterEach(() => vi.unstubAllGlobals());

const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
const VIEWER = { ...ME, role: 'VIEWER' } as Me;

test('85: the block runs from the start to the computed end, cut at midnight; overlaps go on lanes', () => {
  expect(blockOf({ startMinute: 480, durationS: 7200 })).toEqual({
    start: 480,
    end: 600,
    clipped: false,
  });
  expect(blockOf({ startMinute: 1380, durationS: 7200 })).toEqual({
    start: 1380,
    end: 1440,
    clipped: true,
  });
  expect(blockOf({ startMinute: null, durationS: 3600 })).toBeNull();
  const { lane, count } = lanesOf([
    { id: 'a', block: { start: 480, end: 600, clipped: false } },
    { id: 'b', block: { start: 540, end: 660, clipped: false } },
    { id: 'c', block: { start: 600, end: 660, clipped: false } },
  ]);
  expect([lane.get('a'), lane.get('b'), lane.get('c')]).toEqual([0, 1, 0]);
  expect(count).toBe(2);
  expect(clockOf(510)).toBe('08:30');
  expect(clockOf(1440)).toBe('24:00');
  expect(minuteOf('08:30')).toBe(510);
  expect(minuteOf('24:00')).toBeNull();
  expect(minuteOf('')).toBeNull();
});

const trip = (o: Record<string, unknown> = {}) => ({
  id: 't1',
  date: '2026-12-08T00:00:00.000Z',
  reference: null,
  status: 'PLANNED',
  driverId: 'd1',
  vehicleId: 'v1',
  trailerId: null,
  notes: null,
  version: 1,
  customerId: null,
  priceCents: null,
  startMinute: 480,
  durationS: 7200,
  driver: { id: 'd1', firstName: 'Mario', lastName: 'Rossi' },
  vehicle: { id: 'v1', plate: 'AB123CD' },
  _count: { stops: 2 },
  ...o,
});

const TRIPS = [
  trip(),
  trip({
    id: 't2',
    startMinute: null,
    driverId: 'd2',
    vehicleId: null,
    driver: { id: 'd2', firstName: 'Luigi', lastName: 'Verdi' },
    vehicle: null,
    reference: 'RIF-9',
  }),
  trip({ id: 't3', date: '2026-12-09T00:00:00.000Z', startMinute: 360 }),
  trip({
    id: 't4',
    startMinute: 1320,
    driverId: null,
    vehicleId: null,
    driver: null,
    vehicle: null,
    commesse: [
      { number: 7, year: 2026 },
      { number: 9, year: 2026 },
    ],
  }),
];

const driver = (id: string, firstName: string, lastName: string) => ({
  id,
  firstName,
  lastName,
  phone: null,
  locale: 'it',
  active: true,
  account: null,
});

const cmStop = (kind: 'PICKUP' | 'DELIVERY', city: string) => ({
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
  goodsDescription: null,
  packageCount: null,
  consignorName: null,
  consignorAddress: null,
  consigneeName: null,
  packaging: null,
  marks: null,
  dangerousGoods: null,
  grossWeightGrams: null,
  expectedCents: null,
});

const commessa = (id: string, number: number, loadDate: string, from: string, to: string) => ({
  id,
  number,
  year: 2026,
  code: `${number}/2026`,
  state: 'DA_PIANIFICARE',
  status: 'OPEN',
  reference: null,
  loadDate: `${loadDate}T00:00:00.000Z`,
  deliveryDate: null,
  priceCents: 45000,
  notes: null,
  tripId: null,
  version: 1,
  customerId: 'cu1',
  customer: { id: 'cu1', name: 'Ceramiche Rossi' },
  trip: null,
  stops: [cmStop('PICKUP', from), cmStop('DELIVERY', to)],
});

const LATER = commessa('k2', 8, '2026-12-10', 'Fiorano', 'Torino');
const TODAY = commessa('k1', 7, '2026-12-08', 'Sassuolo', 'Milano');

const detail = (o: Record<string, unknown> = {}) => {
  const { _count: _c, durationS: _d, ...rest } = trip(o);
  return { ...rest, trailer: null, stops: [], commesse: [] };
};

function server(extra: Parameters<typeof mockServer>[0] = {}) {
  // jsdom няма DragEvent: без него `drop` идва без clientX, а часът се чете от мястото на показалеца.
  vi.stubGlobal('DragEvent', class extends MouseEvent {});
  return mockServer({
    'GET /trips': () => ({ status: 200, json: { trips: TRIPS } }),
    'GET /drivers': () => ({
      status: 200,
      json: { drivers: [driver('d1', 'Mario', 'Rossi'), driver('d2', 'Luigi', 'Verdi')] },
    }),
    'GET /commesse': () => ({ status: 200, json: { commesse: [LATER, TODAY] } }),
    'GET /vehicle-assignments': () => ({
      status: 200,
      json: {
        assignments: [
          {
            id: 'a2',
            driverId: 'd2',
            vehicleId: 'v2',
            plate: 'CD456EF',
            fromDate: '2026-12-01',
            toDate: null,
          },
        ],
      },
    }),
    ...extra,
  });
}

const at = (path: string, me: Me = DISPATCHER) =>
  renderWithQuery(
    <I18nProvider locale="it">
      <SessionProvider me={me}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/piano" element={<Planning />} />
          </Routes>
        </MemoryRouter>
      </SessionProvider>
    </I18nProvider>,
  );

const transfer = (type: string, value: string) => ({
  dataTransfer: {
    types: [type],
    getData: (t: string) => (t === type ? value : ''),
    setData: () => undefined,
    dropEffect: 'move',
    effectAllowed: 'move',
  },
});

const laneOf = (driverId: string) =>
  document.querySelector(`[data-lane="${driverId}"]`) as HTMLElement;

test('85: one day — the week strip with counts, drivers by row, trips from start to end, no time apart', async () => {
  const s = server();
  at('/piano?d=2026-12-08');
  const block = await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  expect(block).toHaveAttribute('href', '/viaggi/t1');
  expect(block.style.left).toBe(`${8 * HOUR_PX}px`);
  expect(screen.getByRole('link', { name: 'RIF-9, senza ora, 2 fermate' })).toBeInTheDocument();
  // Без камион и референция курсът се назовава по commesse си; 22:00 + 2 ч минава в следващия ден.
  expect(
    screen.getByRole('link', { name: '7/2026 +1, 22:00–24:00, 2 fermate' }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/06:00–08:00/)).toBeNull();

  const days = screen.getByRole('group', { name: 'Giorni della settimana' });
  const tuesday = within(days).getByRole('button', { name: /martedì 8 dicembre/ });
  expect(tuesday).toHaveAttribute('aria-pressed', 'true');
  expect(tuesday).toHaveAccessibleName(/Viaggi: 3/);
  expect(within(days).getAllByRole('button')).toHaveLength(7);
  expect(s.calls.find((c) => c.key === 'GET /trips')?.search).toBe(
    '?from=2026-12-07&to=2026-12-13',
  );
  expect(screen.getByText('Da assegnare')).toBeInTheDocument();
  for (const h of ['00', '12', '23']) expect(screen.getByText(h)).toBeInTheDocument();

  await userEvent.click(within(days).getByRole('button', { name: /mercoledì 9 dicembre/ }));
  expect(
    await screen.findByRole('link', { name: 'AB123CD, 06:00–08:00, 2 fermate' }),
  ).toBeInTheDocument();
});

test('85: commesse on the right — the day of loading first; „Pianifica“ picks driver and hour without dragging', async () => {
  const s = server({
    'POST /planning/commesse': () => ({
      status: 200,
      json: { trip: detail(), created: false },
    }),
  });
  at('/piano?d=2026-12-08');
  const panel = await screen.findByRole('complementary', { name: 'Commesse da pianificare' });
  const items = await within(panel).findAllByRole('listitem');
  expect(items[0]).toHaveTextContent('7/2026');
  expect(items[0]).toHaveTextContent('Sassuolo → Milano');
  expect(items[1]).toHaveTextContent('8/2026');

  await userEvent.click(within(panel).getByRole('button', { name: 'Pianifica 7/2026' }));
  const dialog = await screen.findByRole('dialog', { name: 'Pianifica 7/2026' });
  await userEvent.selectOptions(within(dialog).getByLabelText('Autista'), 'd1');
  await userEvent.selectOptions(within(dialog).getByLabelText('Ora di partenza'), '840');
  await userEvent.click(within(dialog).getByRole('button', { name: 'Pianifica' }));
  await waitFor(() =>
    expect(s.calls.find((c) => c.key === 'POST /planning/commesse')?.body).toEqual({
      commessaIds: ['k1'],
      date: '2026-12-08',
      driverId: 'd1',
      startMinute: 840,
    }),
  );
  expect(
    await screen.findByText('7/2026: aggiunta al viaggio di Mario Rossi.'),
  ).toBeInTheDocument();
});

test('85: big targets — an hour of at least 80 px, a row of at least 72 px; the hour under a dragged commessa shows', async () => {
  expect(HOUR_PX).toBeGreaterThanOrEqual(80);
  server();
  at('/piano?d=2026-12-08');
  await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  expect(parseInt(laneOf('d2').style.height, 10)).toBeGreaterThanOrEqual(72);
  expect(LANE_PX).toBeGreaterThanOrEqual(64);
  fireEvent.dragOver(laneOf('d2'), {
    clientX: 10 * HOUR_PX + 5,
    ...transfer('text/rotta-commessa', 'k2'),
  });
  expect(within(laneOf('d2')).getByText('10:00')).toBeInTheDocument();
  fireEvent.dragLeave(laneOf('d2'));
  expect(within(laneOf('d2')).queryByText('10:00')).toBeNull();
});

test('85: near the edge the lane scrolls first — the hour shown is the hour the commessa lands on', async () => {
  const s = server({
    'POST /planning/commesse': () => ({
      status: 201,
      json: {
        trip: detail({
          id: 't9',
          driverId: 'd2',
          driver: { id: 'd2', firstName: 'Luigi', lastName: 'Verdi' },
          startMinute: 600,
        }),
        created: true,
      },
    }),
  });
  at('/piano?d=2026-12-08');
  await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  const lane = laneOf('d2');
  const scroller = lane.closest('.overflow-x-auto') as HTMLElement;
  // jsdom has no layout: an 800 px viewport over the hours, the lane moves left as the scroller scrolls.
  let left = 0;
  Object.defineProperty(scroller, 'scrollLeft', {
    configurable: true,
    get: () => left,
    set: (v: number) => (left = Math.max(0, v)),
  });
  const box = (x: number, width: number) => ({ left: x, right: x + width, width }) as DOMRect;
  scroller.getBoundingClientRect = () => box(0, 800);
  lane.getBoundingClientRect = () => box(-left, 24 * HOUR_PX);
  // 790 px is in the right edge zone: before the scroll it is 09:xx, after it 10:xx.
  fireEvent.dragOver(lane, { clientX: 790, ...transfer('text/rotta-commessa', 'k2') });
  expect(left).toBeGreaterThan(0);
  expect(within(lane).getByText('10:00')).toBeInTheDocument();
  fireEvent.drop(lane, { clientX: 790, ...transfer('text/rotta-commessa', 'k2') });
  await waitFor(() =>
    expect(s.calls.find((c) => c.key === 'POST /planning/commesse')?.body).toMatchObject({
      driverId: 'd2',
      startMinute: 600,
    }),
  );
});

test('85: a commessa dropped on a driver and an hour goes to the server with that hour', async () => {
  const s = server({
    'POST /planning/commesse': () => ({
      status: 201,
      json: {
        trip: detail({
          id: 't9',
          driverId: 'd2',
          driver: { id: 'd2', firstName: 'Luigi', lastName: 'Verdi' },
          startMinute: 600,
        }),
        created: true,
      },
    }),
  });
  at('/piano?d=2026-12-08');
  await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  fireEvent.drop(laneOf('d2'), {
    clientX: 10 * HOUR_PX + 5,
    ...transfer('text/rotta-commessa', 'k2'),
  });
  await waitFor(() =>
    expect(s.calls.find((c) => c.key === 'POST /planning/commesse')?.body).toEqual({
      commessaIds: ['k2'],
      date: '2026-12-08',
      driverId: 'd2',
      startMinute: 600,
    }),
  );
  expect(await screen.findByText('8/2026: nuovo viaggio per Luigi Verdi.')).toBeInTheDocument();

  fireEvent.drop(laneOf('none'), {
    clientX: 3 * HOUR_PX,
    ...transfer('text/rotta-commessa', 'k1'),
  });
  await waitFor(() =>
    expect(s.calls.filter((c) => c.key === 'POST /planning/commesse')[1]?.body).toEqual({
      commessaIds: ['k1'],
      date: '2026-12-08',
      driverId: null,
      startMinute: 180,
    }),
  );
});

test('85: a trip dragged to another driver and hour takes his truck; to a day of the strip keeps the rest', async () => {
  const s = server({
    'PATCH /trips/t1': () => ({ status: 200, json: { trip: detail() } }),
  });
  at('/piano?d=2026-12-08');
  await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  await screen.findByRole('complementary', { name: 'Commesse da pianificare' });
  await waitFor(() => expect(s.calls.some((c) => c.key === 'GET /vehicle-assignments')).toBe(true));
  fireEvent.drop(laneOf('d2'), { clientX: 6 * HOUR_PX + 1, ...transfer('text/rotta-trip', 't1') });
  await waitFor(() =>
    expect(s.calls.find((c) => c.key === 'PATCH /trips/t1')?.body).toEqual({
      date: '2026-12-08',
      driverId: 'd2',
      startMinute: 360,
      vehicleId: 'v2',
    }),
  );

  const days = screen.getByRole('group', { name: 'Giorni della settimana' });
  fireEvent.drop(within(days).getByRole('button', { name: /giovedì 10 dicembre/ }), {
    ...transfer('text/rotta-trip', 't1'),
  });
  await waitFor(() =>
    expect(s.calls.filter((c) => c.key === 'PATCH /trips/t1')[1]?.body).toEqual({
      date: '2026-12-10',
    }),
  );

  fireEvent.drop(document.querySelector('[data-notime="d1"]') as HTMLElement, {
    ...transfer('text/rotta-trip', 't1'),
  });
  await waitFor(() =>
    expect(s.calls.filter((c) => c.key === 'PATCH /trips/t1')[2]?.body).toEqual({
      date: '2026-12-08',
      driverId: 'd1',
      startMinute: null,
    }),
  );
});

test('85: a viewer reads the plan — nothing to drag, no „Pianifica“', async () => {
  server();
  at('/piano?d=2026-12-08', VIEWER);
  const block = await screen.findByRole('link', { name: 'AB123CD, 08:00–10:00, 2 fermate' });
  expect(block).toHaveAttribute('draggable', 'false');
  expect(screen.queryByRole('button', { name: /^Pianifica/ })).toBeNull();
});
