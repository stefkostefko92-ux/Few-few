import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';

/** Геокодиране, отсечки и живо ETA (SPEC инв. 59) срещу фалшиви OpenCage и OSRM. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Seen {
  path: string;
  query: URLSearchParams;
}

async function fakeServer(
  answer: (path: string, q: URLSearchParams) => { status: number; json: unknown },
): Promise<{ url: string; seen: Seen[]; close: () => Promise<void> }> {
  const seen: Seen[] = [];
  const server: Server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    seen.push({ path: u.pathname, query: u.searchParams });
    const out = answer(u.pathname, u.searchParams);
    res.writeHead(out.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(out.json));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    seen,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

describe('км и време до спирката (М4)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp: string;
  let dev: DeviceTokens;
  let other: DeviceTokens;
  let geo: Awaited<ReturnType<typeof fakeServer>>;
  let osrm: Awaited<ReturnType<typeof fakeServer>>;
  let quota = false;

  before(async () => {
    geo = await fakeServer((_p, q) => {
      if (quota) return { status: 402, json: { status: { code: 402, message: 'quota exceeded' } } };
      const where = q.get('q') ?? '';
      const lat = where.includes('Imola') ? 44.353 : 44.494;
      return {
        status: 200,
        json: {
          results: [
            { confidence: 9, geometry: { lat, lng: where.includes('Imola') ? 11.714 : 11.343 } },
          ],
          status: { code: 200, message: 'OK' },
        },
      };
    });
    osrm = await fakeServer((path) => {
      const pairs = path.split('/').at(-1)!.split(';').length;
      return {
        status: 200,
        json: {
          code: 'Ok',
          routes: [
            {
              distance: 41_000 * (pairs - 1),
              duration: 2_400 * (pairs - 1),
              legs: Array.from({ length: pairs - 1 }, () => ({
                distance: 41_000,
                duration: 2_400,
              })),
            },
          ],
        },
      };
    });
    h = await startHarness({
      routing: {
        osrmUrl: osrm.url,
        geocoder: { url: `${geo.url}/geocode/v1/json`, apiKey: 'test-geo-key' },
      },
    });
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
    dev = await activateDevice(h, disp, A.drivers[0]!.id);
    other = await activateDevice(h, disp, A.drivers[1]!.id);
  });
  after(async () => {
    await h?.close();
    await geo?.close();
    await osrm?.close();
  });

  const due = async () => {
    await h.db.job.updateMany({
      where: { doneAt: null },
      data: { runAt: new Date(Date.now() - 1000) },
    });
    await runPendingJobs({ db: h.db, config: h.config });
    await runPendingJobs({ db: h.db, config: h.config });
  };

  async function trip(stops: Record<string, unknown>[]): Promise<{ id: string; stops: string[] }> {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-02', driverId: A.drivers[0]!.id, stops },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const t = r.json.trip as { id: string; stops: { id: string }[] };
    return { id: t.id, stops: t.stops.map((s) => s.id) };
  }

  test('59: адресите се геокодират без името на клиента, карфицата остава, отсечките се смятат', async () => {
    const t = await trip([
      {
        kind: 'PICKUP',
        name: 'Mario Bianchi (privato)',
        address: 'Via Emilia 10',
        city: 'Bologna',
        postalCode: '40121',
        province: 'BO',
      },
      {
        kind: 'DELIVERY',
        name: 'Edil Santerno',
        address: 'Via Lasie 4',
        city: 'Imola',
        province: 'BO',
      },
      {
        kind: 'DELIVERY',
        name: 'Con carfica',
        address: 'Via Roma 1',
        city: 'Faenza',
        lat: 44.285,
        lng: 11.883,
      },
    ]);
    await due();
    assert.equal(geo.seen.length, 2, 'спирката с карфица не се геокодира');
    for (const s of geo.seen) {
      assert.ok(
        !s.query.get('q')!.includes('Mario') && !s.query.get('q')!.includes('Edil'),
        'без имена',
      );
      assert.equal(s.query.get('no_record'), '1');
      assert.equal(s.query.get('countrycode'), 'it');
      assert.equal(s.query.get('key'), 'test-geo-key');
    }
    const stops = await h.db.stop.findMany({ where: { tripId: t.id }, orderBy: { seq: 'asc' } });
    assert.deepEqual(
      stops.map((s) => s.geoSource),
      ['GEOCODER', 'GEOCODER', 'PIN'],
    );
    assert.equal(stops[2]!.lat, 44.285, 'карфицата не е презаписана');
    assert.equal(stops[0]!.legDistanceM, null, 'първата спирка няма отсечка');
    assert.equal(stops[1]!.legDistanceM, 41_000);
    assert.equal(stops[1]!.legDurationS, Math.round(2_400 * 1.15), 'камион: × 1,15');
    assert.equal(stops[2]!.legDistanceM, 41_000);
    const route = osrm.seen.at(-1)!;
    assert.match(
      route.path,
      /^\/route\/v1\/driving\/11\.343,44\.494;11\.714,44\.353;11\.883,44\.285$/,
    );
    assert.equal(route.query.get('overview'), 'false');

    const phone = await call(h, 'GET', '/api/driver/v1/trips', { bearer: dev.accessToken });
    const s2 = (
      phone.json.trips as { id: string; stops: { legDistanceM: number | null }[] }[]
    ).find((x) => x.id === t.id)!.stops[1]!;
    assert.equal(s2.legDistanceM, 41_000);
  });

  test('59: живо ETA — без позиция в базата и в логовете; чужда спирка 404; без координати 409', async () => {
    const t = await trip([
      { kind: 'DELIVERY', name: 'Imola', address: 'Via Lasie 4', city: 'Imola' },
      { kind: 'DELIVERY', name: 'Senza indirizzo', address: '—', lat: null },
    ]);
    await due();
    const before = await h.db.positionSample.count();
    const r = await call(h, 'POST', '/api/driver/v1/route', {
      bearer: dev.accessToken,
      origin: null,
      body: { stopId: t.stops[0], lat: 44.40123, lng: 11.61987 },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(r.json, { distanceM: 41_000, durationS: Math.round(2_400 * 1.15) });
    assert.equal(await h.db.positionSample.count(), before, 'позицията не се пази');
    assert.ok(!h.logs.join('\n').includes('44.40123'), 'нито в логовете');
    assert.match(osrm.seen.at(-1)!.path, /11\.61987,44\.40123;11\.714,44\.353$/);

    const foreign = await call(h, 'POST', '/api/driver/v1/route', {
      bearer: other.accessToken,
      origin: null,
      body: { stopId: t.stops[0], lat: 44.4, lng: 11.6 },
    });
    assert.equal(foreign.status, 404);
    await h.db.stop.update({ where: { id: t.stops[1] }, data: { lat: null, lng: null } });
    const none = await call(h, 'POST', '/api/driver/v1/route', {
      bearer: dev.accessToken,
      origin: null,
      body: { stopId: t.stops[1], lat: 44.4, lng: 11.6 },
    });
    assert.equal(none.status, 409);
    assert.equal(none.json.error, 'NO_COORDS');
  });

  test('59: квота (402) — без повтор; без настройки — без задачи и ROUTING_OFF', async () => {
    quota = true;
    const before = geo.seen.length;
    const t = await trip([{ kind: 'DELIVERY', name: 'X', address: 'Via Nuova 3', city: 'Lugo' }]);
    await due();
    await due();
    assert.equal(geo.seen.length, before + 1, 'един опит');
    const job = await h.db.job.findFirst({
      where: { kind: 'GEOCODE_STOP' },
      orderBy: { id: 'desc' },
    });
    assert.ok(job?.doneAt, 'приключена, не чака повтор');
    const stop = await h.db.stop.findFirstOrThrow({ where: { tripId: t.id } });
    assert.equal(stop.lat, null);
    quota = false;

    const off = await startHarness();
    try {
      const C = await seedCompany(off, 'gamma');
      const d = await login(off, C.users.DISPATCHER);
      const phone = await activateDevice(off, d, C.drivers[0]!.id);
      await call(off, 'POST', '/api/v1/trips', {
        cookie: d,
        body: {
          date: '2026-12-02',
          driverId: C.drivers[0]!.id,
          stops: [{ kind: 'DELIVERY', name: 'Y', address: 'Via Z 1' }],
        },
      });
      assert.equal(
        await off.db.job.count({ where: { kind: { in: ['GEOCODE_STOP', 'ROUTE_TRIP'] } } }),
        0,
      );
      const stopId = (await off.db.stop.findFirstOrThrow()).id;
      const r = await call(off, 'POST', '/api/driver/v1/route', {
        bearer: phone.accessToken,
        origin: null,
        body: { stopId, lat: 44.4, lng: 11.6 },
      });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'ROUTING_OFF');
    } finally {
      await off.close();
    }
  });
});
