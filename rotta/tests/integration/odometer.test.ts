import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Километраж, история на шофьора, отчет за офиса (SPEC инв. 60). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface OpResult {
  opId: string;
  status: string;
}

describe('километраж и история (М7)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let mgr: string;
  let mgrB: string;
  let dev: DeviceTokens;
  let other: DeviceTokens;
  let driverId: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    mgr = await login(h, A.users.MANAGER);
    mgrB = await login(h, B.users.MANAGER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
    other = await activateDevice(h, disp, A.drivers[1]!.id);
  });
  after(async () => {
    await h?.close();
  });

  const odo = (
    d: DeviceTokens,
    tripId: string,
    kind: 'START' | 'END',
    km: number,
    opId = randomUUID(),
  ) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      origin: null,
      body: {
        ops: [{ opId, type: 'ODOMETER', tripId, kind, km, readAt: new Date().toISOString() }],
      },
    });
  const status = (r: { json: Record<string, unknown> }) =>
    (r.json.results as OpResult[])[0]!.status;

  async function tripWithVehicle(): Promise<string> {
    const t = await createTrip(h, disp, driverId);
    const r = await call(h, 'PATCH', `/api/v1/trips/${t.tripId}`, {
      cookie: disp,
      body: { vehicleId: A.vehicleId },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return t.tripId;
  }

  test('60: старт и край — веднъж, край ≥ старт и до 2000 km; превозното средство пази последното', async () => {
    const tripId = await tripWithVehicle();
    assert.equal(status(await odo(other, tripId, 'START', 120_000)), 'NOT_FOUND');
    const opId = randomUUID();
    assert.equal(status(await odo(dev, tripId, 'START', 120_000, opId)), 'APPLIED');
    assert.equal(status(await odo(dev, tripId, 'START', 120_000, opId)), 'APPLIED', 'същият opId');
    assert.equal(status(await odo(dev, tripId, 'START', 120_050)), 'CONFLICT', 'второ показание');
    assert.equal(status(await odo(dev, tripId, 'END', 119_990)), 'CONFLICT', 'по-малко от старта');
    assert.equal(status(await odo(dev, tripId, 'END', 122_001)), 'CONFLICT', 'над 2000 km');
    assert.equal(status(await odo(dev, tripId, 'END', 120_412)), 'APPLIED');
    for (const km of [-1, 10_000_000, 1.5]) {
      assert.equal((await odo(dev, tripId, 'END', km)).status, 400, String(km));
    }
    const trip = await h.db.trip.findUniqueOrThrow({ where: { id: tripId } });
    assert.equal(trip.odometerStartKm, 120_000);
    assert.equal(trip.odometerEndKm, 120_412);
    const v = await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } });
    assert.equal(v.odometerKm, 120_412);
    assert.equal(
      await h.db.auditLog.count({ where: { action: 'trip.odometer', entityId: tripId } }),
      2,
    );

    // An older trip read later never takes the vehicle's counter back.
    const older = await tripWithVehicle();
    await odo(dev, older, 'START', 99_000);
    const still = await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } });
    assert.equal(still.odometerKm, 120_412);
  });

  test('60: две показания едновременно — едното минава, другото CONFLICT, никога 500', async () => {
    for (let i = 0; i < 4; i++) {
      const tripId = await tripWithVehicle();
      const [a, b] = await Promise.all([
        odo(dev, tripId, 'START', 130_000),
        odo(dev, tripId, 'END', 129_000),
      ]);
      assert.deepEqual([a.status, b.status], [200, 200], JSON.stringify([a.json, b.json]));
      assert.deepEqual([status(a), status(b)].sort(), ['APPLIED', 'CONFLICT']);
    }
  });

  test('60: историята на шофьора — само неговите курсове, с км по таблото и по маршрута', async () => {
    const tripId = await tripWithVehicle();
    const stops = await h.db.stop.findMany({ where: { tripId }, orderBy: { seq: 'asc' } });
    await h.db.stop.update({ where: { id: stops[1]!.id }, data: { legDistanceM: 41_200 } });
    await odo(dev, tripId, 'START', 130_000);
    await odo(dev, tripId, 'END', 130_046);
    await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_COMPLETE',
            stopId: stops[0]!.id,
            completedAt: new Date().toISOString(),
          },
        ],
      },
    });
    const mine = await call(h, 'GET', '/api/driver/v1/trip-history', { bearer: dev.accessToken });
    assert.equal(mine.status, 200);
    const row = (mine.json.trips as Record<string, unknown>[]).find((t) => t.id === tripId)!;
    assert.deepEqual(row.stops, { done: 1, failed: 0, total: 2 });
    assert.equal(row.odometerStartKm, 130_000);
    assert.equal(row.drivenKm, 46);
    assert.equal(row.routeKm, 41.2);
    assert.equal(row.plate, 'FXALFA1');
    const theirs = await call(h, 'GET', '/api/driver/v1/trip-history', {
      bearer: other.accessToken,
    });
    assert.ok(
      !(theirs.json.trips as { id: string }[]).some((t) => t.id === tripId),
      'само собствените',
    );
  });

  test('60: отчет за офиса — MANAGER+, период до 92 дни, само своята фирма', async () => {
    const q = '/api/v1/reports/km?from=2026-11-01&to=2026-12-31';
    assert.equal((await call(h, 'GET', q, { cookie: disp })).status, 403);
    const r = await call(h, 'GET', q, { cookie: mgr });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const rows = r.json.trips as { driver: { id: string } | null; drivenKm: number | null }[];
    assert.ok(rows.length >= 2);
    assert.ok(rows.some((x) => x.drivenKm === 412));
    assert.ok(
      rows.every((x) => !x.driver || x.driver.id === driverId || x.driver.id === A.drivers[1]!.id),
    );
    const foreign = await call(h, 'GET', q, { cookie: mgrB });
    assert.equal((foreign.json.trips as unknown[]).length, 0);
    assert.equal(r.json.truncated, false);
    const km = (from: string) =>
      call(h, 'GET', `/api/v1/reports/km?from=${from}&to=2026-12-31`, { cookie: mgr });
    assert.equal((await km('2026-10-01')).status, 200, '92 дни с двата края');
    assert.equal((await km('2026-09-30')).status, 400, '93 дни');
  });
});
