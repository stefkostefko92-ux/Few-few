import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  ORIGIN,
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

/** Уебът за офиса: събития на живо, таблото, сервирането на файловете (SPEC инв. 47–49). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Stream {
  status: number;
  events: { type: string; data: Record<string, unknown> }[];
  closed: () => boolean;
  close: () => void;
}

async function openStream(h: Harness, cookie?: string): Promise<Stream> {
  const ac = new AbortController();
  const res = await fetch(`${h.base}/api/v1/events`, {
    headers: { origin: ORIGIN, ...(cookie ? { cookie } : {}) },
    signal: ac.signal,
  });
  const events: Stream['events'] = [];
  let closed = res.status !== 200;
  if (res.status === 200 && res.body) {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    void (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const type = /^event: (.+)$/m.exec(chunk)?.[1];
            const data = /^data: (.+)$/m.exec(chunk)?.[1];
            if (type && data)
              events.push({ type, data: JSON.parse(data) as Record<string, unknown> });
          }
        }
      } catch {
        // abort
      }
      closed = true;
    })();
  } else {
    await res.arrayBuffer().catch(() => undefined);
  }
  return { status: res.status, events, closed: () => closed, close: () => ac.abort() };
}

async function until(cond: () => boolean, ms = 3000): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (cond()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return cond();
}

const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

describe('уебът за офиса — сървърът (М3, инв. 47–49)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let viewer: string;
  let dispB: string;
  const streams: Stream[] = [];

  before(async () => {
    const web = await mkdtemp(join(tmpdir(), 'rotta-web-'));
    await mkdir(join(web, 'assets'));
    await writeFile(
      join(web, 'index.html'),
      '<!doctype html><title>Rotta</title><div id="root"></div>',
    );
    await writeFile(join(web, 'assets', 'app-3f9a1c.js'), 'console.info(1)');
    h = await startHarness({ webDir: web });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    dispB = await login(h, B.users.DISPATCHER);
    await enableTracking(h, A.id, { samplingSeconds: 120 });
  });
  after(async () => {
    for (const s of streams) s.close();
    await h?.close();
  });

  const open = async (cookie?: string) => {
    const s = await openStream(h, cookie);
    streams.push(s);
    return s;
  };

  test('47: без сесия няма поток', async () => {
    const s = await open();
    assert.equal(s.status, 401);
  });

  test('47: приключена спирка стига до офиса като сигнал без данни; чужда фирма не я вижда', async () => {
    const mine = await open(disp);
    const other = await open(dispB);
    assert.equal(mine.status, 200);
    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[0]!.id);
    const r = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_COMPLETE',
            stopId: stopIds[0],
            completedAt: iso(),
            outcomeCode: 'DONE',
          },
        ],
      },
    });
    assert.equal(r.status, 200);
    assert.ok(await until(() => mine.events.some((e) => e.type === 'stop')), 'сигнал за спирката');
    const e = mine.events.find((x) => x.type === 'stop')!;
    assert.deepEqual(e.data, { type: 'stop', tripId, stopId: stopIds[0] });
    assert.ok(mine.events.some((x) => x.type === 'trip' && x.data.tripId === tripId));
    await new Promise((res) => setTimeout(res, 150));
    assert.equal(other.events.length, 0, 'фирма B не вижда нищо от A');
  });

  test('85: нова commessa стига до офиса като сигнал без данни — панелът в Piano се опреснява', async () => {
    const mine = await open(disp);
    const other = await open(dispB);
    const customer = (
      await call(h, 'POST', '/api/v1/customers', {
        cookie: disp,
        body: { name: 'Ceramiche', address: 'x' },
      })
    ).json.customer as { id: string };
    const r = await call(h, 'POST', '/api/v1/commesse', {
      cookie: disp,
      body: {
        customerId: customer.id,
        loadDate: '2026-12-04',
        stops: [{ kind: 'DELIVERY', name: 'Rossi', address: 'Via Roma 1' }],
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    assert.ok(await until(() => mine.events.some((e) => e.type === 'commesse')));
    const e = mine.events.find((x) => x.type === 'commesse');
    assert.deepEqual(e?.data, { type: 'commesse' }, 'само сигнал — без номер, клиент и цена');
    await new Promise((res) => setTimeout(res, 150));
    assert.ok(!other.events.some((x) => x.type === 'commesse'), 'чужда фирма не го вижда');
  });

  test('47: позициите стигат само до ролите от liveViewRoles', async () => {
    const dispatcher = await open(disp);
    const onlyViewer = await open(viewer);
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Live', lastName: 'Pos' },
    });
    const d = await activateDevice(h, disp, drv.id);
    const t = await createTrip(h, disp, drv.id);
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    const p = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId: s.json.sessionId,
        samples: [{ recordedAt: iso(), lat: 44.4949, lng: 11.3426 }],
      },
    });
    assert.equal(p.json.accepted, 1);
    assert.ok(await until(() => dispatcher.events.some((e) => e.type === 'position')));
    assert.ok(
      onlyViewer.events.some((e) => e.type === 'session'),
      'сесията е видима',
    );
    assert.ok(!onlyViewer.events.some((e) => e.type === 'position'), 'VIEWER не получава позиции');
    const raw = JSON.stringify(dispatcher.events);
    assert.ok(!raw.includes('44.49') && !raw.includes('11.34'), 'координати няма');
  });

  test('47: махнато членство затваря потока при следващото събитие', async () => {
    const s = await open(viewer);
    assert.equal(s.status, 200);
    await h.db.membership.delete({ where: { id: A.users.VIEWER.membershipId! } });
    await createTrip(h, disp, A.drivers[1]!.id);
    assert.ok(await until(() => s.closed(), 7000), 'потокът е затворен');
  });

  test('47: най-много 5 потока на потребител', async () => {
    const mgr = await login(h, A.users.MANAGER);
    const five = await Promise.all(Array.from({ length: 5 }, () => open(mgr)));
    assert.ok(five.every((s) => s.status === 200));
    const sixth = await open(mgr);
    assert.equal(sixth.status, 429);
    five[0]!.close();
    assert.ok(await until(() => five[0]!.closed()));
    await new Promise((res) => setTimeout(res, 100));
    const again = await open(mgr);
    assert.equal(again.status, 200, 'затвореният освобождава място');
  });

  test('48: таблото на деня — спирки и състояние, без координати; сесията само за liveViewRoles', async () => {
    const date = '2026-12-02';
    const asDisp = await call(h, 'GET', `/api/v1/board?date=${date}`, { cookie: disp });
    assert.equal(asDisp.status, 200);
    const trips = asDisp.json.trips as {
      id: string;
      stops: Record<string, unknown>[];
      session: unknown;
    }[];
    assert.ok(trips.length >= 1);
    const stop = trips[0]!.stops[0]!;
    for (const k of ['id', 'seq', 'kind', 'name', 'status', 'parcels', 'proofs'])
      assert.ok(k in stop, k);
    const raw = JSON.stringify(asDisp.json);
    assert.ok(!raw.includes('"lat"') && !raw.includes('"lng"'), 'без координати');
    assert.ok(
      trips.some((t) => t.session !== null),
      'диспечерът вижда кой е в курс',
    );

    const mgr = await login(h, A.users.MANAGER);
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { liveViewRoles: ['MANAGER'] },
    });
    const asDisp2 = await call(h, 'GET', `/api/v1/board?date=${date}`, { cookie: disp });
    const asMgr = await call(h, 'GET', `/api/v1/board?date=${date}`, { cookie: mgr });
    assert.ok((asDisp2.json.trips as { session: unknown }[]).every((t) => t.session === null));
    assert.ok((asMgr.json.trips as { session: unknown }[]).some((t) => t.session !== null));
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { liveViewRoles: ['MANAGER', 'DISPATCHER'] },
    });

    const foreign = await call(h, 'GET', `/api/v1/board?date=${date}`, { cookie: dispB });
    assert.deepEqual(foreign.json.trips, [], 'чужди курсове няма');
    const bad = await call(h, 'GET', '/api/v1/board?date=ieri', { cookie: disp });
    assert.equal(bad.status, 400);
  });

  test('48: курсове по период до 31 дни', async () => {
    const ok = await call(h, 'GET', '/api/v1/trips?from=2026-11-30&to=2026-12-06', {
      cookie: disp,
    });
    assert.equal(ok.status, 200);
    assert.ok((ok.json.trips as unknown[]).length >= 1);
    const long = await call(h, 'GET', '/api/v1/trips?from=2026-11-01&to=2026-12-31', {
      cookie: disp,
    });
    assert.equal(long.status, 400);
  });

  test('49: уебът е на същия адрес и не засенчва API-то', async () => {
    // Със сесия `/` е приложението; без нея — публичната страница (инв. 76).
    const home = await fetch(`${h.base}/`, { headers: { cookie: 'rotta_session=x' } });
    assert.equal(home.status, 200);
    assert.match(await home.text(), /<div id="root">/);
    const landing = await fetch(`${h.base}/`);
    assert.match(await landing.text(), /<h1>/);
    assert.match(home.headers.get('cache-control') ?? '', /no-cache/);
    assert.match(home.headers.get('content-security-policy') ?? '', /script-src 'self'/);

    const deep = await fetch(`${h.base}/pianificazione/settimana`);
    assert.equal(deep.status, 200, 'SPA fallback');
    assert.match(await deep.text(), /<div id="root">/);

    const asset = await fetch(`${h.base}/assets/app-3f9a1c.js`);
    assert.equal(asset.status, 200);
    assert.match(asset.headers.get('cache-control') ?? '', /immutable/);

    const api = await fetch(`${h.base}/api/v1/nope`, { headers: { origin: ORIGIN } });
    assert.equal(api.status, 401, 'API-то си остава API');
    const health = await fetch(`${h.base}/health`);
    assert.equal(((await health.json()) as { app: string }).app, 'rotta');
    const link = await fetch(`${h.base}/t/nonexistent-token`);
    assert.notEqual(link.status, 200, 'линкът за клиента не става index.html');
    const wk = await fetch(`${h.base}/.well-known/security.txt`);
    assert.match(await wk.text(), /Contact:/);
    const missingAsset = await fetch(`${h.base}/assets/nope.js`);
    assert.equal(missingAsset.status, 404, 'липсващ файл не е index.html');
  });
});

describe('предпочитанията на офиса (М3, инв. 50)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  test('50: езикът и темата са на потребителя; светла и италиански по подразбиране', async () => {
    const me = await call(h, 'GET', '/api/v1/me', { cookie: disp });
    assert.deepEqual(me.json.prefs, { locale: 'it', theme: 'light', alertSound: true });
    assert.deepEqual(
      (me.json.companies as { id: string }[]).map((c) => c.id),
      [A.id],
    );
    const p = await call(h, 'PATCH', '/api/v1/me', {
      cookie: disp,
      body: { locale: 'bg', theme: 'dark' },
    });
    assert.equal(p.status, 200);
    const again = await call(h, 'GET', '/api/v1/me', { cookie: disp });
    assert.deepEqual(again.json.prefs, { locale: 'bg', theme: 'dark', alertSound: true });
    const bad = await call(h, 'PATCH', '/api/v1/me', { cookie: disp, body: { theme: 'neon' } });
    assert.equal(bad.status, 400);
    const extra = await call(h, 'PATCH', '/api/v1/me', { cookie: disp, body: { email: 'x@y.it' } });
    assert.equal(extra.status, 400, 'имейлът не се сменя оттук');
  });
});

/** След прегледа на Кодаджията (SPEC инв. 55). */
describe('уебът за офиса — поправки (инв. 55)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp: string;

  before(async () => {
    const web = await mkdtemp(join(tmpdir(), 'rotta-web-'));
    await writeFile(join(web, 'index.html'), '<!doctype html><div id="root"></div>');
    h = await startHarness({ webDir: web });
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  test('55: прекъснат поток по време на проверката не изяжда лимита', async () => {
    for (let i = 0; i < 8; i++) {
      const ac = new AbortController();
      const p = fetch(`${h.base}/api/v1/events`, {
        headers: { origin: ORIGIN, cookie: disp },
        signal: ac.signal,
      }).catch(() => undefined);
      setTimeout(() => ac.abort(), 1);
      await p;
    }
    await new Promise((r) => setTimeout(r, 400));
    const s = await openStream(h, disp);
    assert.equal(s.status, 200, 'лимитът от 5 не е изгубен в прекъснати връзки');
    s.close();
  });

  test('55: курсът със спирките — една транзакция; грешка в спирка не записва нищо', async () => {
    const t = await createTrip(h, disp, A.drivers[0]!.id, 2);
    const trip = (await call(h, 'GET', `/api/v1/trips/${t.tripId}`, { cookie: disp })).json
      .trip as {
      stops: { id: string; seq: number }[];
    };
    const [s1, s2] = trip.stops;
    const base = { date: '2026-12-02', driverId: A.drivers[0]!.id, notes: 'Nuove note' };
    const bad = await call(h, 'PUT', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: {
        ...base,
        stops: [
          { id: s1!.id, seq: 1, kind: 'PICKUP', name: 'Cliente 1', address: 'Via Roma 1' },
          {
            seq: 3,
            kind: 'DELIVERY',
            name: 'Nuova',
            address: 'Via Po 1',
            customerId: randomUUID(),
          },
        ],
      },
    });
    assert.equal(bad.status, 404, 'чужд клиент');
    const after = (await call(h, 'GET', `/api/v1/trips/${t.tripId}`, { cookie: disp })).json
      .trip as {
      notes: string | null;
      stops: unknown[];
    };
    assert.equal(after.notes, null, 'бележките не са записани');
    assert.equal(after.stops.length, 2, 'нова спирка няма');

    await h.db.stop.update({ where: { id: s1!.id }, data: { status: 'DONE' } });
    const closed = await call(h, 'PUT', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: { ...base, stops: [{ id: s1!.id, seq: 1, kind: 'PICKUP', name: 'X', address: 'Y' }] },
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.json.error, 'STOP_CLOSED');

    const ok = await call(h, 'PUT', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: {
        ...base,
        stops: [
          { id: s2!.id, seq: 2, kind: 'DELIVERY', name: 'Cliente 2b', address: 'Via Roma 2' },
          { seq: 3, kind: 'DELIVERY', name: 'Nuova', address: 'Via Po 1' },
        ],
      },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const final = (await call(h, 'GET', `/api/v1/trips/${t.tripId}`, { cookie: disp })).json
      .trip as {
      notes: string;
      stops: { seq: number; name: string }[];
    };
    assert.equal(final.notes, 'Nuove note');
    assert.deepEqual(
      final.stops.map((s) => [s.seq, s.name]),
      [
        [1, 'Cliente 1'],
        [2, 'Cliente 2b'],
        [3, 'Nuova'],
      ],
      'приключената остава първа, новата е трета — без дублиран ред',
    );
  });

  test('55: курс в ход не сменя деня и шофьора', async () => {
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    await h.db.trip.update({ where: { id: t.tripId }, data: { status: 'IN_PROGRESS' } });
    const move = await call(h, 'PATCH', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: { date: '2026-12-03' },
    });
    assert.equal(move.status, 409);
    assert.equal(move.json.error, 'TRIP_STARTED');
    const reassign = await call(h, 'PATCH', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: { driverId: A.drivers[1]!.id },
    });
    assert.equal(reassign.status, 409);
    const notes = await call(h, 'PATCH', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: { notes: 'Chiamare prima' },
    });
    assert.equal(notes.status, 200, 'бележките и статусът се сменят');
  });

  test('55: запазените пътища са запазени и с главни букви', async () => {
    const r = await fetch(`${h.base}/API/v1/nope`, { headers: { origin: ORIGIN } });
    assert.notEqual(await r.text(), '<!doctype html><div id="root"></div>');
    const bare = await fetch(`${h.base}/api`);
    assert.notEqual(await bare.text(), '<!doctype html><div id="root"></div>');
  });
});
