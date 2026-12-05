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
import { fakeOsrm, general, type FakeOsrm, type Quote } from './tariff-fixture.js';

/** Тарифите и цената от тях (SPEC инв. 98): права, застъпване, сметка и одит. „Applica tariffa“ — в tariffs-apply. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('тарифи и цена от тях (М34)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let osrm: FakeOsrm | undefined;
  let disp = '';
  let mgr = '';
  let cA = '';
  let cB = '';
  let generalId = '';

  before(async () => {
    osrm = await fakeOsrm();
    h = await startHarness({ routing: { osrmUrl: osrm.url, geocoder: null } });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    disp = await login(h, A.users.DISPATCHER);
    mgr = await login(h, A.users.MANAGER);
    const customer = async (cookie: string, name: string) =>
      (
        (await call(h, 'POST', '/api/v1/customers', { cookie, body: { name, address: 'x' } })).json
          .customer as { id: string }
      ).id;
    cA = await customer(disp, 'Ceramiche');
    cB = await customer(await login(h, B.users.DISPATCHER), 'Altra');
  });
  after(async () => {
    await h?.close();
    await osrm?.close();
  });

  test('98: VIEWER reads nothing, DISPATCHER reads, only MANAGER+ writes; the audit has no sums', async () => {
    const viewer = await login(h, A.users.VIEWER);
    assert.equal((await call(h, 'GET', '/api/v1/tariffs', { cookie: viewer })).status, 403);
    assert.equal(
      (await call(h, 'POST', '/api/v1/tariffs', { cookie: disp, body: general() })).status,
      403,
    );
    const made = await call(h, 'POST', '/api/v1/tariffs', { cookie: mgr, body: general() });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    generalId = (made.json.tariff as { id: string }).id;
    const list = await call(h, 'GET', '/api/v1/tariffs', { cookie: disp });
    assert.equal(list.status, 200);
    const [t] = list.json.tariffs as {
      id: string;
      rules: { seq: number }[];
      surcharges: unknown[];
    }[];
    assert.equal(t!.id, generalId);
    assert.deepEqual(
      t!.rules.map((r) => r.seq),
      [1, 2],
    );
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'tariff.create', entityId: generalId },
    });
    assert.ok(log);
    assert.doesNotMatch(JSON.stringify(log.meta), /Cents|20000|30000/);
  });

  test('98: bad rules → 400; a foreign customer → 404', async () => {
    const bad = async (body: unknown, code: string) => {
      const r = await call(h, 'POST', '/api/v1/tariffs', { cookie: mgr, body });
      assert.equal(r.status, 400, JSON.stringify(r.json));
      assert.equal(r.json.error, code);
    };
    await bad(general({ validFrom: '2027-02-01', validTo: '2027-01-31' }), 'DATES');
    await bad(general({ rules: [] }), 'VALIDATION');
    await bad(
      general({ validFrom: '2028-01-01', validTo: null, rules: [{ seq: 1 }, { seq: 1 }] }),
      'DUPLICATE_SEQ',
    );
    await bad(
      general({
        validFrom: '2028-01-01',
        validTo: null,
        rules: [{ seq: 1, fromCountry: 'DE', fromProvince: 'MO' }],
      }),
      'PROVINCE_ITALY_ONLY',
    );
    await bad(
      general({
        validFrom: '2028-01-01',
        validTo: null,
        surcharges: [
          { need: 'CRANE', cents: 1 },
          { need: 'CRANE', cents: 2 },
        ],
      }),
      'DUPLICATE_NEED',
    );
    await bad(general({ rules: [{ seq: 1, fixedCents: -1 }] }), 'VALIDATION');
    const foreign = await call(h, 'POST', '/api/v1/tariffs', {
      cookie: mgr,
      body: general({ customerId: cB, validFrom: '2026-01-01' }),
    });
    assert.equal(foreign.status, 404);
  });

  test('98: two general listings, or two of one customer, never overlap; a customer listing over the general is fine', async () => {
    const again = await call(h, 'POST', '/api/v1/tariffs', {
      cookie: mgr,
      body: general({ validFrom: '2026-12-31', validTo: null }),
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'TARIFF_OVERLAP');
    const own = await call(h, 'POST', '/api/v1/tariffs', {
      cookie: mgr,
      body: general({
        customerId: cA,
        name: 'Ceramiche 2026',
        minCents: null,
        rules: [{ seq: 1, fixedCents: 50_000 }],
        surcharges: [],
      }),
    });
    assert.equal(own.status, 201, JSON.stringify(own.json));
    const next = await call(h, 'POST', '/api/v1/tariffs', {
      cookie: mgr,
      body: general({ validFrom: '2027-01-01', validTo: null }),
    });
    assert.equal(next.status, 201);
    const stretch = await call(h, 'PATCH', `/api/v1/tariffs/${generalId}`, {
      cookie: mgr,
      body: general({ validTo: '2027-01-15' }),
    });
    assert.equal(stretch.status, 409);
    assert.equal(stretch.json.error, 'TARIFF_OVERLAP');
    const otherCompany = await call(h, 'PATCH', `/api/v1/tariffs/${generalId}`, {
      cookie: await login(h, B.users.MANAGER),
      body: general(),
    });
    assert.equal(otherCompany.status, 404);
  });

  test('98: the quote — customer listing first, the general for the others; km by hand or from OSRM', async () => {
    const stops = [
      { kind: 'PICKUP', country: 'IT', province: 'MO', grossWeightGrams: 800_000 },
      { kind: 'DELIVERY', country: 'IT', province: 'mi', needs: ['TAIL_LIFT'] },
      { kind: 'DELIVERY', country: 'IT', province: 'VR' },
    ];
    const quote = async (body: Record<string, unknown>) => {
      const r = await call(h, 'POST', '/api/v1/tariffs/quote', { cookie: disp, body });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return r.json.quote as Quote;
    };
    const own = await quote({ customerId: cA, date: '2026-12-04', stops });
    assert.equal(own.ok, true);
    assert.equal(own.tariff!.name, 'Ceramiche 2026');
    assert.equal(own.totalCents, 50_000);

    assert.deepEqual(await quote({ customerId: null, date: '2026-12-04', stops }), {
      ok: false,
      error: 'KM_UNKNOWN',
    });
    const byHand = await quote({ customerId: null, date: '2026-12-04', stops, km: 212.4 });
    assert.equal(byHand.ok, true);
    assert.equal(byHand.ruleSeq, 2);
    assert.equal(byHand.distanceM, 212_400);
    // 30 000 + 150 × 212,4 = 31 860 + 2 500 (1 extra stop) + 3 000 (tail lift)
    assert.deepEqual(
      byHand.lines!.map((l) => [l.kind, l.cents]),
      [
        ['FIXED', 30_000],
        ['KM', 31_860],
        ['STOPS', 2_500],
        ['SURCHARGE', 3_000],
      ],
    );
    assert.equal(byHand.totalCents, 67_360);

    const placed = stops.map((s, i) => ({ ...s, lat: 44.5 + i / 10, lng: 10.9 + i / 10 }));
    const routed = await quote({ customerId: null, date: '2026-12-04', stops: placed });
    assert.equal(routed.ok, true);
    assert.equal(routed.distanceM, 82_000, 'two OSRM legs of 41 km');
    const hits = osrm!.hits();
    const fixedOnly = await quote({ customerId: cA, date: '2026-12-04', stops: placed });
    assert.equal(fixedOnly.totalCents, 50_000);
    assert.equal(osrm!.hits(), hits, 'a rule without km never asks OSRM');

    assert.deepEqual(await quote({ customerId: cA, date: '2025-06-01', stops }), {
      ok: false,
      error: 'NO_TARIFF',
    });
    const foreign = await call(h, 'POST', '/api/v1/tariffs/quote', {
      cookie: disp,
      body: { customerId: cB, date: '2026-12-04', stops },
    });
    assert.equal(foreign.status, 404);
  });
});
