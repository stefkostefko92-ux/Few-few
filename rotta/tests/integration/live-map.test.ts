import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  enableTracking,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { addDays, romeDate } from '../../src/domain/deadlines.js';

/** Позициите в уеба: правото в /me, /live за картата, спирките без координати (SPEC инв. 80). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
/** Повторното геокодиране приема дати до 31 дни от днес — тестът върви по днешната дата. */
const today = romeDate(new Date());

interface Tracking {
  active: boolean;
  live: boolean;
  route: boolean;
  reconstruction: boolean;
  purposes: string[];
  disciplinaryUse: boolean;
}
interface LiveItem {
  tripId: string;
  reference: string | null;
  plate: string | null;
  driver: { id: string };
  position: { lat: number; lng: number } | null;
}

describe('позициите в уеба', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let dispA: string;
  let viewerA: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    dispA = await login(h, A.users.DISPATCHER);
    viewerA = await login(h, A.users.VIEWER);
  });
  after(async () => {
    await h?.close();
  });

  const trackingOf = async (cookie: string): Promise<Tracking | null> => {
    const me = await call(h, 'GET', '/api/v1/me', { cookie });
    assert.equal(me.status, 200);
    return me.json.tracking as Tracking | null;
  };

  test('80, 83: /me казва дали профилът е включен, кой вижда позициите и пътя и с каква цел', async () => {
    const off = {
      active: false,
      live: false,
      route: false,
      reconstruction: false,
      purposes: [],
      disciplinaryUse: false,
    };
    assert.deepEqual(await trackingOf(dispA), off, 'нов профил — никой (privacy by default)');
    assert.deepEqual(await trackingOf(viewerA), off);
    const owner = await login(h, A.users.OWNER);
    assert.deepEqual(await trackingOf(owner), off);

    await enableTracking(h, A.id);
    const on = { ...off, active: true, live: true, route: true, purposes: ['OPERATIONS'] };
    assert.deepEqual(await trackingOf(dispA), on);
    assert.deepEqual(await trackingOf(viewerA), { ...on, live: false, route: false });
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { liveViewRoles: ['OWNER'], routeView: false, routeClause: null },
    });
    assert.deepEqual(await trackingOf(owner), { ...on, route: false });
    assert.deepEqual(
      await trackingOf(dispA),
      { ...on, live: false, route: false },
      'ролята е махната',
    );
    assert.equal(
      (await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: dispA })).status,
      403,
      'сървърът проверява наново',
    );
    await enableTracking(h, A.id);
  });

  test('80: /live носи честотата, курса и камиона; /map остава без позиции', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 600 });
    const drv = A.drivers[0]!;
    const d = await activateDevice(h, dispA, drv.id);
    const t = await createTrip(h, dispA, drv.id);
    await h.db.trip.update({
      where: { id: t.tripId },
      data: { reference: 'RIF-80', vehicleId: A.vehicleId },
    });
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    assert.equal(s.status, 200);
    const p = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId: String(s.json.sessionId),
        samples: [{ recordedAt: iso(0), lat: 44.5123, lng: 11.3456 }],
      },
    });
    assert.equal(p.json.accepted, 1);

    const live = await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: dispA });
    assert.equal(live.status, 200);
    assert.equal(live.json.samplingSeconds, 600);
    const item = (live.json.live as LiveItem[]).find((x) => x.tripId === t.tripId);
    assert.ok(item);
    assert.equal(item.reference, 'RIF-80');
    assert.equal(item.plate, 'FXALFA1');
    assert.equal(item.driver.id, drv.id);
    assert.deepEqual(item.position && [item.position.lat, item.position.lng], [44.5123, 11.3456]);
    assert.ok(
      await h.db.auditLog.findFirst({
        where: { companyId: A.id, action: 'positions.live', subjectDriverId: drv.id },
      }),
      'четенето е в одита',
    );

    const map = await call(h, 'GET', '/api/v1/map?date=2026-12-02', { cookie: viewerA });
    assert.equal(map.status, 200);
    const text = JSON.stringify(map.json);
    assert.ok(!text.includes('44.5123') && !text.includes('11.3456'), 'позицията не е в /map');
    const stops = (map.json.trips as { stops: { city: string | null }[] }[]).flatMap(
      (x) => x.stops,
    );
    assert.ok(
      stops.every((x) => x.city === 'Bologna'),
      'градът — за списъка без координати',
    );

    assert.equal(
      (await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: viewerA })).status,
      403,
    );
  });

  test('80: повторното геокодиране без геокодер — 409; права, вход и обхват на датата', async () => {
    const body = { date: today };
    const off = await call(h, 'POST', '/api/v1/map/geocode', { cookie: dispA, body });
    assert.equal(off.status, 409);
    assert.equal(off.json.error, 'GEOCODER_OFF');
    assert.equal(
      (await call(h, 'POST', '/api/v1/map/geocode', { cookie: viewerA, body })).status,
      403,
    );
    assert.equal(
      (await call(h, 'POST', '/api/v1/map/geocode', { cookie: dispA, body: { date: '2-12' } }))
        .status,
      400,
    );
    assert.equal(
      (
        await call(h, 'POST', '/api/v1/map/geocode', {
          cookie: dispA,
          body: { ...body, extra: 1 },
        })
      ).status,
      400,
    );
    for (const date of [addDays(today, 32), addDays(today, -32)]) {
      const far = await call(h, 'POST', '/api/v1/map/geocode', { cookie: dispA, body: { date } });
      assert.equal(far.status, 400, date);
      assert.equal(far.json.error, 'DATE_RANGE');
    }
    assert.ok(B.id, 'другата фирма е там');
  });
});

describe('повторното геокодиране на спирките без координати', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let dispA: string;

  before(async () => {
    h = await startHarness({
      routing: {
        osrmUrl: null,
        geocoder: { url: 'http://127.0.0.1:9/geocode/v1/json', apiKey: 'test-geo-key' },
      },
    });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    dispA = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  const waiting = (stopId: string) =>
    h.db.job.count({
      where: {
        kind: 'GEOCODE_STOP',
        doneAt: null,
        payload: { path: ['stopId'], equals: stopId },
      },
    });

  test('80: само спирките без координати от датата и фирмата, без дубли и без карфиците', async () => {
    const t1 = await createTrip(h, dispA, A.drivers[0]!.id, 3);
    const other = await call(h, 'POST', '/api/v1/trips', {
      cookie: dispA,
      body: {
        date: addDays(today, 1),
        driverId: A.drivers[1]!.id,
        stops: [{ kind: 'DELIVERY', name: 'Altro giorno', address: 'Via X 1', city: 'Imola' }],
      },
    });
    assert.equal(other.status, 201);
    const dispB = await login(h, B.users.DISPATCHER);
    const tB = await createTrip(h, dispB, B.drivers[0]!.id, 2);
    await h.db.trip.updateMany({
      where: { id: { in: [t1.tripId, tB.tripId] } },
      data: { date: new Date(`${today}T00:00:00Z`) },
    });
    // Първото геокодиране е минало преди повече от ден (адресът не е намерен): задачите са приключили.
    const dayAgo = new Date(Date.now() - 25 * 3_600_000);
    await h.db.job.updateMany({ data: { doneAt: dayAgo, createdAt: dayAgo } });

    const [done, pin, pending] = t1.stopIds as [string, string, string];
    await h.db.stop.update({ where: { id: done }, data: { status: 'DONE' } });
    await h.db.stop.update({
      where: { id: pin },
      data: { lat: 44.49, lng: 11.34, geoSource: 'PIN' },
    });

    const r = await call(h, 'POST', '/api/v1/map/geocode', {
      cookie: dispA,
      body: { date: today },
    });
    assert.equal(r.status, 200);
    assert.equal(r.json.queued, 2);
    assert.equal(await waiting(done), 1, 'и приключената спирка — адресът е известен');
    assert.equal(await waiting(pending), 1);
    assert.equal(await waiting(pin), 0, 'карфицата не се пипа');
    const otherStop = (other.json.trip as { stops: { id: string }[] }).stops[0]!.id;
    assert.equal(await waiting(otherStop), 0, 'друга дата');
    for (const id of tB.stopIds) assert.equal(await waiting(id), 0, 'друга фирма');

    const again = await call(h, 'POST', '/api/v1/map/geocode', {
      cookie: dispA,
      body: { date: today },
    });
    assert.equal(again.json.queued, 0, 'без дубли');
    assert.equal(await waiting(pending), 1);

    // Работникът е минал и пак не е намерил адреса: в следващите 24 ч бутонът не харчи квотата наново.
    await h.db.job.updateMany({ where: { doneAt: null }, data: { doneAt: new Date() } });
    const soon = await call(h, 'POST', '/api/v1/map/geocode', {
      cookie: dispA,
      body: { date: today },
    });
    assert.equal(soon.json.queued, 0, 'търсени преди по-малко от 24 ч');
    await h.db.job.updateMany({ data: { createdAt: dayAgo } });
    const later = await call(h, 'POST', '/api/v1/map/geocode', {
      cookie: dispA,
      body: { date: today },
    });
    assert.equal(later.json.queued, 2, 'след 24 ч — пак');
  });
});
