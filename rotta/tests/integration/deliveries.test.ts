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
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';
import { romeMonth, shiftMonth } from '../../src/domain/month.js';

/** Доставките на шофьора за месеца и проверката от офиса (SPEC инв. 78). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Row {
  stopId: string;
  tripId: string;
  name: string;
  city: string | null;
  checked: boolean;
}
interface Month {
  month: string;
  total: number;
  failedCount: number;
  pending: number;
  items: Row[];
  failed: Row[];
  checks: { checkedAt: string; deliveries: number; by?: string | null }[];
}

describe('доставките за месеца (М17)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let mgr: string;
  let mgrB: string;
  let dev: DeviceTokens;
  let other: DeviceTokens;
  let driverId: string;
  let stops: string[];
  const month = romeMonth(new Date());

  const done = (d: DeviceTokens, stopId: string, at = new Date(Date.now() - 60_000)) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      body: {
        ops: [{ opId: randomUUID(), type: 'STOP_COMPLETE', stopId, completedAt: at.toISOString() }],
      },
    });
  const fail = (d: DeviceTokens, stopId: string) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      body: {
        ops: [
          {
            opId: randomUUID(),
            type: 'STOP_FAIL',
            stopId,
            completedAt: new Date(Date.now() - 30_000).toISOString(),
            outcomeCode: 'ABSENT',
          },
        ],
      },
    });
  const office = async (cookie: string, q = ''): Promise<Month & { status: number }> => {
    const r = await call(h, 'GET', `/api/v1/drivers/${driverId}/deliveries${q}`, { cookie });
    return { ...(r.json as unknown as Month), status: r.status };
  };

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
    // PICKUP, DELIVERY, DELIVERY, DELIVERY.
    stops = (await createTrip(h, disp, driverId, 4)).stopIds;
    for (const r of [await done(dev, stops[0]!), await done(dev, stops[1]!)]) {
      assert.equal(r.status, 200);
    }
    assert.equal((await fail(dev, stops[2]!)).status, 200);
    const t2 = await createTrip(h, disp, A.drivers[1]!.id, 2);
    assert.equal((await done(other, t2.stopIds[1]!)).status, 200);
  });
  after(async () => {
    await h?.close();
  });

  test('78: броят само свършените разтоварвания на шофьора; неуспешните — отделно', async () => {
    const r = await call(h, 'GET', '/api/driver/v1/deliveries', { bearer: dev.accessToken });
    assert.equal(r.status, 200);
    const m = r.json as unknown as Month;
    assert.equal(m.month, month);
    assert.equal(m.total, 1, 'товаренето и чуждите не влизат');
    assert.deepEqual(
      m.items.map((i) => i.stopId),
      [stops[1]],
    );
    assert.equal(m.items[0]!.name, 'Cliente 2');
    assert.equal(m.items[0]!.city, 'Bologna');
    assert.equal(m.failedCount, 1);
    assert.deepEqual(
      m.failed.map((i) => i.stopId),
      [stops[2]],
    );
    assert.equal(m.pending, 1);

    const mine = await call(h, 'GET', '/api/driver/v1/deliveries', { bearer: other.accessToken });
    assert.equal((mine.json as unknown as Month).total, 1);
    assert.notEqual((mine.json as unknown as Month).items[0]!.stopId, stops[1]);

    const anon = await fetch(`${h.base}/api/driver/v1/deliveries`);
    assert.equal(anon.status, 401);
  });

  test('78: офисът — MANAGER+ на същата фирма; другата фирма не го вижда', async () => {
    const m = await office(mgr);
    assert.equal(m.status, 200);
    assert.equal(m.total, 1);
    assert.equal(m.pending, 1);
    assert.equal((await office(disp)).status, 403);
    assert.equal((await office(mgrB)).status, 404);
    const bad = await call(h, 'GET', `/api/v1/drivers/${driverId}/deliveries?month=2026-13`, {
      cookie: mgr,
    });
    assert.equal(bad.status, 400);
    const before = await office(mgr, `?month=${shiftMonth(month, -1)}`);
    assert.equal(before.total, 0);
    assert.equal(before.pending, 1, 'непроверените са за всички месеци');
  });

  test('78: проверката нулира брояча, историята остава; променен брой → 409', async () => {
    const stale = await call(h, 'POST', `/api/v1/drivers/${driverId}/delivery-checks`, {
      cookie: mgr,
      body: { expected: 0 },
    });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.error, 'CHECK_CHANGED');
    assert.equal(await h.db.deliveryCheck.count(), 0, 'нищо не е записано');

    const no = await call(h, 'POST', `/api/v1/drivers/${driverId}/delivery-checks`, {
      cookie: disp,
      body: { expected: 1 },
    });
    assert.equal(no.status, 403);
    const foreign = await call(h, 'POST', `/api/v1/drivers/${driverId}/delivery-checks`, {
      cookie: mgrB,
      body: { expected: 1 },
    });
    assert.equal(foreign.status, 404);

    const ok = await call(h, 'POST', `/api/v1/drivers/${driverId}/delivery-checks`, {
      cookie: mgr,
      body: { expected: 1 },
    });
    assert.equal(ok.status, 201);
    assert.equal((ok.json.check as { deliveries: number }).deliveries, 1);

    const m = await office(mgr);
    assert.equal(m.pending, 0);
    assert.equal(m.total, 1, 'месецът не се трие');
    assert.equal(m.items[0]!.checked, true);
    assert.equal(m.checks.length, 1);
    assert.equal(m.checks[0]!.deliveries, 1);
    assert.equal(m.checks[0]!.by, 'manager');

    const phone = (await call(h, 'GET', '/api/driver/v1/deliveries', { bearer: dev.accessToken }))
      .json as unknown as Month;
    assert.equal(phone.pending, 0);
    assert.equal(phone.checks.length, 1);
    assert.equal(phone.checks[0]!.by, undefined, 'телефонът не вижда кой от офиса');

    const log = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'driver.deliveries.check' },
    });
    assert.equal(log.subjectDriverId, driverId);
    assert.deepEqual(log.meta, { deliveries: 1 });
    // Другият шофьор не е пипнат.
    const otherMonth = await call(h, 'GET', '/api/driver/v1/deliveries', {
      bearer: other.accessToken,
    });
    assert.equal((otherMonth.json as unknown as Month).pending, 1);
  });

  test('78: спирка от офлайн, свършена преди проверката, влиза в следващата', async () => {
    const r = await done(dev, stops[3]!, new Date(Date.now() - 2 * 3_600_000));
    assert.equal(r.status, 200);
    const m = await office(mgr);
    assert.equal(m.total, 2);
    assert.equal(m.pending, 1);
    assert.equal(m.items.find((i) => i.stopId === stops[3])?.checked, false);
    const ok = await call(h, 'POST', `/api/v1/drivers/${driverId}/delivery-checks`, {
      cookie: mgr,
      body: { expected: 1 },
    });
    assert.equal(ok.status, 201);
    assert.equal((await office(mgr)).pending, 0);
  });

  test('78: CSV за офиса', async () => {
    const r = await call(h, 'GET', `/api/v1/drivers/${driverId}/deliveries?format=csv`, {
      cookie: mgr,
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(r.headers.get('content-disposition') ?? '', /consegne-.+\.csv/);
    const text = r.body.toString('utf8');
    assert.match(text, /Cliente 2/);
    assert.match(text, /Cliente 4/);
    assert.doesNotMatch(text, /Cliente 1/, 'товаренето не е доставка');
  });

  test('78: проверките влизат в износа', async () => {
    const owner = await login(h, A.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    assert.equal(ex.status, 202);
    const exportId = String(ex.json.id);
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${exportId}`, { cookie: owner });
    const dl = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: owner,
      body: { token: String(st.json.downloadToken) },
    });
    assert.equal(dl.status, 200);
    const data = JSON.parse(
      readTarGz(dl.body)
        .find((f) => f.name === 'data.json')!
        .data.toString('utf8'),
    ) as { deliveryChecks: { driverId: string }[]; stops: { deliveryCheckId: string | null }[] };
    assert.equal(data.deliveryChecks.length, 2);
    assert.ok(data.stops.some((s) => s.deliveryCheckId));
  });
});
