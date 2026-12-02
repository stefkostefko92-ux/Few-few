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
    const home = await fetch(`${h.base}/`);
    assert.equal(home.status, 200);
    assert.match(await home.text(), /<div id="root">/);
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
    assert.deepEqual(me.json.prefs, { locale: 'it', theme: 'light' });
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
    assert.deepEqual(again.json.prefs, { locale: 'bg', theme: 'dark' });
    const bad = await call(h, 'PATCH', '/api/v1/me', { cookie: disp, body: { theme: 'neon' } });
    assert.equal(bad.status, 400);
    const extra = await call(h, 'PATCH', '/api/v1/me', { cookie: disp, body: { email: 'x@y.it' } });
    assert.equal(extra.status, 400, 'имейлът не се сменя оттук');
  });
});
