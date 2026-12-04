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
  createTrip,
  currentTotp,
  enableTracking,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Пътят на курса (SPEC инв. 83): цел при всяко четене, изключен по подразбиране, прекъсванията по пауза, сесия и
 * празнина, реконструкцията по пътищата срещу фалшив OSRM и правилата на профила.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/** Проба с тази ширина прави неправдоподобна отсечка във фалшивия OSRM (500 km за 5 мин). */
const DETOUR_LAT = 44.6;

interface FakeOsrm {
  url: string;
  seen: URL[];
  down: boolean;
  close: () => Promise<void>;
}

async function fakeOsrm(): Promise<FakeOsrm> {
  const state = { seen: [] as URL[], down: false };
  const server: Server = createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    state.seen.push(u);
    if (state.down) {
      res.writeHead(500, { 'content-type': 'application/json' });
      res.end('{}');
      return;
    }
    const pts = decodeURIComponent(u.pathname.split('/').at(-1)!)
      .split(';')
      .map((p) => p.split(',').map(Number) as [number, number]);
    const legs = pts.slice(1).map((b, i) => {
      const a = pts[i]!;
      const detour = a[1] === DETOUR_LAT || b[1] === DETOUR_LAT;
      // Средната точка с много знаци — сървърът ги закръгля до 5.
      const mid: [number, number] = [(a[0] + b[0]) / 2 + 0.000123456, (a[1] + b[1]) / 2];
      return {
        distance: detour ? 500_000 : 400,
        duration: 60,
        steps: [{ geometry: { type: 'LineString', coordinates: [a, mid, b] } }],
      };
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ code: 'Ok', routes: [{ distance: 1, duration: 1, legs }] }));
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return Object.assign(state, {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  });
}

interface Segment {
  kind: 'road' | 'straight';
  coords: [number, number][];
}
interface TrackAnswer {
  positions: unknown[];
  segments: Segment[];
  km: number;
  reconstruction: 'ok' | 'off' | 'unavailable';
  disciplinary: boolean;
}

describe('пътят на курса (инв. 83)', { skip }, () => {
  let h: Harness;
  let osrm: FakeOsrm;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let viewer: string;
  let tripId: string;
  let driverId: string;
  const T0 = Date.now() - 3 * 3600_000;
  const at = (s: number) => new Date(T0 + s * 1000);

  before(async () => {
    osrm = await fakeOsrm();
    h = await startHarness({ routing: { osrmUrl: osrm.url, geocoder: null } });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    // Дисциплинарната употреба е възможна само извън CCNL Logistica (SPEC инв. 91).
    await h.db.payrollConfig.create({ data: { companyId: B.id, ccnl: 'CUSTOM', codes: {} } });
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    await enableTracking(h, A.id, {
      accessPurposes: ['OPERATIONS', 'CUSTOMER_CLAIM'],
      routeReconstruction: true,
    });
    driverId = A.drivers[0]!.id;
    const dev = await activateDevice(h, disp, driverId);
    tripId = (await createTrip(h, disp, driverId)).tripId;

    // Сесия 1: три проби, пауза, две проби (втората — обиколка); сесия 2: две проби.
    const session = (startedAt: Date, endedAt: Date) =>
      h.db.trackingSession.create({
        data: { companyId: A.id, driverId, deviceId: dev.deviceId, tripId, startedAt, endedAt },
      });
    const s1 = await session(at(-60), at(1250));
    const s2 = await session(at(1400), at(1900));
    await h.db.trackingBreak.create({
      data: { sessionId: s1.id, startedAt: at(650), endedAt: at(850) },
    });
    const put = (sessionId: string, s: number, lat: number, lng: number) =>
      h.db.positionSample.create({
        data: {
          companyId: A.id,
          sessionId,
          tripId,
          driverId,
          recordedAt: at(s),
          lat,
          lng,
          purgeAt: new Date(Date.now() + 86_400_000),
        },
      });
    await put(s1.id, 0, 44.5, 11.3);
    await put(s1.id, 300, 44.5, 11.31);
    await put(s1.id, 600, 44.5, 11.32);
    await put(s1.id, 900, 44.5, 11.33);
    await put(s1.id, 1200, DETOUR_LAT, 11.34);
    await put(s2.id, 1500, 44.5, 11.35);
    await put(s2.id, 1800, 44.5, 11.36);
  });
  after(async () => {
    await h?.close();
    await osrm?.close();
  });

  const track = (purpose?: string, cookie = disp) =>
    call(h, 'GET', `/api/v1/trips/${tripId}/positions${purpose ? `?purpose=${purpose}` : ''}`, {
      cookie,
    });

  test('83: целта е задължителна и трябва да е от профила — и на живо, и за пътя', async () => {
    for (const path of [`/api/v1/trips/${tripId}/positions`, '/api/v1/live']) {
      const none = await call(h, 'GET', path, { cookie: disp });
      assert.equal(none.status, 400, path);
      assert.equal(none.json.error, 'PURPOSE_REQUIRED');
      const bad = await call(h, 'GET', `${path}?purpose=CURIOSITA`, { cookie: disp });
      assert.equal(bad.status, 400, `${path}: непозната цел`);
      const other = await call(h, 'GET', `${path}?purpose=SAFETY`, { cookie: disp });
      assert.equal(other.status, 403, `${path}: цел извън профила`);
      assert.equal(other.json.error, 'PURPOSE_NOT_ALLOWED');
    }
    assert.equal((await track(undefined, viewer)).status, 403, 'без право — 403 преди целта');
    const dispB = await login(h, B.users.DISPATCHER);
    assert.equal((await track('OPERATIONS', dispB)).status, 404, 'чужд курс');
  });

  test('83: реконструкция — по пътищата в рамките на прекъсванията, обиколката остава права', async () => {
    const before = osrm.seen.length;
    const r = await track('CUSTOMER_CLAIM');
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const body = r.json as unknown as TrackAnswer;
    assert.equal(body.reconstruction, 'ok');
    assert.equal(body.positions.length, 7, 'пробите — както досега');
    assert.deepEqual(
      body.segments.map((s) => s.kind),
      ['road', 'straight', 'road'],
    );
    // Сесия 1 до паузата: 3 проби, 2 пътни отсечки по 3 точки → 5 точки.
    assert.equal(body.segments[0]!.coords.length, 5);
    assert.deepEqual(body.segments[1]!.coords, [
      [11.33, 44.5],
      [11.34, DETOUR_LAT],
    ]);
    for (const [lng, lat] of body.segments.flatMap((s) => s.coords)) {
      assert.equal(Math.round(lng * 1e5) / 1e5, lng, 'до 5 знака');
      assert.equal(Math.round(lat * 1e5) / 1e5, lat, 'до 5 знака');
    }
    assert.ok(body.km > 0);

    // OSRM вижда всяко парче поотделно — нищо не минава през паузата и между сесиите.
    const asked = osrm.seen.slice(before);
    assert.deepEqual(
      asked.map((u) => decodeURIComponent(u.pathname.split('/').at(-1)!).split(';').length),
      [3, 2, 2],
    );
    for (const u of asked) {
      assert.equal(u.searchParams.get('steps'), 'true');
      assert.equal(u.searchParams.get('geometries'), 'geojson');
      const n = decodeURIComponent(u.pathname.split('/').at(-1)!).split(';').length;
      assert.equal(u.searchParams.get('bearings')?.split(';').length, n, 'посока за всяка точка');
      assert.equal(u.searchParams.get('radiuses'), Array(n).fill('50').join(';'));
    }

    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'positions.history', subjectDriverId: driverId },
      orderBy: { id: 'desc' },
    });
    assert.deepEqual(audit?.meta, { count: 7, purpose: 'CUSTOMER_CLAIM', reconstructed: true });
  });

  test('83: дисциплинарната употреба важи само за пробите след обявяването ѝ', async () => {
    const read = async () =>
      ((await track('OPERATIONS')).json as unknown as TrackAnswer).disciplinary;
    assert.equal(await read(), false, 'не е обявена');
    const declare = (since: Date) =>
      h.db.complianceProfile.update({
        where: { companyId: A.id },
        data: { disciplinaryUse: true, disciplinarySince: since },
      });
    await declare(at(1000));
    assert.equal(await read(), false, 'част от пробите са отпреди обявяването');
    await declare(at(-100));
    assert.equal(await read(), true, 'всички проби са след обявяването');
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { disciplinaryUse: false, disciplinarySince: null },
    });
  });

  test('83: без реконструкция — правите линии, прекъснати; OSRM не се пита', async () => {
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { routeReconstruction: false },
    });
    const before = osrm.seen.length;
    const body = (await track('OPERATIONS')).json as unknown as TrackAnswer;
    assert.equal(body.reconstruction, 'off');
    assert.deepEqual(
      body.segments.map((s) => [s.kind, s.coords.length]),
      [
        ['straight', 3],
        ['straight', 2],
        ['straight', 2],
      ],
    );
    assert.equal(osrm.seen.length, before);
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { routeReconstruction: true },
    });
  });

  test('83: OSRM не отговаря → правите линии и „unavailable“', async () => {
    osrm.down = true;
    const r = await track('OPERATIONS');
    osrm.down = false;
    assert.equal(r.status, 200);
    const body = r.json as unknown as TrackAnswer;
    assert.equal(body.reconstruction, 'unavailable');
    assert.ok(body.segments.every((s) => s.kind === 'straight'));
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'positions.history' },
      orderBy: { id: 'desc' },
    });
    assert.equal((audit?.meta as { reconstructed: boolean }).reconstructed, false);
  });

  test('83: пътят е изключен → 403 ROUTE_VIEW_OFF, картата на живо остава', async () => {
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { routeView: false, routeReconstruction: false, routeClause: null },
    });
    const r = await track('OPERATIONS');
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'ROUTE_VIEW_OFF');
    // Отворена сесия — /live чете позиция и пише одита с целта.
    const device = await h.db.device.findFirstOrThrow({ where: { driverId } });
    const open = await h.db.trackingSession.create({
      data: { companyId: A.id, driverId, deviceId: device.id, tripId },
    });
    const live = await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: disp });
    assert.equal(live.status, 200);
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'positions.live', entityId: open.id },
      orderBy: { id: 'desc' },
    });
    assert.equal((audit?.meta as { purpose: string } | undefined)?.purpose, 'OPERATIONS');
    await h.db.trackingSession.update({ where: { id: open.id }, data: { endedAt: new Date() } });
    await enableTracking(h, A.id, {
      accessPurposes: ['OPERATIONS', 'CUSTOMER_CLAIM'],
      routeReconstruction: true,
    });
  });

  test('83: шофьорът вижда правилата на пътя в tracking/me', async () => {
    const dev = await activateDevice(h, disp, A.drivers[1]!.id);
    const r = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.equal(r.status, 200);
    const p = r.json.profile as Record<string, unknown>;
    assert.equal(p.routeView, true);
    assert.equal(p.routeReconstruction, true);
    assert.deepEqual(p.accessPurposes, ['OPERATIONS', 'CUSTOMER_CLAIM']);
    assert.equal(p.disciplinaryUse, false);
  });

  test('83: профилът — клауза, цели, реконструкция само с пътя; одитът ги пази', async () => {
    const owner = await login(h, B.users.OWNER);
    const base = {
      active: false,
      samplingSeconds: 300,
      retentionDays: 30,
      maxSessionHours: 14,
      liveViewRoles: [],
      accessPurposes: [],
      password: B.users.OWNER.password,
      totpCode: '000000',
    };
    const put = (over: Record<string, unknown>) =>
      call(h, 'PUT', '/api/v1/compliance-profile', { cookie: owner, body: { ...base, ...over } });
    const cases: [Record<string, unknown>, string][] = [
      [{ routeView: true, accessPurposes: ['OPERATIONS'] }, 'ROUTE_CLAUSE_REQUIRED'],
      [{ routeView: true, routeClause: 'Art. 3' }, 'PURPOSES_REQUIRED'],
      [{ liveViewRoles: ['DISPATCHER'] }, 'PURPOSES_REQUIRED'],
      [{ routeReconstruction: true, accessPurposes: ['OPERATIONS'] }, 'RECONSTRUCTION_NEEDS_ROUTE'],
    ];
    for (const [over, error] of cases) {
      const r = await put(over);
      assert.equal(r.status, 400, JSON.stringify(over));
      assert.equal(r.json.error, error, JSON.stringify(over));
    }
    assert.equal(
      (await put({ accessPurposes: ['SAFETY', 'SAFETY'] })).status,
      400,
      'без повторения',
    );

    await h.db.user.update({ where: { id: B.users.OWNER.id }, data: { totpLastStep: null } });
    const ok = await put({
      liveViewRoles: ['DISPATCHER'],
      accessPurposes: ['SAFETY', 'ASSET'],
      routeView: true,
      routeClause: 'Accordo RSU 12/2026, art. 4',
      routeReconstruction: true,
      disciplinaryUse: true,
      totpCode: currentTotp(B.users.OWNER),
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const read = await call(h, 'GET', '/api/v1/compliance-profile', { cookie: owner });
    const p = read.json.profile as Record<string, unknown>;
    assert.equal(p.routeView, true);
    assert.equal(p.routeClause, 'Accordo RSU 12/2026, art. 4');
    assert.equal(p.routeReconstruction, true);
    assert.deepEqual(p.accessPurposes, ['SAFETY', 'ASSET']);
    assert.equal(p.disciplinaryUse, true);
    const since = p.disciplinarySince as string;
    assert.ok(Date.now() - Date.parse(since) < 60_000, 'обявена сега');

    // Повторен запис не мести датата; изключването я маха.
    const again = async (over: Record<string, unknown>) => {
      await h.db.user.update({ where: { id: B.users.OWNER.id }, data: { totpLastStep: null } });
      const r = await put({
        liveViewRoles: ['DISPATCHER'],
        accessPurposes: ['SAFETY', 'ASSET'],
        routeView: true,
        routeClause: 'Accordo RSU 12/2026, art. 4',
        routeReconstruction: true,
        totpCode: currentTotp(B.users.OWNER),
        ...over,
      });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const got = await call(h, 'GET', '/api/v1/compliance-profile', { cookie: owner });
      return (got.json.profile as Record<string, unknown>).disciplinarySince;
    };
    assert.equal(await again({ disciplinaryUse: true }), since);
    assert.equal(await again({ disciplinaryUse: false }), null);
    await assert.rejects(
      h.db.complianceProfile.update({
        where: { companyId: B.id },
        data: { disciplinaryUse: true },
      }),
      'CHECK: обявена без дата',
    );
    assert.equal((await again({ disciplinaryUse: true })) !== null, true);
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: B.id, action: 'compliance.update' },
      orderBy: { id: 'desc' },
    });
    const after = (audit?.meta as { after: Record<string, unknown> }).after;
    assert.equal(after.routeView, true);
    assert.deepEqual(after.accessPurposes, ['SAFETY', 'ASSET']);

    await assert.rejects(
      h.db.complianceProfile.update({
        where: { companyId: B.id },
        data: { routeView: false },
      }),
      'CHECK: реконструкция без път',
    );
  });
});
