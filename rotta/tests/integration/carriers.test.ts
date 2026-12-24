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
import { addMonths } from '../../src/domain/payments.js';
import { exportData } from './export-fixture.js';

/** Подизпълнителите, разходът SUBCONTRACT и фактурите им (SPEC инв. 95). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;
const today = romeDate(new Date());
const daysAgo = (n: number) => romeDate(new Date(Date.now() - n * DAY));
const tomorrow = romeDate(new Date(Date.now() + DAY));

describe('подизпълнители (М32)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  let customerId = '';
  let tripId = '';
  let carrierId = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    const disp = await login(h, A.users.DISPATCHER);
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: disp,
      body: { name: 'Cliente', address: 'Via C 3' },
    });
    customerId = (c.json.customer as { id: string }).id;
    const t = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      body: {
        date: today,
        customerId,
        stops: [
          { kind: 'PICKUP', name: 'Carico', address: 'Via A 1', city: 'Sassuolo' },
          { kind: 'DELIVERY', name: 'Scarico', address: 'Via B 2', city: 'Modena' },
        ],
      },
    });
    tripId = (t.json.trip as { id: string }).id;
  });
  after(async () => {
    await h?.close();
  });

  test('95: подизпълнител — MANAGER+, проверката не е в бъдещето, чужд → 404, триене само без връзки', async () => {
    const create = (body: object, cookie = mgr) =>
      call(h, 'POST', '/api/v1/carriers', { cookie, body });
    assert.equal(
      (await create({ name: 'Rossi Trasporti' }, await login(h, A.users.DISPATCHER))).status,
      403,
    );
    assert.equal((await create({ name: '' })).status, 400);
    assert.equal(
      (await create({ name: 'X', regularityCheckedOn: tomorrow })).json.error,
      'FUTURE_DATE',
    );
    const r = await create({ name: 'Rossi Trasporti', vatNumber: 'IT01234567890' });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    carrierId = (r.json.carrier as { id: string }).id;

    const foreign = await call(h, 'PATCH', `/api/v1/carriers/${carrierId}`, {
      cookie: await login(h, B.users.MANAGER),
      body: { alboNumber: 'MO1234567A' },
    });
    assert.equal(foreign.status, 404);
    const list = await call(h, 'GET', '/api/v1/carriers', { cookie: mgr });
    assert.deepEqual(
      (list.json.carriers as { name: string; active: boolean }[]).map((c) => [c.name, c.active]),
      [['Rossi Trasporti', true]],
    );
    // Без разходи и фактури подизпълнителят се трие (чл. 17 GDPR; ревюто на М32); чужд → 404.
    const spare = await create({ name: 'Da cancellare' });
    const spareId = (spare.json.carrier as { id: string }).id;
    const del = (id: string, cookie = mgr) =>
      call(h, 'DELETE', `/api/v1/carriers/${id}`, { cookie });
    assert.equal((await del(spareId, await login(h, B.users.MANAGER))).status, 404);
    assert.equal((await del(spareId, await login(h, A.users.DISPATCHER))).status, 403);
    assert.equal((await del(spareId)).status, 200);
    assert.equal(await h.db.carrier.count({ where: { id: spareId } }), 0);
    assert.equal(
      await h.db.auditLog.count({ where: { action: 'carrier.delete', entityId: spareId } }),
      1,
    );
  });

  test('95: разходът SUBCONTRACT — подизпълнителят и предупрежденията (Albo, редовност, съгласие)', async () => {
    const add = (body: object) =>
      call(h, 'POST', `/api/v1/trips/${tripId}/costs`, { cookie: mgr, body });
    assert.equal(
      (await add({ kind: 'FUEL', amountCents: 100, carrierId })).json.error,
      'CARRIER_SUBCONTRACT_ONLY',
    );
    const otherCarrier = await call(h, 'POST', '/api/v1/carriers', {
      cookie: await login(h, B.users.MANAGER),
      body: { name: 'Altrui' },
    });
    const foreignId = (otherCarrier.json.carrier as { id: string }).id;
    assert.equal(
      (await add({ kind: 'SUBCONTRACT', amountCents: 100, carrierId: foreignId })).status,
      404,
    );
    // Спрян подизпълнител не се взима за нов разход (ревюто на М32).
    const stopped = await call(h, 'POST', '/api/v1/carriers', {
      cookie: mgr,
      body: { name: 'Fermo', active: false },
    });
    const stoppedId = (stopped.json.carrier as { id: string }).id;
    const inactive = await add({ kind: 'SUBCONTRACT', amountCents: 100, carrierId: stoppedId });
    assert.equal(inactive.status, 409);
    assert.equal(inactive.json.error, 'CARRIER_INACTIVE');
    await call(h, 'DELETE', `/api/v1/carriers/${stoppedId}`, { cookie: mgr });
    assert.equal((await add({ kind: 'SUBCONTRACT', amountCents: 50_000, carrierId })).status, 201);
    assert.equal((await add({ kind: 'SUBCONTRACT', amountCents: 1_000 })).status, 201);

    const warningsOf = async () => {
      const r = await call(h, 'GET', `/api/v1/trips/${tripId}/costs`, { cookie: mgr });
      return (r.json.costs as { carrier: { name: string } | null; warnings: string[] }[]).map(
        (c) => [c.carrier?.name ?? null, c.warnings],
      );
    };
    assert.deepEqual(await warningsOf(), [
      ['Rossi Trasporti', ['NO_ALBO', 'REGULARITY_MISSING', 'NO_CONSENT']],
      [null, ['NO_CARRIER']],
    ]);

    await call(h, 'PATCH', `/api/v1/carriers/${carrierId}`, {
      cookie: mgr,
      body: { alboNumber: 'MO1234567A', regularityCheckedOn: daysAgo(100) },
    });
    const contract = await call(h, 'POST', `/api/v1/customers/${customerId}/contracts`, {
      cookie: mgr,
      body: { validFrom: daysAgo(30), written: true, elements: [], subcontractConsent: true },
    });
    assert.equal(contract.status, 201, JSON.stringify(contract.json));
    assert.deepEqual((await warningsOf())[0], ['Rossi Trasporti', ['REGULARITY_STALE']]);

    await call(h, 'PATCH', `/api/v1/carriers/${carrierId}`, {
      cookie: mgr,
      body: { regularityCheckedOn: daysAgo(10) },
    });
    assert.deepEqual((await warningsOf())[0], ['Rossi Trasporti', []]);
    const one = await call(h, 'GET', '/api/v1/carriers', { cookie: mgr });
    const view = (one.json.carriers as { regularityValidUntil: string | null }[])[0];
    assert.equal(view?.regularityValidUntil, addMonths(daysAgo(10), 3));
  });

  test('95: фактурите на подизпълнителя — падеж по подразбиране, дубликат, плащане, задължения', async () => {
    const add = (body: object) =>
      call(h, 'POST', `/api/v1/carriers/${carrierId}/invoices`, { cookie: mgr, body });
    const long = await add({
      number: '12/A',
      issueDate: daysAgo(95),
      amountCents: 61_000,
      dueDate: romeDate(new Date(Date.now() + 30 * DAY)),
    });
    assert.equal(long.status, 201, JSON.stringify(long.json));
    assert.deepEqual((long.json.invoice as { warnings: string[] }).warnings, ['DUE_OVER_60']);
    assert.equal(
      (await add({ number: '12/A', issueDate: daysAgo(90), amountCents: 1 })).json.error,
      'DUPLICATE',
    );
    assert.equal(
      (await add({ number: '13/A', issueDate: tomorrow, amountCents: 1 })).json.error,
      'FUTURE_DATE',
    );
    // Падежът не е преди датата на фактурата (ревюто на М32).
    assert.equal(
      (await add({ number: '13/B', issueDate: daysAgo(10), amountCents: 1, dueDate: daysAgo(11) }))
        .json.error,
      'DUE_BEFORE_ISSUE',
    );
    const plain = await add({ number: '14/A', issueDate: daysAgo(10), amountCents: 2_440 });
    const plainInv = plain.json.invoice as { id: string; dueDate: string };
    assert.equal(
      plainInv.dueDate,
      romeDate(new Date(Date.parse(`${daysAgo(10)}T12:00:00Z`) + 60 * DAY)),
    );

    const payables = await call(h, 'GET', '/api/v1/payables', { cookie: mgr });
    assert.equal(payables.json.truncated, false);
    assert.deepEqual(
      (payables.json.items as { stage: string; party: string; outstandingCents: number }[]).map(
        (i) => [i.stage, i.party, i.outstandingCents],
      ),
      [
        ['SANCTION', 'Rossi Trasporti', 61_000],
        ['OPEN', 'Rossi Trasporti', 2_440],
      ],
    );

    const patch = (body: object) =>
      call(h, 'PATCH', `/api/v1/carrier-invoices/${plainInv.id}`, { cookie: mgr, body });
    assert.equal((await patch({ paidOn: daysAgo(11) })).json.error, 'BEFORE_ISSUE');
    assert.equal((await patch({ dueDate: daysAgo(11) })).json.error, 'DUE_BEFORE_ISSUE');
    assert.equal((await patch({ issueDate: daysAgo(1), dueDate: daysAgo(2) })).status, 400);
    assert.equal((await patch({ paidOn: tomorrow })).json.error, 'FUTURE_DATE');
    assert.equal((await patch({ paidOn: today })).status, 200);
    const after = await call(h, 'GET', '/api/v1/payables', { cookie: mgr });
    assert.equal((after.json.items as unknown[]).length, 1);

    const foreign = await call(h, 'DELETE', `/api/v1/carrier-invoices/${plainInv.id}`, {
      cookie: await login(h, B.users.MANAGER),
    });
    assert.equal(foreign.status, 404);
    assert.equal(
      (await call(h, 'DELETE', `/api/v1/carrier-invoices/${plainInv.id}`, { cookie: mgr })).status,
      200,
    );
    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { startsWith: 'carrier.' } },
    });
    assert.ok(audits.length >= 6);
    for (const a of audits) assert.ok(!JSON.stringify(a.meta).includes('61000'), 'без суми');
    // С разходи и фактури подизпълнителят остава — само се спира.
    const inUse = await call(h, 'DELETE', `/api/v1/carriers/${carrierId}`, { cookie: mgr });
    assert.equal(inUse.status, 409);
    assert.equal(inUse.json.error, 'CARRIER_IN_USE');
  });

  test('95: износът по Data Act носи подизпълнителите, фактурите им и плащанията', async () => {
    const data = await exportData(h, await login(h, A.users.OWNER));
    assert.equal(data.carriers?.length, 1);
    assert.equal(data.carrierInvoices?.length, 1);
    assert.ok(Array.isArray(data.invoicePayments));
  });
});
