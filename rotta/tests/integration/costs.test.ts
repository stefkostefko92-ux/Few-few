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

/** Разходите по курс и маржът (SPEC инв. 72). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('марж (М13)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let tripId = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    const disp = await login(h, A.users.DISPATCHER);
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: { name: '=Cliente; "uno"', address: 'Via A 1' },
    });
    const customerId = (c.json.customer as { id: string }).id;
    const t = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: '2026-12-01',
        reference: 'BO-1',
        customerId,
        priceCents: 45_000,
        stops: [
          { kind: 'PICKUP', name: 'A', address: 'Via A 1' },
          { kind: 'DELIVERY', name: 'B', address: 'Via B 2' },
        ],
      },
    });
    tripId = (t.json.trip as { id: string }).id;
    await h.db.trip.update({
      where: { id: tripId },
      data: { odometerStartKm: 1000, odometerEndKm: 1120 },
    });
  });
  after(async () => {
    await h?.close();
  });

  test('72: разходите пише и чете само MANAGER+; чужд курс → 404; таван на сумата', async () => {
    const mgr = await login(h, A.users.MANAGER);
    const add = (body: object, cookie = mgr, id = tripId) =>
      call(h, 'POST', `/api/v1/trips/${id}/costs`, { cookie, body });
    assert.equal(
      (await add({ kind: 'FUEL', amountCents: 100 }, await login(h, A.users.DISPATCHER))).status,
      403,
    );
    assert.equal((await add({ kind: 'FUEL', amountCents: 5_000_001 })).status, 400);
    assert.equal(
      (await add({ kind: 'FUEL', amountCents: 9_000 }, await login(h, B.users.OWNER))).status,
      404,
    );
    assert.equal((await add({ kind: 'FUEL', amountCents: 9_000, note: 'Pieno' })).status, 201);
    assert.equal((await add({ kind: 'TOLL', amountCents: 2_350 })).status, 201);
    const wrong = await add({ kind: 'OTHER', amountCents: 777 });
    const got = await call(h, 'GET', `/api/v1/trips/${tripId}/costs`, { cookie: mgr });
    assert.equal(got.json.totalCostCents, 12_127);
    assert.equal(got.json.marginCents, 32_873);
    const wrongId = (wrong.json.cost as { id: string }).id;
    assert.equal(
      (
        await call(h, 'DELETE', `/api/v1/trip-costs/${wrongId}`, {
          cookie: await login(h, B.users.OWNER),
        })
      ).status,
      404,
    );
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/trip-costs/${wrongId}`, { cookie: mgr })).status,
      200,
    );
    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: A.id, action: { startsWith: 'trip.cost.' } },
      }),
      4,
    );
  });

  test('72: справка за периода — по курс и по клиент; CSV без формули; таван 366 дни', async () => {
    const mgr = await login(h, A.users.MANAGER);
    const r = await call(h, 'GET', '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31', {
      cookie: mgr,
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const totals = r.json.totals as Record<string, number>;
    assert.deepEqual(totals, {
      trips: 1,
      unpriced: 0,
      revenueCents: 45_000,
      costCents: 11_350,
      marginCents: 33_650,
    });
    const row = (
      r.json.rows as { km: number; marginPermille: number; costPerKmCents: number }[]
    )[0]!;
    assert.equal(row.km, 120, 'км по таблото');
    assert.equal(row.marginPermille, 748);
    const csv = await call(
      h,
      'GET',
      '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31&format=csv',
      {
        cookie: mgr,
      },
    );
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    const text = csv.body.toString('utf8');
    assert.equal(text.charCodeAt(0), 0xfeff);
    assert.match(text, /"'=Cliente; ""uno"""/);
    assert.equal(
      (
        await call(h, 'GET', '/api/v1/reports/margin?from=2025-01-01&to=2026-12-31', {
          cookie: mgr,
        })
      ).status,
      400,
    );
    assert.equal(
      (
        await call(h, 'GET', '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31', {
          cookie: await login(h, A.users.DISPATCHER),
        })
      ).status,
      403,
    );
    const other = await call(h, 'GET', '/api/v1/reports/margin?from=2026-12-01&to=2026-12-31', {
      cookie: await login(h, B.users.OWNER),
    });
    assert.equal((other.json.rows as unknown[]).length, 0);
  });
});
