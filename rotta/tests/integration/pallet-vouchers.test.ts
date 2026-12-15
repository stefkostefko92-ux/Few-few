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
import { enablePallets, fillProfile, issued, postVoucher, type Voucher } from './pallet-fixture.js';

/** Ваучерите за палети (SPEC инв. 100, чл. 17-ter DL 21/2022): издаване, получени, връщане, плащане, стойности. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('ваучерите за палети (М36)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';
  let manager = '';

  before(async () => {
    h = await startHarness({}, { now: () => new Date('2026-12-05T10:00:00Z') });
    A = await seedCompany(h, 'alfa');
    await enablePallets(h, A.id);
    disp = await login(h, A.users.DISPATCHER);
    manager = await login(h, A.users.MANAGER);
  });
  after(async () => {
    await h?.close();
  });

  const voucher = (body: Record<string, unknown>, cookie = disp) => postVoucher(h, cookie, body);
  const profile = () => fillProfile(h, A);

  test('100: issuing needs the carrier’s name, tax id and PEC or e-mail; then N/YYYY without gaps, under a lock', async () => {
    const r = await voucher(issued());
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'PROFILE_INCOMPLETE');
    assert.deepEqual(r.json.fields, ['taxId', 'email']);
    await profile();
    assert.equal((await voucher(issued({ beneficiaryTaxId: '' }))).status, 400);
    assert.equal(
      (await voucher(issued({ issuedOn: '2026-12-06' }))).status,
      400,
      'not in the future',
    );
    const many = await Promise.all(Array.from({ length: 5 }, () => voucher(issued())));
    for (const m of many) assert.equal(m.status, 201, JSON.stringify(m.json));
    const numbers = many.map((m) => (m.json.voucher as Voucher).number).sort();
    assert.deepEqual(numbers, ['1/2026', '2/2026', '3/2026', '4/2026', '5/2026']);
    const v = many[0]!.json.voucher as Voucher;
    assert.equal(v.obligorName, 'Trasporti Alfa S.r.l.');
    assert.equal(v.obligorTaxId, 'IT01234567890');
    assert.equal(v.obligorEmail, 'alfa@pec.it');
    assert.equal(v.dueOn, '2027-06-05');
    assert.deepEqual(v.missing, []);
    assert.deepEqual(v.stage, { stage: 'RETURN', daysLeft: 182 });
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'pallet.voucher.issue' },
    });
    assert.ok(log, 'audited');
    const text = JSON.stringify(log.meta);
    assert.ok(!/pec\.it|IT0123|0987654/.test(text), 'no e-mail or tax id in the audit');
  });

  test('100: a received voucher keeps what is written and names the missing mandatory data', async () => {
    const r = await voucher({
      direction: 'RECEIVED',
      number: 'B-778',
      issuedOn: '2026-06-01',
      obligorName: 'Logistica Bianchi Spa',
      obligorTaxId: '',
      palletType: 'EUR_UIC',
      quantity: 8,
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const v = r.json.voucher as Voucher;
    assert.deepEqual(v.missing, [
      'obligorTaxId',
      'obligorEmail',
      'beneficiaryName',
      'beneficiaryTaxId',
    ]);
    assert.equal(v.dueOn, '2026-12-01');
    assert.deepEqual(
      v.stage,
      { stage: 'REQUEST_LATE', daysLeft: -4 },
      'six months passed, no request',
    );
    const req = (id: string, body: unknown) =>
      call(h, 'POST', `/api/v1/pallets/vouchers/${id}/request`, { cookie: disp, body });
    assert.equal((await req(v.id, { requestedOn: '2026-12-09' })).status, 400, 'not in the future');
    const ok = await req(v.id, { requestedOn: '2026-11-20' });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.voucher as Voucher).stage?.stage, 'PAYMENT_DUE');
    // Късно искане: задълженият има още 30 дни (ал. 5, ревюто от 06.12.2026).
    const late = (
      await voucher({
        direction: 'RECEIVED',
        number: '9/B',
        issuedOn: '2026-05-01',
        palletType: 'EPAL',
        quantity: 4,
      })
    ).json.voucher as Voucher;
    const lateOk = await req(late.id, { requestedOn: '2026-12-03' });
    assert.deepEqual((lateOk.json.voucher as Voucher).stage, {
      stage: 'AWAIT_RETURN',
      daysLeft: 28,
    });
    // При издадения се записва полученото искане: връщаме до срока.
    await profile();
    const mine = (await voucher(issued())).json.voucher as Voucher;
    const got = await req(mine.id, { requestedOn: '2026-12-05' });
    assert.equal(got.status, 200, JSON.stringify(got.json));
    assert.equal((got.json.voucher as Voucher).stage?.stage, 'RETURN');
  });

  test('100: returns add up; over the count → TOO_MANY; the full count closes it; closed is closed', async () => {
    await profile();
    const v = (await voucher(issued({ quantity: 10 }))).json.voucher as Voucher;
    const ret = (q: number) =>
      call(h, 'POST', `/api/v1/pallets/vouchers/${v.id}/return`, {
        cookie: disp,
        body: { quantity: q },
      });
    assert.equal((await ret(4)).json.voucher && true, true);
    const over = await ret(7);
    assert.equal(over.status, 409);
    assert.equal(over.json.error, 'TOO_MANY');
    const full = await ret(6);
    assert.equal((full.json.voucher as Voucher).status, 'RETURNED');
    assert.equal((full.json.voucher as Voucher).returnedQty, 10);
    assert.equal((await ret(1)).json.error, 'VOUCHER_CLOSED');
  });

  test('100: paid and cancelled — managers only; a reason is required; the number stays taken', async () => {
    await profile();
    const a = (await voucher(issued())).json.voucher as Voucher;
    const pay = (cookie: string, body: unknown) =>
      call(h, 'POST', `/api/v1/pallets/vouchers/${a.id}/pay`, { cookie, body });
    assert.equal((await pay(disp, { cents: 14_520, paidOn: '2026-12-05' })).status, 403);
    assert.equal((await pay(manager, { cents: 14.5, paidOn: '2026-12-05' })).status, 400);
    assert.equal((await pay(manager, { cents: 100_000_001, paidOn: '2026-12-05' })).status, 400);
    const paid = await pay(manager, { cents: 14_520, paidOn: '2026-12-05' });
    assert.equal((paid.json.voucher as Voucher).status, 'PAID');
    assert.equal(
      (await pay(manager, { cents: 1, paidOn: '2026-12-05' })).json.error,
      'VOUCHER_CLOSED',
    );

    const b = (await voucher(issued())).json.voucher as Voucher;
    const cancel = (body: unknown) =>
      call(h, 'POST', `/api/v1/pallets/vouchers/${b.id}/cancel`, { cookie: manager, body });
    assert.equal((await cancel({ reason: ' ' })).status, 400);
    assert.equal((await cancel({ reason: 'Quantità sbagliata' })).status, 200);
    const next = (await voucher(issued())).json.voucher as Voucher;
    const n = (s: string | null) => Number(s?.split('/')[0]);
    assert.equal(n(next.number), n(b.number) + 1, 'a cancelled number is not reused');
  });

  test('100: market values — managers write them; the latest published by today gives the indicative amount', async () => {
    const value = (cookie: string, body: unknown) =>
      call(h, 'POST', '/api/v1/pallets/values', { cookie, body });
    const v = {
      palletType: 'EPAL',
      valueCents: 1_210,
      publishedOn: '2026-09-15',
      source: 'epal.eu',
    };
    assert.equal((await value(disp, v)).status, 403);
    assert.equal((await value(manager, { ...v, palletType: 'OTHER' })).status, 400);
    assert.equal((await value(manager, { ...v, publishedOn: '2026-12-31' })).status, 400);
    assert.equal((await value(manager, v)).status, 201);
    assert.equal(
      (await value(manager, { ...v, valueCents: 1_150, publishedOn: '2026-05-15' })).status,
      201,
    );
    const list = await call(h, 'GET', '/api/v1/pallets/values', { cookie: disp });
    assert.equal((list.json.values as unknown[]).length, 2);

    await profile();
    const mine = (await voucher(issued({ quantity: 7 }))).json.voucher as Voucher;
    assert.deepEqual(mine.indicative && mine.indicative.cents, 8_470);
  });

  test('100: the due list, the PDF of an issued voucher; other companies see nothing', async () => {
    await profile();
    const v = (await voucher(issued())).json.voucher as Voucher;
    await h.db.palletVoucher.update({
      where: { id: v.id },
      data: { dueOn: new Date('2026-12-20') },
    });
    const due = await call(h, 'GET', '/api/v1/pallets/due', { cookie: disp });
    assert.ok(
      (due.json.vouchers as Voucher[]).some((x) => x.id === v.id && x.stage?.daysLeft === 15),
    );
    const pdf = await call(h, 'GET', `/api/v1/pallets/vouchers/${v.id}/pdf`, { cookie: disp });
    assert.equal(pdf.status, 200);
    assert.match(pdf.headers.get('content-type') ?? '', /application\/pdf/);
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');

    const B = await seedCompany(h, 'beta');
    const bdisp = await login(h, B.users.DISPATCHER);
    const off = await call(h, 'GET', `/api/v1/pallets/vouchers/${v.id}/pdf`, { cookie: bdisp });
    assert.equal(off.json.error, 'MODULE_OFF', 'beta has not enabled the module');
    await enablePallets(h, B.id);
    assert.equal(
      (await call(h, 'GET', `/api/v1/pallets/vouchers/${v.id}/pdf`, { cookie: bdisp })).status,
      404,
    );
    const theirs = await call(h, 'GET', '/api/v1/pallets/vouchers', { cookie: bdisp });
    assert.deepEqual(theirs.json.vouchers, []);
    const foreignCustomer = await h.db.customer.create({ data: { companyId: A.id, name: 'X' } });
    const { stopIds } = await createTrip(h, disp, A.drivers[0]!.id, 1);
    for (const ref of [{ customerId: foreignCustomer.id }, { stopId: stopIds[0] }]) {
      assert.equal((await voucher(issued(ref), bdisp)).status, 404, 'before the profile check');
    }
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'GET', '/api/v1/pallets/vouchers', { cookie: viewer })).status,
      403,
    );
  });
});
