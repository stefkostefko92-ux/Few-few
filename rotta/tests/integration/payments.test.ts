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

/** Плащанията по фактурите и вземанията (SPEC инв. 95). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const DAY = 86_400_000;
const today = romeDate(new Date());
const daysAgo = (n: number) => romeDate(new Date(Date.now() - n * DAY));
const tomorrow = romeDate(new Date(Date.now() + DAY));

describe('плащания и вземания (М32)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr = '';
  let customerId = '';

  async function trip(priceCents: number): Promise<string> {
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: await login(h, A.users.DISPATCHER),
      body: {
        date: daysAgo(120),
        customerId,
        priceCents,
        stops: [
          { kind: 'PICKUP', name: 'Carico', address: 'Via A 1', city: 'Sassuolo' },
          { kind: 'DELIVERY', name: 'Scarico', address: 'Via B 2', city: 'Modena' },
        ],
      },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return (r.json.trip as { id: string }).id;
  }
  type Inv = {
    id: string;
    dueDate: string | null;
    termsDueDate: string | null;
    dueCents: number;
    paidCents: number;
    outstandingCents: number;
    paidAt: string | null;
    warnings: string[];
    payments: { id: string; paidOn: string; amountCents: number }[];
    lines: {
      tripId: string | null;
      description: string;
      quantity: number;
      unitPriceCents: number;
      regime: string;
    }[];
  };
  async function draft(priceCents: number, issueDate: string): Promise<Inv> {
    const r = await call(h, 'POST', '/api/v1/invoices', {
      cookie: mgr,
      body: { customerId, tripIds: [await trip(priceCents)], issueDate },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return r.json.invoice as Inv;
  }
  async function issue(id: string): Promise<Inv> {
    const r = await call(h, 'POST', `/api/v1/invoices/${id}/issue`, { cookie: mgr });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return r.json.invoice as Inv;
  }
  const pay = (id: string, body: object, cookie = mgr) =>
    call(h, 'POST', `/api/v1/invoices/${id}/payments`, { cookie, body });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    mgr = await login(h, A.users.MANAGER);
    await h.db.company.update({
      where: { id: A.id },
      data: {
        legalName: 'Trasporti Alfa S.r.l.',
        vatNumber: 'IT01234567890',
        taxCode: '01234567890',
        address: 'Via Emilia 10',
        postalCode: '40100',
        city: 'Bologna',
        province: 'BO',
      },
    });
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: await login(h, A.users.DISPATCHER),
      body: {
        name: 'Ceramiche Sassuolo S.p.A.',
        vatNumber: 'IT09876543217',
        address: 'Via Radici in Piano 5',
        postalCode: '41049',
        city: 'Sassuolo',
        province: 'MO',
        sdiCode: 'M5UXCR1',
      },
    });
    customerId = (c.json.customer as { id: string }).id;
  });
  after(async () => {
    await h?.close();
  });

  test('95: условията на клиента — MANAGER+; падежът на черновата; над 60 дни → DUE_OVER_60', async () => {
    const terms = (cookie: string, body: object, id = customerId) =>
      call(h, 'PUT', `/api/v1/customers/${id}/payment-terms`, { cookie, body });
    assert.equal(
      (
        await terms(await login(h, A.users.DISPATCHER), {
          paymentDays: 30,
          paymentEndOfMonth: false,
        })
      ).status,
      403,
    );
    const foreign = await terms(await login(h, B.users.MANAGER), {
      paymentDays: 30,
      paymentEndOfMonth: false,
    });
    assert.equal(foreign.status, 404);
    assert.equal((await terms(mgr, { paymentDays: 366, paymentEndOfMonth: false })).status, 400);
    const long = await terms(mgr, { paymentDays: 90, paymentEndOfMonth: false });
    assert.equal(long.status, 200, JSON.stringify(long.json));
    assert.deepEqual(long.json.warnings, ['DUE_OVER_60']);
    // Черновата не пази падеж: той следва датата и условията на клиента до издаването (ревюто на М32).
    const d = await draft(10_000, '2026-01-10');
    assert.equal(d.dueDate, null);
    assert.equal(d.termsDueDate, '2026-04-10');
    assert.deepEqual(d.warnings, ['DUE_OVER_60']);
    const lines = d.lines.map((l) => ({
      tripId: l.tripId,
      description: l.description,
      quantity: l.quantity,
      unitPriceCents: l.unitPriceCents,
      regime: l.regime,
    }));
    const put = (body: object) =>
      call(h, 'PUT', `/api/v1/invoices/${d.id}`, { cookie: mgr, body: { lines, ...body } });
    const moved = await put({ issueDate: '2026-01-25' });
    assert.equal(moved.status, 200, JSON.stringify(moved.json));
    assert.equal((moved.json.invoice as Inv).termsDueDate, '2026-04-25');
    const before = await put({ issueDate: '2026-01-25', dueDate: '2026-01-24' });
    assert.equal(before.status, 400);
    assert.equal(before.json.error, 'DUE_BEFORE_ISSUE');
    const own = await put({ issueDate: '2026-01-25', dueDate: '2026-02-24' });
    assert.equal((own.json.invoice as Inv).dueDate, '2026-02-24');
    assert.equal((own.json.invoice as Inv).termsDueDate, null);
    assert.deepEqual((own.json.invoice as Inv).warnings, []);
    await call(h, 'DELETE', `/api/v1/invoices/${d.id}`, { cookie: mgr });

    const ok = await terms(mgr, { paymentDays: 60, paymentEndOfMonth: false });
    assert.deepEqual(ok.json.warnings, []);
    const row = await h.db.customer.findUniqueOrThrow({ where: { id: customerId } });
    assert.equal(row.paymentDays, 60);
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'customer.payment_terms' } }),
      2,
    );
  });

  test('95: плащания — само по издадена, дата и сума се проверяват, paidAt се извежда, paid → 400', async () => {
    const d = await draft(100_000, daysAgo(100));
    assert.equal((await pay(d.id, { paidOn: today, amountCents: 1 })).json.error, 'NOT_ISSUED');
    // Издаване без падеж: смята се от датата на издаване по условията (60 дни).
    assert.equal(d.dueDate, null);
    const inv = await issue(d.id);
    assert.equal(inv.termsDueDate, null);
    assert.equal(
      inv.dueDate,
      romeDate(new Date(Date.parse(`${daysAgo(100)}T12:00:00Z`) + 60 * DAY)),
    );
    assert.equal(inv.dueCents, 122_000);
    assert.equal(inv.outstandingCents, 122_000);

    assert.equal((await pay(d.id, { paidOn: tomorrow, amountCents: 1 })).json.error, 'FUTURE_DATE');
    assert.equal(
      (await pay(d.id, { paidOn: daysAgo(101), amountCents: 1 })).json.error,
      'BEFORE_ISSUE',
    );
    assert.equal((await pay(d.id, { paidOn: today, amountCents: 0 })).status, 400);
    assert.equal((await pay(d.id, { paidOn: today, amountCents: 1, extra: 1 })).status, 400);
    assert.equal(
      (await pay(d.id, { paidOn: today, amountCents: 1 }, await login(h, A.users.DISPATCHER)))
        .status,
      403,
    );
    assert.equal(
      (await pay(d.id, { paidOn: today, amountCents: 1 }, await login(h, B.users.MANAGER))).status,
      404,
    );

    const first = await pay(d.id, { paidOn: daysAgo(50), amountCents: 22_000, note: 'Acconto' });
    assert.equal(first.status, 201, JSON.stringify(first.json));
    assert.equal((first.json.invoice as Inv).paidAt, null);
    assert.equal(
      (await pay(d.id, { paidOn: daysAgo(40), amountCents: 100_001 })).json.error,
      'OVERPAID',
    );
    const rest = await pay(d.id, { paidOn: daysAgo(40), amountCents: 100_000 });
    const paid = rest.json.invoice as Inv;
    assert.equal(paid.outstandingCents, 0);
    assert.equal(paid.paidAt?.slice(0, 10), daysAgo(40));
    assert.equal(paid.payments.length, 2);

    const last = paid.payments.find((p) => p.amountCents === 100_000)!;
    const del = await call(h, 'DELETE', `/api/v1/invoices/${d.id}/payments/${last.id}`, {
      cookie: mgr,
    });
    assert.equal(del.status, 200);
    assert.equal((del.json.invoice as Inv).paidAt, null);
    assert.equal((del.json.invoice as Inv).outstandingCents, 100_000);

    const status = (body: object) =>
      call(h, 'POST', `/api/v1/invoices/${d.id}/status`, { cookie: mgr, body });
    assert.equal((await status({ sent: true, paid: true })).status, 400);
    assert.equal((await status({ sent: true })).status, 200);

    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { startsWith: 'invoice.payment.' } },
    });
    assert.equal(audits.length, 3);
    for (const a of audits) {
      assert.ok(!JSON.stringify(a.meta).includes('100000'), 'без сумите в одита');
      assert.ok(!JSON.stringify(a.meta).includes('Acconto'), 'без бележката в одита');
    }
  });

  test('95: split payment — дължима е основата; вземанията по етапи, най-старите първи', async () => {
    const d = await draft(50_000, daysAgo(10));
    await h.db.invoice.update({ where: { id: d.id }, data: { splitPayment: true } });
    const inv = await issue(d.id);
    assert.equal(inv.dueCents, 50_000);
    assert.equal((await pay(d.id, { paidOn: today, amountCents: 50_001 })).json.error, 'OVERPAID');

    const r = await call(h, 'GET', '/api/v1/receivables', { cookie: mgr });
    assert.equal(r.status, 200);
    assert.equal(r.json.truncated, false);
    const items = r.json.items as {
      invoiceId: string;
      stage: string;
      daysFromIssue: number;
      outstandingCents: number;
      party: string;
    }[];
    assert.deepEqual(
      items.map((i) => [i.stage, i.daysFromIssue, i.outstandingCents]),
      [
        ['SANCTION', 100, 100_000],
        ['OPEN', 10, 50_000],
      ],
    );
    assert.equal(items[0]!.party, 'Ceramiche Sassuolo S.p.A.');
    const other = await call(h, 'GET', '/api/v1/receivables', {
      cookie: await login(h, B.users.MANAGER),
    });
    assert.deepEqual(other.json.items, []);
    assert.equal(
      (await call(h, 'GET', '/api/v1/receivables', { cookie: await login(h, A.users.DISPATCHER) }))
        .status,
      403,
    );
  });
});
