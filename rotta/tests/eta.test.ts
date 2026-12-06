import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOMER_FRESH_MS,
  DWELL_S,
  computeEta,
  customerEta,
  etaChain,
  freshGpsEta,
  isFreshSample,
  isNear,
  type EtaStop,
} from '../src/domain/eta.js';
import { publicTripView } from '../src/domain/public-view.js';
import { etaOf, portalView } from '../src/domain/portal-view.js';

/** ETA от позициите и пристигането в зоната (SPEC инв. 107): чисто, без база и без OSRM. */

const T = new Date('2026-12-10T08:00:00Z');
const min = (m: number) => new Date(T.getTime() + m * 60_000);

const stop = (id: string, over: Partial<EtaStop> = {}): EtaStop => ({
  id,
  seq: Number(id.replace(/\D/g, '')) || 0,
  kind: 'DELIVERY',
  status: 'PENDING',
  lat: 45,
  lng: 9,
  windowFrom: null,
  ...over,
});

test('107: веригата — само чакащите по реда, без RETURN; спирка без точка спира веригата', () => {
  const chain = etaChain([
    stop('s3'),
    stop('s1', { status: 'DONE' }),
    stop('s2', { kind: 'PICKUP' }),
    stop('s4', { lat: null, lng: null }),
    stop('s5'),
    stop('s6', { kind: 'RETURN' }),
  ]);
  assert.deepEqual(
    chain.map((s) => s.id),
    ['s2', 's3'],
  );
  assert.deepEqual(etaChain([stop('s1', { kind: 'RETURN' })]), []);
});

test('107: пресна е позицията до 3 × samplingSeconds', () => {
  assert.equal(isFreshSample(min(-15), 300, T), true);
  assert.equal(isFreshSample(new Date(min(-15).getTime() - 1), 300, T), false);
  assert.equal(isFreshSample(min(-6), 120, T), true);
  assert.equal(isFreshSample(min(-7), 120, T), false);
  assert.equal(isFreshSample(min(-45), 900, T), true);
  assert.equal(isFreshSample(min(1), 300, T), false, 'позиция от бъдещето не е основа');
});

test('107: ETA — позицията плюс отсечката; после прозорецът и 20 мин престой; никога преди сега', () => {
  const out = computeEta({
    basisAt: min(-5),
    now: T,
    chain: [
      { id: 'a', windowFrom: null },
      { id: 'b', windowFrom: min(120) },
      { id: 'c', windowFrom: null },
    ],
    legSeconds: [30 * 60, 10 * 60, 15 * 60],
  });
  assert.deepEqual(
    out.map((x) => [x.stopId, x.etaAt.toISOString()]),
    [
      ['a', min(25).toISOString()],
      // тръгване от a: 25 + 20 престой = 45; + 10 → 55
      ['b', min(55).toISOString()],
      // прозорецът на b е от 120: тръгване 120 + 20 = 140; + 15 → 155
      ['c', min(155).toISOString()],
    ],
  );
  assert.equal(DWELL_S, 20 * 60);
  const late = computeEta({
    basisAt: min(-10),
    now: T,
    chain: [{ id: 'a', windowFrom: null }],
    legSeconds: [60],
  });
  assert.equal(late[0]!.etaAt.toISOString(), T.toISOString(), 'не по-рано от сега');
});

test('107: различен брой отсечки и спирки е грешка, не догадка', () => {
  assert.throws(() =>
    computeEta({ basisAt: T, now: T, chain: [{ id: 'a', windowFrom: null }], legSeconds: [] }),
  );
});

test('107: зоната — до радиуса и с точност до радиуса; без точност — да; по-далеч — не', () => {
  const at = { lat: 45.0, lng: 9.0 };
  // ~0,0027° по ширина ≈ 300 m
  assert.equal(isNear({ lat: 45.0026, lng: 9.0, accuracyM: 20 }, at, 300), true);
  assert.equal(isNear({ lat: 45.0026, lng: 9.0, accuracyM: null }, at, 300), true);
  assert.equal(isNear({ lat: 45.0028, lng: 9.0, accuracyM: 20 }, at, 300), false);
  assert.equal(isNear({ lat: 45.0, lng: 9.0, accuracyM: 301 }, at, 300), false, 'неточна позиция');
});

test('107: за клиента — пресната ETA, по-късното със сигнала, закръглено до 15 мин; старата не важи', () => {
  const gps = { etaAt: min(37), basisAt: min(-5) };
  assert.equal(freshGpsEta(gps, T)?.toISOString(), min(37).toISOString());
  assert.equal(
    freshGpsEta({ etaAt: min(37), basisAt: new Date(T.getTime() - CUSTOMER_FRESH_MS - 1) }, T),
    null,
  );
  const base = {
    status: 'PENDING' as const,
    windowFrom: min(30),
    windowTo: min(60),
    requiredAt: null,
    delayEtaAt: null,
  };
  assert.deepEqual(customerEta({ ...base, gps }, T), { etaAt: min(45), delayed: false });
  assert.deepEqual(customerEta({ ...base, gps, delayEtaAt: min(80) }, T), {
    etaAt: min(90),
    delayed: true,
  });
  assert.deepEqual(customerEta({ ...base, gps: { etaAt: min(61), basisAt: min(-1) } }, T), {
    etaAt: min(75),
    delayed: true,
  });
  assert.equal(customerEta({ ...base, gps: null }, T), null, 'без пресна ETA — както досега');
  assert.equal(customerEta({ ...base, status: 'DONE', gps }, T), null);
});

test('107: линкът и порталът показват пресната ETA, без източник и координати', () => {
  const gps = { etaAt: min(37), basisAt: min(-5) };
  const s = {
    seq: 1,
    kind: 'DELIVERY' as const,
    city: 'Milano',
    status: 'PENDING' as const,
    requiredAt: null,
    windowFrom: min(30),
    windowTo: min(60),
    completedAt: null,
    delayEtaAt: null,
  };
  const view = publicTripView({ status: 'IN_PROGRESS', stops: [{ ...s, gps }] }, T);
  assert.equal(view.stops[0]!.eta, min(45).toISOString());
  assert.equal(view.stops[0]!.delayed, false);
  const old = publicTripView({ status: 'IN_PROGRESS', stops: [{ ...s, gps: null }] }, T);
  assert.equal(old.stops[0]!.eta, min(30).toISOString(), 'без ETA — планът');
  assert.ok(!JSON.stringify(view).includes('gps') && !JSON.stringify(view).includes('lat'));

  const portal = portalView(
    'c1',
    [
      {
        id: 't1',
        date: T,
        reference: null,
        status: 'IN_PROGRESS',
        customerId: 'c1',
        stops: [{ ...s, id: 'p1', name: 'X', customerId: null, gps }],
      },
    ],
    T,
  );
  const p = portal.trips[0]!.stops[0]!;
  assert.equal(p.etaAt, min(45).toISOString());
  assert.ok(!JSON.stringify(portal).includes('gps'));

  for (const status of ['COMPLETED', 'CANCELLED']) {
    const closed = portalView(
      'c1',
      [
        {
          id: 't1',
          date: T,
          reference: null,
          status,
          customerId: 'c1',
          stops: [{ ...s, id: 'p1', name: 'X', customerId: null, gps, delayEtaAt: min(50) }],
        },
      ],
      T,
    );
    assert.equal(closed.trips[0]!.stops[0]!.etaAt, null, `${status}: без ETA, както в линка`);
    assert.equal(etaOf({ ...s, id: 'p1', name: 'X', customerId: null, gps }, T, status), null);
  }
  assert.equal(
    etaOf({ ...s, id: 'p1', name: 'X', customerId: null, gps }, T, 'PLANNED'),
    min(45).toISOString(),
  );
});

test('107: заплатите, командировките и сигналите не четат StopGps', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const files = [
    ...readdirSync('src/payroll', { recursive: true }).map((f) => `src/payroll/${f}`),
    ...readdirSync('src/domain/worktime', { recursive: true }).map(
      (f) => `src/domain/worktime/${f}`,
    ),
    ...readdirSync('src/http/routes')
      .filter((f) => /^(payroll|driver-hours|driver-reports)/.test(f))
      .map((f) => `src/http/routes/${f}`),
    'src/services/delay.ts',
  ].filter((f) => f.endsWith('.ts'));
  assert.ok(files.length > 10);
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /stopGps|StopGps/, f);
});
