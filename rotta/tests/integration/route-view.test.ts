import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { login, call, type Harness, type SeedCompany } from './harness.js';
import {
  skip,
  startRouteWorld,
  trackOf,
  at,
  DETOUR_LAT,
  type FakeOsrm,
  type TrackAnswer,
} from './route-view-fixture.js';

/**
 * Пътят на курса (SPEC инв. 83): цел при всяко четене, реконструкцията по пътищата срещу фалшив OSRM, прекъсванията
 * по пауза и сесия, дисциплинарната употреба и недостъпният OSRM. Изключеният път, правилата за шофьора и
 * профилът са в `route-view-profile.test.ts`.
 */

describe('пътят на курса (инв. 83)', { skip }, () => {
  let h: Harness;
  let osrm: FakeOsrm;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let viewer: string;
  let tripId: string;
  let driverId: string;

  before(async () => {
    ({ h, osrm, A, B, disp, viewer, tripId, driverId } = await startRouteWorld());
  });
  after(async () => {
    await h?.close();
    await osrm?.close();
  });

  const track = (purpose?: string, cookie = disp) => trackOf(h, tripId, purpose, cookie);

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
});
