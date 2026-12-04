import { test } from 'node:test';
import assert from 'node:assert/strict';
import { portalView, visibleStops, type PortalTrip } from '../src/domain/portal-view.js';

/** Порталът на възложителя (SPEC инв. 73): вижда само своето; без шофьор и без GPS. */

const stop = (over: Partial<PortalTrip['stops'][number]>): PortalTrip['stops'][number] => ({
  id: 's1',
  seq: 1,
  kind: 'DELIVERY',
  name: 'Magazzino',
  city: 'Modena',
  status: 'PENDING',
  requiredAt: null,
  windowFrom: null,
  windowTo: null,
  completedAt: null,
  delayEtaAt: null,
  customerId: null,
  ...over,
});
const trip = (over: Partial<PortalTrip>): PortalTrip => ({
  id: 't1',
  date: new Date('2026-12-02T00:00:00Z'),
  reference: 'BO-1',
  status: 'IN_PROGRESS',
  customerId: null,
  stops: [],
  ...over,
});

test('73: възложителят на курса вижда всички спирки; клиентът на спирка — само своите', () => {
  const t = trip({
    customerId: 'c1',
    stops: [
      stop({ id: 'a', seq: 1, kind: 'PICKUP', customerId: 'c9' }),
      stop({ id: 'b', seq: 2, customerId: 'c2' }),
    ],
  });
  assert.deepEqual(
    visibleStops(t, 'c1').map((s) => s.id),
    ['a', 'b'],
  );
  assert.deepEqual(
    visibleStops(t, 'c2').map((s) => s.id),
    ['b'],
  );
  assert.deepEqual(visibleStops(t, 'c3'), []);
});

test('73: изгледът — без чужди курсове, ETA само за чакащи, POD само за доставени доставки', () => {
  const now = new Date('2026-12-02T10:00:00Z');
  const v = portalView(
    'c1',
    [
      trip({
        customerId: 'c1',
        stops: [
          stop({
            id: 'a',
            seq: 1,
            kind: 'PICKUP',
            status: 'DONE',
            completedAt: new Date('2026-12-02T07:00:00Z'),
          }),
          stop({
            id: 'b',
            seq: 2,
            status: 'DONE',
            completedAt: new Date('2026-12-02T09:00:00Z'),
            delayEtaAt: new Date('2026-12-02T08:30:00Z'),
          }),
          stop({ id: 'c', seq: 3, delayEtaAt: new Date('2026-12-02T12:00:00Z') }),
        ],
      }),
      trip({ id: 't2', customerId: 'c5', stops: [stop({ customerId: 'c5' })] }),
    ],
    now,
  );
  assert.equal(v.trips.length, 1);
  const s = v.trips[0]!.stops;
  assert.deepEqual(
    s.map((x) => [x.id, x.pod, x.etaAt]),
    [
      ['a', false, null],
      ['b', true, null],
      ['c', false, '2026-12-02T12:00:00.000Z'],
    ],
  );
  assert.equal(v.trips[0]!.date, '2026-12-02');
  const json = JSON.stringify(v);
  assert.ok(!/driver|lat|lng|position|price/i.test(json), 'без шофьор, координати и цена');
});

test('89: възложителят на курса не вижда „Rientro in sede“', () => {
  const t = trip({
    customerId: 'c1',
    stops: [stop({ id: 'a', seq: 1 }), stop({ id: 'home', seq: 2, kind: 'RETURN' })],
  });
  assert.deepEqual(
    visibleStops(t, 'c1').map((s) => s.id),
    ['a'],
  );
});
