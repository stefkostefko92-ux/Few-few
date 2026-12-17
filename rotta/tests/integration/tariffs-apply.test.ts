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
import { commessaBody, type CommessaJson } from './commesse-fixtures.js';
import { fakeOsrm, general, type FakeOsrm } from './tariff-fixture.js';

/** „Applica tariffa“ и триенето на листинг (SPEC инв. 98): условен запис, OSRM само при нужда, одит без суми. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('тарифи: „Applica tariffa“ и триене (М34)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let osrm: FakeOsrm | undefined;
  let disp = '';
  let mgr = '';
  let cA = '';
  let cOther = '';

  const make = async (customerId: string, over: Record<string, unknown>) => {
    const r = await call(h, 'POST', '/api/v1/commesse', {
      cookie: disp,
      body: commessaBody(customerId, {
        ...over,
        stops: [
          {
            kind: 'PICKUP',
            name: 'Ceramiche',
            address: 'Via Radici 5',
            city: 'Sassuolo',
            province: 'MO',
          },
          {
            kind: 'DELIVERY',
            name: 'Rossi',
            address: 'Via Roma 1',
            city: 'Milano',
            province: 'MI',
          },
        ],
      }),
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return (r.json.commessa as CommessaJson).id;
  };
  const apply = async (ids: string[], cookie = disp) => {
    const r = await call(h, 'POST', '/api/v1/commesse/price', { cookie, body: { ids } });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return new Map(
      (r.json.results as { id: string; priceCents?: number; error?: string }[]).map((x) => [
        x.id,
        x,
      ]),
    );
  };

  before(async () => {
    osrm = await fakeOsrm();
    h = await startHarness({ routing: { osrmUrl: osrm.url, geocoder: null } });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    mgr = await login(h, A.users.MANAGER);
    const customer = async (name: string) =>
      (
        (await call(h, 'POST', '/api/v1/customers', { cookie: disp, body: { name, address: 'x' } }))
          .json.customer as { id: string }
      ).id;
    cA = await customer('Ceramiche');
    cOther = await customer('Altro');
    for (const body of [
      general(),
      general({
        customerId: cA,
        name: 'Ceramiche 2026',
        minCents: null,
        rules: [{ seq: 1, fixedCents: 50_000 }],
        surcharges: [],
      }),
    ]) {
      const r = await call(h, 'POST', '/api/v1/tariffs', { cookie: mgr, body });
      assert.equal(r.status, 201, JSON.stringify(r.json));
    }
  });
  after(async () => {
    await h?.close();
    await osrm?.close();
  });

  test('98: “Applica tariffa” prices only open commesse without a price and outside a trip', async () => {
    const free = await make(cA, { priceCents: null });
    const priced = await make(cA, { priceCents: 12_345 });
    const inTrip = await make(cA, { priceCents: null });
    const cancelled = await make(cA, { priceCents: null });
    const trip = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: { date: '2026-12-04', driverId: A.drivers[0]!.id },
    });
    const tripId = (trip.json.trip as { id: string }).id;
    assert.equal(
      (
        await call(h, 'POST', `/api/v1/trips/${tripId}/commesse`, {
          cookie: disp,
          body: { commessaIds: [inTrip] },
        })
      ).status,
      200,
    );
    assert.equal(
      (await call(h, 'POST', `/api/v1/commesse/${cancelled}/cancel`, { cookie: disp, body: {} }))
        .status,
      200,
    );
    const missing = '00000000-0000-4000-8000-000000000098';
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'POST', '/api/v1/commesse/price', { cookie: viewer, body: { ids: [free] } }))
        .status,
      403,
    );
    const by = await apply([free, priced, inTrip, cancelled, missing]);
    assert.equal(by.get(free)!.priceCents, 50_000, 'the customer listing');
    assert.equal(by.get(priced)!.error, 'HAS_PRICE');
    assert.equal(by.get(inTrip)!.error, 'IN_TRIP');
    assert.equal(by.get(cancelled)!.error, 'CANCELLED');
    assert.equal(by.get(missing)!.error, 'NOT_FOUND');
    const rows = await h.db.commessa.findMany({
      where: { id: { in: [free, priced, inTrip, cancelled] } },
      select: { id: true, priceCents: true },
    });
    const price = new Map(rows.map((x) => [x.id, x.priceCents]));
    assert.equal(price.get(free), 50_000);
    assert.equal(price.get(priced), 12_345, 'a set price is never touched');
    assert.equal(price.get(inTrip), null);
    assert.equal(price.get(cancelled), null);
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'commessa.price.tariff', entityId: free },
    });
    assert.ok(log);
    assert.doesNotMatch(JSON.stringify(log.meta), /50000/);

    const foreign = await apply([free], await login(h, B.users.DISPATCHER));
    assert.equal(foreign.get(free)!.error, 'NOT_FOUND', 'another company sees only “not found”');
  });

  test('98: OSRM is asked only for a rule that needs km, and only with every coordinate', async () => {
    const fixedRule = await make(cA, { priceCents: null });
    const perKm = await make(cOther, { priceCents: null });
    const noCoords = await make(cOther, { priceCents: null });
    await h.db.commessaStop.updateMany({
      where: { commessaId: { in: [fixedRule, perKm] } },
      data: { lat: 44.53, lng: 10.78 },
    });
    const hits = osrm!.hits();
    const by = await apply([fixedRule, perKm, noCoords]);
    assert.equal(by.get(fixedRule)!.priceCents, 50_000);
    // Правило 2 на общия листинг: 30 000 + 150 × 41 km = 36 150.
    assert.equal(by.get(perKm)!.priceCents, 36_150);
    assert.equal(by.get(noCoords)!.error, 'KM_UNKNOWN');
    assert.equal(osrm!.hits() - hits, 1, 'one OSRM request — only the commessa that needs km');
  });

  test('98: deleting a listing leaves the prices already set; the audit names it without sums', async () => {
    const before = await h.db.commessa.count({ where: { companyId: A.id, priceCents: 50_000 } });
    const own = await h.db.tariff.findFirstOrThrow({ where: { companyId: A.id, customerId: cA } });
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/tariffs/${own.id}`, { cookie: disp })).status,
      403,
    );
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/tariffs/${own.id}`, { cookie: mgr })).status,
      204,
    );
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/tariffs/${own.id}`, { cookie: mgr })).status,
      404,
      'deleted twice → 404',
    );
    assert.equal(await h.db.tariffRule.count({ where: { tariffId: own.id } }), 0);
    assert.equal(
      await h.db.commessa.count({ where: { companyId: A.id, priceCents: 50_000 } }),
      before,
    );
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'tariff.delete', entityId: own.id },
    });
    assert.deepEqual(log.meta, {
      name: 'Ceramiche 2026',
      customerId: cA,
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      rules: 1,
      surcharges: 0,
    });
  });
});
