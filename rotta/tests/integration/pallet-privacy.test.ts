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
import { enablePallets, fillProfile, issued, postVoucher, type Voucher } from './pallet-fixture.js';

/** Анонимизирането на затворен ваучер (SPEC инв. 100; чл. 16–17 GDPR, DPA т. 4(e)). Часовникът е истински: ADMIN влиза с TOTP. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('ваучерите за палети: анонимизиране', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let disp = '';
  let manager = '';
  let admin = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    await enablePallets(h, A.id);
    await fillProfile(h, A);
    disp = await login(h, A.users.DISPATCHER);
    manager = await login(h, A.users.MANAGER);
    admin = await login(h, A.users.ADMIN);
  });
  after(async () => {
    await h?.close();
  });

  const anon = (id: string, cookie = admin) =>
    call(h, 'POST', `/api/v1/pallets/vouchers/${id}/anonymize`, { cookie, body: {} });
  const cancel = (id: string, reason: string) =>
    call(h, 'POST', `/api/v1/pallets/vouchers/${id}/cancel`, { cookie: manager, body: { reason } });

  test('100: a closed voucher can be anonymised by ADMIN+ — the number, type and count stay', async () => {
    const customer = await h.db.customer.create({ data: { companyId: A.id, name: 'Rossi' } });
    const v = (
      await postVoucher(h, disp, {
        direction: 'RECEIVED',
        number: 'R-1',
        issuedOn: '2026-11-01',
        obligorName: 'Mario Rossi',
        obligorTaxId: 'RSSMRA80A01H501U',
        obligorEmail: 'mario@rossi.invalid',
        palletType: 'EPAL',
        quantity: 3,
        customerId: customer.id,
      })
    ).json.voucher as Voucher;
    assert.equal((await anon(v.id, manager)).status, 403, 'ADMIN+ only');
    const open = await anon(v.id);
    assert.equal(open.status, 409);
    assert.equal(open.json.error, 'VOUCHER_OPEN', 'cancel it first');
    assert.equal((await cancel(v.id, 'Richiesta di Mario Rossi')).status, 200);
    const ok = await anon(v.id);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const row = await h.db.palletVoucher.findUniqueOrThrow({ where: { id: v.id } });
    assert.equal(row.obligorName, null);
    assert.equal(row.obligorTaxId, null);
    assert.equal(row.obligorEmail, null);
    assert.equal(row.customerId, null);
    assert.equal(row.cancelReason, 'anonimizzato');
    assert.equal(row.createdByName, 'anonimizzato');
    assert.ok(row.anonymizedAt);
    assert.deepEqual([row.number, row.quantity, row.status], ['R-1', 3, 'CANCELLED']);
    assert.equal((await anon(v.id)).json.error, 'ANONYMIZED');
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'pallet.voucher.anonymize' },
    });
    assert.ok(log, 'audited');
    assert.ok(
      !/Rossi|RSSMRA|rossi\.invalid/.test(JSON.stringify(log.meta)),
      'no names in the audit',
    );
  });

  test('100: an anonymised issued voucher keeps its number and has no PDF; other companies get 404', async () => {
    const v = (await postVoucher(h, disp, issued({ issuedOn: '2026-11-20' }))).json
      .voucher as Voucher;
    await cancel(v.id, 'Errore');
    assert.equal((await anon(v.id)).status, 200);
    const pdf = await call(h, 'GET', `/api/v1/pallets/vouchers/${v.id}/pdf`, { cookie: disp });
    assert.equal(pdf.status, 409);
    assert.equal(pdf.json.error, 'ANONYMIZED');
    const row = await h.db.palletVoucher.findUniqueOrThrow({ where: { id: v.id } });
    assert.equal(row.number, v.number, 'the numbering has no gaps');

    const B = await seedCompany(h, 'beta');
    await enablePallets(h, B.id);
    const badmin = await login(h, B.users.ADMIN);
    assert.equal((await anon(v.id, badmin)).status, 404);
  });
});
