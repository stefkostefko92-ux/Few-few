import { MemoryRouter, Route, Routes } from 'react-router';
import { vi } from 'vitest';
import { SessionProvider } from '@/app/session';
import { I18nProvider } from '@/i18n/I18n';
import { Planning } from '@/pages/Planning';
import type { Me } from '@/api/schemas';
import { ME, mockServer, renderWithQuery } from './helpers';

/** Общите данни за тестовете на плана по часове (SPEC инв. 85, 92). */

export const DISPATCHER = { ...ME, role: 'DISPATCHER' } as Me;
export const VIEWER = { ...ME, role: 'VIEWER' } as Me;

export const trip = (o: Record<string, unknown> = {}) => ({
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

export const TRIPS = [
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

export const driver = (id: string, firstName: string, lastName: string) => ({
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

export const commessa = (
  id: string,
  number: number,
  loadDate: string,
  from: string,
  to: string,
) => ({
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

export const LATER = commessa('k2', 8, '2026-12-10', 'Fiorano', 'Torino');
export const TODAY = commessa('k1', 7, '2026-12-08', 'Sassuolo', 'Milano');

export const detail = (o: Record<string, unknown> = {}) => {
  const { _count: _c, durationS: _d, ...rest } = trip(o);
  return { ...rest, trailer: null, stops: [], commesse: [] };
};

export function server(extra: Parameters<typeof mockServer>[0] = {}) {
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

export const at = (path: string, me: Me = DISPATCHER) =>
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

export const transfer = (type: string, value: string) => ({
  dataTransfer: {
    types: [type],
    getData: (t: string) => (t === type ? value : ''),
    setData: () => undefined,
    dropEffect: 'move',
    effectAllowed: 'move',
  },
});

export const laneOf = (driverId: string) =>
  document.querySelector(`[data-lane="${driverId}"]`) as HTMLElement;
