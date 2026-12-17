import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** ADR (SPEC инв. 101): ориентировъчни предупреждения и отметките на превозвача, никога блокиращи. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Adr {
  warnings: string[];
  check: { document: boolean; instructions: boolean; equipment: boolean; at: string | null };
}

describe('ADR (М36)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    disp = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  const get = async (tripId: string) =>
    (await call(h, 'GET', `/api/v1/trips/${tripId}`, { cookie: disp })).json.trip as {
      adr: Adr | null;
    };

  test('101: no dangerous goods — no ADR block and no badge', async () => {
    const { tripId } = await createTrip(h, disp, A.drivers[0]!.id, 2);
    assert.equal((await get(tripId)).adr, null);
    const list = await call(h, 'GET', '/api/v1/trips?date=2026-12-02', { cookie: disp });
    const row = (list.json.trips as { id: string; adr: boolean }[]).find((t) => t.id === tripId);
    assert.equal(row?.adr, false);
  });

  test('101: warnings from the deadlines and the checks; the checks are written with author and time', async () => {
    const driverId = A.drivers[0]!.id;
    const { tripId, stopIds } = await createTrip(h, disp, driverId, 2);
    await h.db.stop.update({
      where: { id: stopIds[1]! },
      data: { dangerousGoods: 'UN 1203 BENZINA, 3, II, (D/E)' },
    });
    await h.db.trip.update({ where: { id: tripId }, data: { vehicleId: A.vehicleId } });
    const list = await call(h, 'GET', '/api/v1/trips?date=2026-12-02', { cookie: disp });
    assert.equal(
      (list.json.trips as { id: string; adr: boolean }[]).find((t) => t.id === tripId)?.adr,
      true,
    );
    assert.deepEqual((await get(tripId)).adr?.warnings, ['ADR_DRIVER_CERT', 'ADR_CHECKS']);

    await h.db.deadline.createMany({
      data: [
        { companyId: A.id, driverId, kind: 'ADR_AUTISTA', dueOn: new Date('2026-01-31') },
        { companyId: A.id, driverId, kind: 'ADR_AUTISTA', dueOn: new Date('2031-01-31') },
        {
          companyId: A.id,
          vehicleId: A.vehicleId,
          kind: 'ADR_VEICOLO',
          dueOn: new Date('2026-11-30'),
        },
      ],
    });
    assert.deepEqual((await get(tripId)).adr?.warnings, ['ADR_VEHICLE_CERT', 'ADR_CHECKS']);

    const put = (body: unknown, cookie = disp) =>
      call(h, 'PUT', `/api/v1/trips/${tripId}/adr-check`, { cookie, body });
    assert.equal((await put({ document: true, instructions: true })).status, 400);
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await put({ document: true, instructions: true, equipment: true }, viewer)).status,
      403,
    );
    const B = await seedCompany(h, 'beta');
    assert.equal(
      (
        await put(
          { document: true, instructions: true, equipment: true },
          await login(h, B.users.DISPATCHER),
        )
      ).status,
      404,
    );
    const ok = await put({ document: true, instructions: true, equipment: true });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.deepEqual((ok.json.adr as Adr).warnings, ['ADR_VEHICLE_CERT']);
    const t = await h.db.trip.findUniqueOrThrow({ where: { id: tripId } });
    assert.ok(t.adrCheckedAt);
    assert.equal(t.adrCheckedById, A.users.DISPATCHER.id);
    const log = await h.db.auditLog.findFirst({
      where: { entityId: tripId, action: 'trip.adr.check' },
    });
    assert.deepEqual(log?.meta, { document: true, instructions: true, equipment: true });

    await h.db.trip.update({ where: { id: tripId }, data: { status: 'COMPLETED' } });
    const closed = await put({ document: false, instructions: true, equipment: true });
    assert.equal(closed.status, 409);
    assert.equal(closed.json.error, 'TRIP_CLOSED');
  });

  test('101: the warnings never block — the trip still starts and saves', async () => {
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[1]!.id, 2);
    await h.db.stop.update({ where: { id: stopIds[0]! }, data: { dangerousGoods: 'UN 1830' } });
    const r = await call(h, 'PATCH', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: { status: 'IN_PROGRESS' },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
  });
});
