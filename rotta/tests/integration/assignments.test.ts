import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { romeDate } from '../../src/domain/deadlines.js';

/** Разпределението на камионите по шофьори с история (SPEC инв. 77). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;
const day = (n: number) => romeDate(new Date(Date.now() + n * DAY));

describe('камиони и шофьори (М16)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp = '';
  let second = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    const v = await call(h, 'POST', '/api/v1/vehicles', {
      cookie: disp,
      body: { plate: 'GG222HH', description: 'Furgone' },
    });
    second = (v.json.item as { id: string }).id;
  });
  after(async () => {
    await h?.close();
  });

  const assign = (vehicleId: string, body: object, cookie = disp) =>
    call(h, 'POST', `/api/v1/vehicles/${vehicleId}/assignments`, { cookie, body });

  test('77: DISPATCHER+ дава камион на шофьор от дата; чужд шофьор или камион → 404', async () => {
    const [d1] = A.drivers;
    assert.equal(
      (
        await assign(
          A.vehicleId,
          { driverId: d1!.id, fromDate: day(-10) },
          await login(h, A.users.VIEWER),
        )
      ).status,
      403,
    );
    assert.equal(
      (await assign(A.vehicleId, { driverId: B.drivers[0]!.id, fromDate: day(0) })).status,
      404,
    );
    const otherVehicle = await h.db.vehicle.findFirstOrThrow({ where: { companyId: B.id } });
    assert.equal(
      (await assign(otherVehicle.id, { driverId: d1!.id, fromDate: day(0) })).status,
      404,
    );
    assert.equal(
      (await assign(A.vehicleId, { driverId: d1!.id, fromDate: day(0), toDate: day(-1) })).status,
      400,
      'до е преди от',
    );
    const ok = await assign(A.vehicleId, {
      driverId: d1!.id,
      fromDate: day(-10),
      note: 'Titolare',
    });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'vehicle.assign' } }),
      1,
    );
  });

  test('77: същата двойка не се застъпва; камион за двама и шофьор с два камиона — да', async () => {
    const [d1, d2] = A.drivers;
    const overlap = await assign(A.vehicleId, {
      driverId: d1!.id,
      fromDate: day(-3),
      toDate: day(5),
    });
    assert.equal(overlap.status, 409);
    assert.equal(overlap.json.error, 'ASSIGNMENT_OVERLAP');
    assert.equal(
      (await assign(A.vehicleId, { driverId: d2!.id, fromDate: day(-2) })).status,
      201,
      'втора смяна на същия камион',
    );
    assert.equal(
      (await assign(second, { driverId: d1!.id, fromDate: day(0) })).status,
      201,
      'шофьорът с още един камион',
    );
    const today = await call(h, 'GET', `/api/v1/vehicle-assignments?date=${day(0)}`, {
      cookie: await login(h, A.users.VIEWER),
    });
    const active = today.json.assignments as { driverId: string; plate: string }[];
    assert.deepEqual(
      active
        .filter((a) => a.driverId === d1!.id)
        .map((a) => a.plate)
        .sort(),
      ['FXALFA1', 'GG222HH'],
    );
    const past = await call(h, 'GET', `/api/v1/vehicle-assignments?date=${day(-20)}`, {
      cookie: disp,
    });
    assert.deepEqual(past.json.assignments, [], 'преди първото разпределение — нищо');
  });

  test('77: приключване, история по камион и по шофьор; започнатото преди днес не се трие, днешното и бъдещото — да', async () => {
    const [d1, d2] = A.drivers;
    const list = await call(h, 'GET', `/api/v1/vehicles/${A.vehicleId}/assignments`, {
      cookie: disp,
    });
    const rows = list.json.assignments as {
      id: string;
      driver: { id: string };
      toDate: string | null;
    }[];
    assert.equal(rows.length, 2);
    const mine = rows.find((r) => r.driver.id === d1!.id)!;
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/vehicle-assignments/${mine.id}`, { cookie: disp })).json
        .error,
      'ASSIGNMENT_STARTED',
    );
    const ended = await call(h, 'PATCH', `/api/v1/vehicle-assignments/${mine.id}`, {
      cookie: disp,
      body: { toDate: day(-1) },
    });
    assert.equal(ended.status, 200, JSON.stringify(ended.json));
    const now = await call(h, 'GET', `/api/v1/vehicle-assignments?date=${day(0)}`, {
      cookie: disp,
    });
    assert.ok(
      !(now.json.assignments as { driverId: string; vehicleId: string }[]).some(
        (a) => a.driverId === d1!.id && a.vehicleId === A.vehicleId,
      ),
      'приключеното не е активно днес',
    );
    // Дадено днес по грешка: още няма ден история — изтрива се, а одитът пази какво е било.
    const todays = await assign(A.vehicleId, {
      driverId: d1!.id,
      fromDate: day(0),
      toDate: day(20),
    });
    assert.equal(todays.status, 201, JSON.stringify(todays.json));
    const todaysId = (todays.json.assignment as { id: string }).id;
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/vehicle-assignments/${todaysId}`, { cookie: disp })).status,
      200,
      'започнатото днес — може да се изтрие',
    );
    const gone = await h.db.auditLog.findFirst({
      where: { entityId: todaysId, action: 'vehicle.assign.delete' },
    });
    assert.deepEqual(gone?.meta, {
      vehicleId: A.vehicleId,
      fromDate: day(0),
      toDate: day(20),
    });
    const later = await assign(A.vehicleId, { driverId: d1!.id, fromDate: day(30) });
    assert.equal(later.status, 201, 'след края може отново');
    const laterId = (later.json.assignment as { id: string }).id;
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/vehicle-assignments/${laterId}`, { cookie: disp })).status,
      200,
      'бъдещо — може да се махне',
    );
    const byDriver = await call(h, 'GET', `/api/v1/drivers/${d2!.id}/assignments`, {
      cookie: disp,
    });
    assert.deepEqual(
      (byDriver.json.assignments as { vehicle: { plate: string } }[]).map((a) => a.vehicle.plate),
      ['FXALFA1'],
    );
    const other = await call(h, 'GET', `/api/v1/vehicles/${A.vehicleId}/assignments`, {
      cookie: await login(h, B.users.OWNER),
    });
    assert.equal(other.status, 404);
    const patchOther = await call(h, 'PATCH', `/api/v1/vehicle-assignments/${mine.id}`, {
      cookie: await login(h, B.users.OWNER),
      body: { toDate: null },
    });
    assert.equal(patchOther.status, 404);
  });
});
