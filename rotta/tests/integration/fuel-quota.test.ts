import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  currentTotp,
  login,
  call,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { skip, startFuelWorld, fuelHelpers, type FuelWorld } from './fuel-quota-fixture.js';

/**
 * Делът на горивото във фактурата (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008): масата на камиона, договорът
 * с клиента и стойностите на MIT. Потокът — черновата, издаването, XML, едновременният запис и износът — е в
 * `fuel-quota-flow.test.ts`.
 */

describe('горивото във фактурата (М30): масата, договорите и стойностите на MIT', { skip }, () => {
  let w: FuelWorld;
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  let disp = '';
  let masterCookie = '';
  let master: SeedUser;
  let customerId = '';
  let trailerId = '';
  const { reauth, contract } = fuelHelpers(() => ({ h, A, mgr, disp, master }));

  before(async () => {
    w = await startFuelWorld();
    ({ h, A, B, mgr, disp, masterCookie, master, customerId, trailerId } = w);
  });
  after(async () => {
    await h?.close();
  });

  test('90: масата на камиона — цяло число 500–60 000 kg; ремаркето не я приема', async () => {
    const patch = (body: object) =>
      call(h, 'PATCH', `/api/v1/vehicles/${A.vehicleId}`, { cookie: disp, body });
    for (const massKg of [499, 60_001, 1.5, '40000']) {
      assert.equal((await patch({ massKg })).status, 400, `massKg ${String(massKg)}`);
    }
    const ok = await patch({ massKg: 40_000 });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.item as { massKg: number }).massKg, 40_000);
    const tr = await call(h, 'PATCH', `/api/v1/trailers/${trailerId}`, {
      cookie: disp,
      body: { massKg: 30_000 },
    });
    assert.equal(tr.status, 400);
  });

  test('90: договорът с клиента — MANAGER+, чужд клиент 404, същата дата 409, триене', async () => {
    const body = { validFrom: '2026-01-01', written: false, elements: ['a', 'b', 'c'] };
    assert.equal((await contract(customerId, body, disp)).status, 403);
    for (const bad of [
      { ...body, elements: ['z'] },
      { ...body, elements: ['a', 'a'] },
      { ...body, validFrom: '2026-13-01' },
      { ...body, note: 'x'.repeat(501) },
      { ...body, extra: true },
    ]) {
      assert.equal((await contract(customerId, bad)).status, 400, JSON.stringify(bad));
    }
    const ok = await contract(customerId, body);
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const again = await contract(customerId, { ...body, written: true });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'CONTRACT_EXISTS');

    const otherMgr = await login(h, B.users.MANAGER);
    assert.equal((await contract(customerId, body, otherMgr)).status, 404);
    assert.equal(
      (await call(h, 'GET', `/api/v1/customers/${customerId}/contracts`, { cookie: otherMgr }))
        .status,
      404,
    );

    const tmp = await contract(customerId, {
      validFrom: '2025-06-01',
      written: true,
      elements: [],
    });
    assert.equal(tmp.status, 201);
    const tmpId = (tmp.json.contract as { id: string }).id;
    assert.equal(
      (
        await call(h, 'DELETE', `/api/v1/customers/${customerId}/contracts/${tmpId}`, {
          cookie: otherMgr,
        })
      ).status,
      404,
    );
    const del = await call(h, 'DELETE', `/api/v1/customers/${customerId}/contracts/${tmpId}`, {
      cookie: mgr,
    });
    assert.equal(del.status, 200);

    const list = await call(h, 'GET', `/api/v1/customers/${customerId}/contracts`, { cookie: mgr });
    assert.equal(list.status, 200);
    assert.deepEqual(
      (list.json.contracts as { validFrom: string; written: boolean; elements: string[] }[]).map(
        (c) => [c.validFrom, c.written, c.elements],
      ),
      [['2026-01-01', false, ['a', 'b', 'c']]],
    );
    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { in: ['contract.create', 'contract.delete'] } },
    });
    assert.equal(audits.length, 3);
  });

  test('90: стойностите на MIT — само платформеният админ; замяна по тримесечие и клас', async () => {
    const value = {
      year: 2026,
      quarter: 4,
      fuelClass: 'D',
      minBp: 2_100,
      maxBp: 2_600,
      sourceUrl: 'https://www.mit.gov.it/documentazione/esempio',
      publishedOn: '2026-12-01',
    };
    const put = async (body: object, cookie = masterCookie) =>
      call(h, 'PUT', '/api/v1/master/fuel-incidence', {
        cookie,
        body: { ...body, ...(await reauth()) },
      });
    assert.equal((await put(value, await login(h, A.users.OWNER))).status, 403);
    // Без повторен вход — 401, като всеки запис в мастър панела.
    const bare = await call(h, 'PUT', '/api/v1/master/fuel-incidence', {
      cookie: masterCookie,
      body: value,
    });
    assert.equal(bare.status, 401);
    assert.equal(bare.json.error, 'REAUTH_FAILED');
    const wrong = await call(h, 'PUT', '/api/v1/master/fuel-incidence', {
      cookie: masterCookie,
      body: { ...value, password: 'sbagliata', totpCode: currentTotp(master) },
    });
    assert.equal(wrong.status, 401);
    for (const bad of [
      { ...value, minBp: 3_000 },
      { ...value, maxBp: 10_001 },
      { ...value, quarter: 5 },
      { ...value, fuelClass: 'E' },
      { ...value, sourceUrl: 'http://www.mit.gov.it/x' },
      // zod приема схемата без значение на регистъра и без „//“; CHECK-ът в базата — не (беше 500).
      { ...value, sourceUrl: 'HTTPS://www.mit.gov.it/x' },
      { ...value, sourceUrl: 'https:www.mit.gov.it/x' },
    ]) {
      assert.equal((await put(bad)).status, 400, JSON.stringify(bad));
    }
    assert.equal((await put(value)).status, 200);
    assert.equal((await put({ ...value, minBp: 2_050 })).status, 200);
    const list = await call(h, 'GET', '/api/v1/master/fuel-incidence', { cookie: masterCookie });
    const items = list.json.items as { id: string; fuelClass: string; minBp: number }[];
    assert.equal(items.length, 1);
    assert.equal(items[0]?.minBp, 2_050);

    const extra = await put({ ...value, fuelClass: 'A', minBp: 700, maxBp: 900 });
    const extraId = (extra.json.item as { id: string }).id;
    const delBare = await call(h, 'DELETE', `/api/v1/master/fuel-incidence/${extraId}`, {
      cookie: masterCookie,
    });
    assert.equal(delBare.status, 401);
    const del = await call(h, 'DELETE', `/api/v1/master/fuel-incidence/${extraId}`, {
      cookie: masterCookie,
      body: await reauth(),
    });
    assert.equal(del.status, 200);
    const sets = await h.db.auditLog.findMany({
      where: { action: { in: ['fuel_incidence.set', 'fuel_incidence.delete'] } },
    });
    assert.equal(sets.length, 4);
    // Паролата и кодът от повторния вход не влизат в одита.
    for (const a of sets) assert.doesNotMatch(JSON.stringify(a.meta), /password|totpCode/);
  });
});
