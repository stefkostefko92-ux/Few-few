import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { computeTripEta, purgeStopGps } from '../../src/services/stop-gps.js';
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
import { exportData } from './export-fixture.js';
import { fakeOsrm, type FakeOsrm } from './route-view-fixture.js';

/**
 * ETA from the phone's positions and the arrival near a stop (SPEC inv. 107): the module and the clause first,
 * only accepted positions, the customer sees a rounded ETA, the arrival only roles that see positions, nothing
 * goes to the phone, everything goes away with the stop or the position.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const MIN = 60_000;
const STOP1 = { lat: 44.5, lng: 11.34 };
const STOP2 = { lat: 44.6, lng: 11.5 };

describe('Arrivi stimati (M40)', { skip }, () => {
  let h: Harness;
  let osrm: FakeOsrm;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp = '';
  let viewer = '';
  let clock = new Date(Date.now() - 60 * MIN);
  let tripId = '';
  let stopIds: string[] = [];
  let bearer = '';
  let sessionId = '';
  const tick = (m: number) => (clock = new Date(clock.getTime() + m * MIN));
  const routing = () => ({ osrmUrl: osrm.url, geocoder: null });
  const onModule = (companyId: string, userId: string) =>
    h.db.moduleConsent.create({
      data: {
        companyId,
        module: 'GPS_ETA',
        contractVersion: CONTRACT_VERSION,
        enabledAt: new Date(),
        enabledById: userId,
      },
    });
  const post = (lat: number, lng: number, accuracyM?: number) =>
    call(h, 'POST', '/api/driver/v1/positions', {
      bearer,
      body: {
        sessionId,
        samples: [
          { recordedAt: clock.toISOString(), lat, lng, ...(accuracyM ? { accuracyM } : {}) },
        ],
      },
    });

  before(async () => {
    osrm = await fakeOsrm();
    h = await startHarness({ routing: routing() }, { now: () => clock });
    A = await seedCompany(h, 'eta-a');
    B = await seedCompany(h, 'eta-b');
    disp = await login(h, A.users.DISPATCHER);
    viewer = await login(h, A.users.VIEWER);
    await enableTracking(h, A.id, { samplingSeconds: 300 });
    await onModule(A.id, A.users.OWNER.id);
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: {
        etaFromPositions: true,
        arrivalDetection: true,
        arrivalRadiusM: 300,
        positionUseClause: 'Accordo RSU 2026, art. 5',
      },
    });
    const driverId = A.drivers[0]!.id;
    const dev = await activateDevice(h, disp, driverId);
    bearer = dev.accessToken;
    ({ tripId, stopIds } = await createTrip(h, disp, driverId, 3));
    await h.db.stop.update({ where: { id: stopIds[0]! }, data: { ...STOP1, status: 'DONE' } });
    await h.db.stop.update({ where: { id: stopIds[1]! }, data: STOP1 });
    await h.db.stop.update({ where: { id: stopIds[2]! }, data: STOP2 });
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', { bearer, body: { tripId } });
    assert.equal(s.status, 200, JSON.stringify(s.json));
    sessionId = String(s.json.sessionId);
  });
  after(async () => {
    await h?.close();
    await osrm?.close();
  });

  test('107: the flags need the module, the clause, and viewers for the arrival', async () => {
    const owner = await login(h, B.users.OWNER);
    const put = async (over: Record<string, unknown>) => {
      await h.db.user.update({ where: { id: B.users.OWNER.id }, data: { totpLastStep: null } });
      return call(h, 'PUT', '/api/v1/compliance-profile', {
        cookie: owner,
        body: {
          active: false,
          samplingSeconds: 300,
          retentionDays: 30,
          maxSessionHours: 14,
          liveViewRoles: ['DISPATCHER'],
          accessPurposes: ['OPERATIONS'],
          password: B.users.OWNER.password,
          totpCode: currentTotp(B.users.OWNER, clock),
          ...over,
        },
      });
    };
    const clause = { positionUseClause: 'Accordo RSU 2026, art. 5' };
    let r = await put({ etaFromPositions: true, ...clause });
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'MODULE_OFF');
    await onModule(B.id, B.users.OWNER.id);
    r = await put({ etaFromPositions: true });
    assert.equal(r.json.error, 'POSITION_USE_CLAUSE_REQUIRED');
    r = await put({ arrivalDetection: true, liveViewRoles: [], accessPurposes: [], ...clause });
    assert.equal(r.json.error, 'ARRIVAL_NEEDS_VIEWERS');
    r = await put({ arrivalRadiusM: 50, arrivalDetection: true, ...clause });
    assert.equal(r.status, 400, 'радиусът е 100–1000 m');
    r = await put({
      etaFromPositions: true,
      arrivalDetection: true,
      arrivalRadiusM: 500,
      ...clause,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const p = r.json.profile as Record<string, unknown>;
    assert.equal(p.etaFromPositions, true);
    assert.equal(p.arrivalDetection, true);
    assert.equal(p.arrivalRadiusM, 500);
    assert.equal(p.positionUseClause, 'Accordo RSU 2026, art. 5');

    const dev = await activateDevice(h, await login(h, B.users.DISPATCHER), B.drivers[0]!.id);
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    const mp = me.json.profile as Record<string, unknown>;
    assert.equal(mp.etaFromPositions, true, 'шофьорът вижда какво е включено');
    assert.equal(mp.arrivalRadiusM, 500);
  });

  test('107: the first accepted position near a pending stop is the arrival; only position viewers see it', async () => {
    tick(5);
    assert.equal((await post(STOP2.lat - 0.05, STOP2.lng)).json.accepted, 1, 'далеч');
    assert.equal(await h.db.stopGps.count({ where: { nearAt: { not: null } } }), 0);
    tick(6);
    assert.equal((await post(STOP1.lat + 0.0025, STOP1.lng, 800)).json.accepted, 1);
    assert.equal(await h.db.stopGps.count({ where: { nearAt: { not: null } } }), 0, 'неточна');
    tick(6);
    const firstAt = clock.toISOString();
    assert.equal((await post(STOP1.lat + 0.0025, STOP1.lng, 15)).json.accepted, 1);
    tick(6);
    assert.equal((await post(STOP1.lat, STOP1.lng, 10)).json.accepted, 1);
    const rows = await h.db.stopGps.findMany({ where: { companyId: A.id, nearAt: { not: null } } });
    assert.deepEqual(
      rows.map((r) => [r.stopId, r.nearAt?.toISOString()]),
      [[stopIds[1], firstAt]],
      'само чакащата спирка, първата позиция',
    );

    const board = (cookie: string) => call(h, 'GET', '/api/v1/board?date=2026-12-02', { cookie });
    const stopOf = (r: Awaited<ReturnType<typeof board>>) =>
      (r.json.trips as { stops: Record<string, unknown>[] }[])[0]!.stops[1]!;
    assert.equal(stopOf(await board(disp)).nearAt, firstAt);
    const v = await board(viewer);
    assert.equal(v.status, 200);
    assert.equal(stopOf(v).nearAt, undefined, 'VIEWER не вижда позициите');
  });

  test('107: the job writes the ETA of pending stops; the link rounds it; the phone gets nothing', async () => {
    const jobs = await h.db.job.count({ where: { kind: 'ETA_TRIP', doneAt: null } });
    assert.equal(jobs, 1, 'по една чакаща задача на курс');
    const last = clock;
    await computeTripEta(h.db, routing(), tripId, clock);
    const rows = await h.db.stopGps.findMany({
      where: { tripId, etaAt: { not: null } },
      orderBy: { etaAt: 'asc' },
    });
    assert.deepEqual(
      rows.map((r) => r.stopId),
      [stopIds[1], stopIds[2]],
    );
    assert.equal(rows[0]!.etaBasisAt?.toISOString(), last.toISOString());
    // fakeOsrm: 60 s на отсечка × 1,15; втората — след 20 мин престой
    assert.equal(rows[0]!.etaAt!.getTime(), last.getTime() + 69_000);
    assert.equal(rows[1]!.etaAt!.getTime(), last.getTime() + 69_000 + 20 * MIN + 69_000);

    const l = await call(h, 'POST', `/api/v1/trips/${tripId}/tracking-link`, { cookie: disp });
    const pub = await call(h, 'GET', `/t/${String(l.json.token)}`, { origin: null });
    // Първата спирка е готова; втората чака.
    const eta = (pub.json.stops as { eta: string | null }[])[1]!.eta;
    assert.ok(eta, JSON.stringify(pub.json));
    assert.equal(new Date(eta).getTime() % (15 * MIN), 0, 'закръглено до 15 мин');
    assert.ok(new Date(eta).getTime() >= rows[0]!.etaAt!.getTime());

    const phone = await call(h, 'GET', '/api/driver/v1/trips', { bearer });
    const text = JSON.stringify(phone.json);
    assert.ok(
      !text.includes('etaBasisAt') && !text.includes('nearAt'),
      'телефонът не получава нищо',
    );

    tick(40);
    const stale = await call(h, 'GET', `/t/${String(l.json.token)}`, { origin: null });
    assert.equal(
      (stale.json.stops as { eta: string | null }[])[1]!.eta,
      null,
      'старата ETA не важи',
    );
  });

  test('107: the export carries the estimates; the worker drops finished and expired ones', async () => {
    const data = await exportData(h, await login(h, A.users.OWNER));
    assert.ok((data.stopGps as unknown[]).length >= 2);
    await h.db.stop.update({ where: { id: stopIds[1]! }, data: { status: 'DONE' } });
    await h.db.stopGps.update({
      where: { stopId: stopIds[2]! },
      data: { purgeAt: new Date(clock.getTime() + 10 * MIN) },
    });
    await purgeStopGps(h.db, clock);
    assert.equal(
      await h.db.stopGps.count({ where: { stopId: stopIds[1]! } }),
      0,
      'спирката е готова',
    );
    assert.equal(await h.db.stopGps.count({ where: { stopId: stopIds[2]! } }), 1);
    await purgeStopGps(h.db, new Date(clock.getTime() + 11 * MIN));
    assert.equal(await h.db.stopGps.count({ where: { stopId: stopIds[2]! } }), 0, 'срокът изтече');
  });

  test('107: a closed trip shows no estimate to the customer and the job writes none', async () => {
    const customer = (
      await call(h, 'POST', '/api/v1/customers', {
        cookie: disp,
        body: { name: 'Ceramiche Sassuolo', address: 'x' },
      })
    ).json.customer as { id: string };
    const t = await createTrip(h, disp, A.drivers[1]!.id, 2);
    await h.db.trip.update({ where: { id: t.tripId }, data: { customerId: customer.id } });
    await h.db.stop.update({ where: { id: t.stopIds[1]! }, data: STOP2 });
    const etaAt = new Date(clock.getTime() + 30 * MIN);
    await h.db.stopGps.create({
      data: {
        stopId: t.stopIds[1]!,
        companyId: A.id,
        tripId: t.tripId,
        etaAt,
        etaBasisAt: clock,
        purgeAt: new Date(clock.getTime() + 60 * MIN),
      },
    });
    const link = await call(h, 'POST', `/api/v1/customers/${customer.id}/portal-link`, {
      cookie: disp,
    });
    const path = new URL(String(link.json.url)).pathname;
    const etaOn = async () => {
      const r = await call(h, 'GET', path, { origin: null });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const trip = (r.json.trips as { id: string; stops: { etaAt: string | null }[] }[]).find(
        (x) => x.id === t.tripId,
      );
      return trip?.stops.at(-1)?.etaAt ?? null;
    };
    assert.ok(await etaOn(), 'отворен курс — пресната ETA');

    await h.db.trip.update({ where: { id: t.tripId }, data: { status: 'CANCELLED' } });
    assert.equal(await etaOn(), null, 'отменен — без ETA');
    assert.equal(await computeTripEta(h.db, routing(), t.tripId, clock), 0);
    assert.equal(
      (await h.db.stopGps.findUniqueOrThrow({ where: { stopId: t.stopIds[1]! } })).etaAt?.getTime(),
      etaAt.getTime(),
      'задачата не пише за затворен курс',
    );
  });

  test('107: a trip closed or a newer position while OSRM computes — nothing is written', async () => {
    const { status } = await h.db.trip.findUniqueOrThrow({ where: { id: tripId } });
    const written = () => h.db.stopGps.count({ where: { tripId, etaAt: { not: null } } });
    tick(6);
    assert.equal((await post(STOP1.lat - 0.05, STOP1.lng)).json.accepted, 1);
    const before = await written();
    osrm.beforeAnswer = async () => {
      await h.db.trip.update({ where: { id: tripId }, data: { status: 'CANCELLED' } });
    };
    try {
      assert.equal(
        await computeTripEta(h.db, routing(), tripId, clock),
        0,
        'отменен междувременно',
      );
    } finally {
      osrm.beforeAnswer = null;
      await h.db.trip.update({ where: { id: tripId }, data: { status } });
    }
    const at = clock;
    osrm.beforeAnswer = async () => {
      osrm.beforeAnswer = null;
      tick(6);
      assert.equal((await post(STOP1.lat - 0.04, STOP1.lng)).json.accepted, 1);
    };
    assert.equal(await computeTripEta(h.db, routing(), tripId, at), 0, 'по-нова позиция');
    assert.equal(await written(), before);
    assert.ok((await computeTripEta(h.db, routing(), tripId, clock)) > 0, 'без състезание — пише');
    await h.db.stopGps.deleteMany({ where: { tripId } });
  });

  test('107: turning the module off drops the flags and the estimates', async () => {
    await h.db.stopGps.create({
      data: { stopId: stopIds[2]!, companyId: A.id, tripId, nearAt: clock, purgeAt: clock },
    });
    const owner = await login(h, A.users.OWNER);
    // Входът е взел TOTP стъпката; повторният вход иска нова.
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const r = await call(h, 'POST', '/api/v1/modules/GPS_ETA/disable', {
      cookie: owner,
      body: { password: A.users.OWNER.password, totpCode: currentTotp(A.users.OWNER, clock) },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const p = await h.db.complianceProfile.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(p.etaFromPositions, false);
    assert.equal(p.arrivalDetection, false);
    assert.equal(await h.db.stopGps.count({ where: { companyId: A.id } }), 0);
    tick(6);
    assert.equal((await post(STOP2.lat, STOP2.lng)).json.accepted, 1, 'позициите продължават');
    assert.equal(await h.db.stopGps.count({ where: { companyId: A.id } }), 0, 'без нищо изведено');
  });
});
