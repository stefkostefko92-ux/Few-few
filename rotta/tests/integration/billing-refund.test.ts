import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  currentTotp,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { addDays, romeDate } from '../../src/domain/deadlines.js';

/** Частичното връщане и кредитното известие (SPEC инв. 66; т. 7.1, б. b и т. 8.2 от условията). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;
/** Срокът е календарен ден в Рим: 5 дни от днес. */
const inFiveDays = () => addDays(romeDate(new Date()), 5);

describe('refunds and credit notes (inv. 66)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let cookie: string;

  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  const paid = (bg: boolean) =>
    h.db.payment.create({
      data: {
        companyId: A.id,
        companyName: 'Trasporti alfa',
        months: 12,
        netCents: bg ? 100_000 : 99_000,
        vatCents: bg ? 20_000 : 0,
        totalCents: bg ? 120_000 : 99_000,
        vatRegime: bg ? 'BG_VAT' : 'REVERSE_CHARGE',
        vatNumber: bg ? '175074752' : 'IT01234567890',
        billingName: 'Trasporti alfa',
        billingAddress: 'Via Roma 1, Milano',
        environment: 'SANDBOX',
        status: 'COMPLETED',
        completedAt: new Date(),
      },
    });
  const refund = async (id: string, extra: Record<string, unknown> = {}) =>
    call(h, 'POST', `/api/v1/master/billing/payments/${id}/refunded`, {
      cookie,
      body: { reason: 'Recesso art. 8.2', ...extra, ...(await reauth()) },
    });
  const list = async () => {
    const res = await call(h, 'GET', '/api/v1/master/billing/payments', { cookie });
    assert.equal(res.status, 200);
    return res.json.payments as Array<Record<string, unknown> & { id: string }>;
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
  });
  after(async () => h?.close());

  test('66: a partial refund keeps the amount and its VAT share once, audited', async () => {
    const p = await paid(true);
    const tooHigh = await refund(p.id, { amountCents: 120_001 });
    assert.equal(tooHigh.status, 400);
    assert.equal(tooHigh.json.error, 'REFUND_TOO_HIGH');
    assert.equal(
      (await h.db.payment.findUniqueOrThrow({ where: { id: p.id } })).status,
      'COMPLETED',
    );

    const zero = await refund(p.id, { amountCents: 0 });
    assert.equal(zero.status, 400);

    const ok = await refund(p.id, { amountCents: 30_000 });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const row = await h.db.payment.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(row.status, 'REFUNDED');
    assert.equal(row.refundedCents, 30_000);
    assert.equal(row.refundedVatCents, 5_000);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'master.billing.refunded', entityId: p.id },
    });
    assert.deepEqual(log.meta, {
      reason: 'Recesso art. 8.2',
      refundedCents: 30_000,
      refundedVatCents: 5_000,
    });

    const again = await refund(p.id, { amountCents: 10_000 });
    assert.equal(again.status, 409, 'the refunded amount is never rewritten');
    assert.equal(again.json.error, 'NOT_PAID');
    assert.equal(
      (await h.db.payment.findUniqueOrThrow({ where: { id: p.id } })).refundedCents,
      30_000,
    );

    const view = (await list()).find((x) => x.id === p.id)!;
    assert.equal(view.refundedCents, 30_000);
    assert.equal(view.refundedVatCents, 5_000);
    assert.equal(view.creditNoteDue, null, 'no invoice — no credit note');
    // Refunded before the invoice: the money came in, so the invoice is still due (then the credit note).
    assert.equal(view.invoiceDue, inFiveDays(), 'refunded before the invoice — still to invoice');
  });

  test('66: without an amount the whole payment is refunded; reverse charge has no VAT share', async () => {
    const p = await paid(false);
    const ok = await refund(p.id);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const row = await h.db.payment.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(row.refundedCents, 99_000);
    assert.equal(row.refundedVatCents, 0);
  });

  test('66: credit note — due 5 days after the later of refund and invoice, then recorded', async () => {
    const p = await paid(false);
    const owner = await login(h, A.users.OWNER);
    const today = new Date().toISOString().slice(0, 10);
    const note = (id: string, c = cookie, body: Record<string, unknown> = {}) =>
      call(h, 'POST', `/api/v1/master/billing/payments/${id}/credit-note`, {
        cookie: c,
        body: { creditNoteNumber: 'NC-0000001', creditNoteDate: today, ...body },
      });

    const notRefunded = await note(p.id);
    assert.equal(notRefunded.status, 409);
    assert.equal(notRefunded.json.error, 'NOT_REFUNDED');

    assert.equal((await refund(p.id, { amountCents: 50_000 })).status, 200);
    const noInvoice = await note(p.id);
    assert.equal(noInvoice.status, 409);
    assert.equal(noInvoice.json.error, 'NO_INVOICE');

    // The refund was recorded 3 days ago; the invoice only now → the term runs from the invoice.
    await h.db.payment.update({
      where: { id: p.id },
      data: { refundedAt: new Date(Date.now() - 3 * DAY) },
    });
    const inv = await call(h, 'POST', `/api/v1/master/billing/payments/${p.id}/invoice`, {
      cookie,
      body: { invoiceNumber: '0000000777', invoiceDate: today },
    });
    assert.equal(inv.status, 200, JSON.stringify(inv.json));
    let view = (await list()).find((x) => x.id === p.id)!;
    assert.equal(view.creditNoteDue, inFiveDays(), 'from the invoice');
    assert.equal(view.invoiceDue, null);

    // The invoice 3 days ago, the refund now → the term runs from the refund.
    const q = await paid(true);
    await h.db.payment.update({
      where: { id: q.id },
      data: {
        invoiceNumber: '0000000778',
        invoiceDate: new Date(Date.now() - 3 * DAY),
        invoicedAt: new Date(Date.now() - 3 * DAY),
      },
    });
    assert.equal((await refund(q.id)).status, 200);
    const qv = (await list()).find((x) => x.id === q.id)!;
    assert.equal(qv.creditNoteDue, inFiveDays(), 'from the refund');

    assert.equal((await note(p.id, owner)).status, 403, 'only the master');
    assert.equal((await note(p.id, cookie, { amountCents: 1 })).status, 400, 'strict body');
    assert.equal((await note(p.id, cookie, { creditNoteDate: '2026-02-30' })).status, 400);

    const ok = await note(p.id);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    view = (await list()).find((x) => x.id === p.id)!;
    assert.equal(view.creditNoteNumber, 'NC-0000001');
    assert.equal(view.creditNoteDue, null);
    const row = await h.db.payment.findUniqueOrThrow({ where: { id: p.id } });
    assert.ok(row.creditNotedAt);
    assert.equal(row.creditNoteDate?.toISOString().slice(0, 10), today);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'master.billing.credit_note', entityId: p.id },
    });
    assert.deepEqual(log.meta, { creditNoteNumber: 'NC-0000001', creditNoteDate: today });

    // Written once: a second click (another tab, a retry) never replaces the recorded document.
    const again = await note(p.id, cookie, { creditNoteNumber: 'NC-0000002' });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'CREDIT_NOTE_EXISTS');
    const kept = await h.db.payment.findUniqueOrThrow({ where: { id: p.id } });
    assert.equal(kept.creditNoteNumber, 'NC-0000001');
    assert.equal(kept.creditNotedAt?.toISOString(), row.creditNotedAt?.toISOString());
  });

  test('66: the database keeps the refunded amounts within the payment (CHECK)', async () => {
    const p = await paid(true);
    const bad = [
      { refundedCents: 120_001, refundedVatCents: 0 },
      { refundedCents: 0, refundedVatCents: 0 },
      { refundedCents: 1_000, refundedVatCents: 20_001 },
      { refundedCents: 1_000, refundedVatCents: null },
      { refundedCents: null, refundedVatCents: 10 },
    ];
    for (const data of bad) {
      await assert.rejects(
        h.db.payment.update({ where: { id: p.id }, data }),
        /Payment_refund_check/,
        JSON.stringify(data),
      );
    }
    await h.db.payment.update({
      where: { id: p.id },
      data: { refundedCents: 120_000, refundedVatCents: 20_000 },
    });
  });
});
