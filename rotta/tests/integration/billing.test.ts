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
import { fakeRevolut, fakeVies, signWebhook, type FakeRevolut } from './fakes-billing.js';
import { reconcilePending } from '../../src/billing/reconcile.js';

/** Абонаменти през Revolut (SPEC инв. 66). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const KEY = 'sk_sandbox_0123456789abcdef0123456789abcdef';
const DAY = 86_400_000;

describe('абонаменти през Revolut (П5)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let cookie: string;
  let owner: string;
  let rev: FakeRevolut;
  let vies: Awaited<ReturnType<typeof fakeVies>>;
  let planId: string;
  let smallPlanId: string;

  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  const buyer = {
    vatNumber: 'IT01234567890',
    billingName: 'Autotrasporti Bianchi Srl',
    billingAddress: 'Via Emilia 10, 40121 Bologna (BO)',
  };
  const webhook = async (body: object, secret?: string) => {
    const raw = JSON.stringify(body);
    const s = secret ?? [...rev.webhooks.values()].at(-1)?.signing_secret ?? 'missing';
    const res = await fetch(`${h.base}/api/revolut/webhook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...signWebhook(s, raw) },
      body: raw,
    });
    return res.status;
  };

  before(async () => {
    rev = await fakeRevolut(KEY);
    vies = await fakeVies();
    h = await startHarness({
      revolutBase: { SANDBOX: rev.url, PRODUCTION: rev.url },
      viesUrl: vies.url,
    });
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
    owner = await login(h, A.users.OWNER);
    await h.db.company.update({
      where: { id: A.id },
      data: { trialUntil: new Date(Date.now() + 10 * DAY) },
    });
  });
  after(async () => {
    await h?.close();
    await rev?.close();
    await vies?.close();
  });

  test('66: настройката — повторен вход, проверен ключ, webhook сам, тайните шифровани', async () => {
    const noAuth = await call(h, 'PUT', '/api/v1/master/billing/config', {
      cookie,
      body: { environment: 'SANDBOX', active: true, secret: KEY, password: 'x', totpCode: '0' },
    });
    assert.equal(noAuth.status, 401);
    const bad = await call(h, 'PUT', '/api/v1/master/billing/config', {
      cookie,
      body: {
        environment: 'SANDBOX',
        active: true,
        secret: 'sk_wrong_key_0123456789',
        ...(await reauth()),
      },
    });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.error, 'REVOLUT_KEY');
    const ok = await call(h, 'PUT', '/api/v1/master/billing/config', {
      cookie,
      body: { environment: 'SANDBOX', active: true, secret: KEY, ...(await reauth()) },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.deepEqual(ok.json.config, {
      environment: 'SANDBOX',
      active: true,
      keySet: true,
      webhook: true,
    });
    const hooks = [...rev.webhooks.values()];
    assert.equal(hooks.length, 1);
    assert.equal(hooks[0]!.url, 'https://rotta.test/api/revolut/webhook');
    assert.ok(
      hooks[0]!.events.includes('ORDER_COMPLETED') &&
        hooks[0]!.events.includes('DISPUTE_ACTION_REQUIRED'),
    );
    assert.ok(
      rev.seen.every((s) => s.version === '2026-09-22'),
      'Revolut-Api-Version на всяка заявка',
    );
    const row = await h.db.paymentConfig.findUniqueOrThrow({ where: { id: 'revolut' } });
    assert.ok(row.keyEnc && !row.keyEnc.includes(KEY));
    assert.ok(row.webhookSecretEnc && !row.webhookSecretEnc.includes('wsk_'));
    assert.ok(!JSON.stringify(ok.json).includes('wsk_') && !h.logs.join('').includes(KEY));

    // A new key: the old webhook goes, a new one comes.
    await call(h, 'PUT', '/api/v1/master/billing/config', {
      cookie,
      body: { environment: 'SANDBOX', active: true, secret: KEY, ...(await reauth()) },
    });
    assert.equal(rev.webhooks.size, 1);
  });

  test('66: плановете — само мастър; изключеният не се предлага', async () => {
    const plan = (body: object) =>
      call(h, 'POST', '/api/v1/master/billing/plans', { cookie, body });
    assert.equal(
      (await call(h, 'POST', '/api/v1/master/billing/plans', { cookie: owner, body: {} })).status,
      403,
    );
    assert.equal((await plan({ maxDrivers: 10, months: 0, priceCents: 1000 })).status, 400);
    const big = await plan({ maxDrivers: 10, months: 12, priceCents: 99_000 });
    assert.equal(big.status, 201, JSON.stringify(big.json));
    planId = String((big.json.plan as { id: string }).id);
    const small = await plan({ maxDrivers: 1, months: 1, priceCents: 2_900 });
    smallPlanId = String((small.json.plan as { id: string }).id);
    const off = await plan({ maxDrivers: null, months: 12, priceCents: 199_000 });
    const offId = String((off.json.plan as { id: string }).id);
    await call(h, 'PATCH', `/api/v1/master/billing/plans/${offId}`, {
      cookie,
      body: { active: false },
    });
    const b = await call(h, 'GET', '/api/v1/billing', { cookie: owner });
    const ids = (b.json.plans as { id: string }[]).map((p) => p.id);
    assert.ok(ids.includes(planId) && !ids.includes(offId));
  });

  test('66: офертата — ДДС по VIES, само собственик, планът да побира шофьорите', async () => {
    const quote = (body: object, c = owner) =>
      call(h, 'POST', '/api/v1/billing/quote', { cookie: c, body });
    const admin = await login(h, A.users.ADMIN);
    assert.equal((await quote({ planId, ...buyer }, admin)).status, 403, 'само OWNER');
    const it = await quote({ planId, ...buyer });
    assert.equal(it.status, 200, JSON.stringify(it.json));
    assert.deepEqual(it.json.quote, {
      netCents: 99_000,
      vatCents: 0,
      totalCents: 99_000,
      regime: 'REVERSE_CHARGE',
      viesName: 'AUTOTRASPORTI BIANCHI SRL',
    });
    const bg = await quote({ planId, ...buyer, vatNumber: 'BG208725180' });
    assert.deepEqual(
      [
        (bg.json.quote as { vatCents: number }).vatCents,
        (bg.json.quote as { regime: string }).regime,
      ],
      [19_800, 'BG_VAT'],
    );
    const invalid = await quote({ planId, ...buyer, vatNumber: 'IT99999999999' });
    assert.equal(invalid.status, 409);
    assert.equal(invalid.json.error, 'VAT_NOT_SUPPORTED');
    assert.equal(
      (await quote({ planId, ...buyer, vatNumber: 'CHE123456789' })).json.error,
      'VAT_NOT_SUPPORTED',
    );
    const down = await quote({ planId, ...buyer, vatNumber: 'IT00012345678' });
    assert.equal(down.status, 503);
    assert.equal(down.json.error, 'VIES_UNAVAILABLE');
    const tiny = await quote({ planId: smallPlanId, ...buyer });
    assert.equal(tiny.status, 409, '2 активни шофьори, план за 1');
    assert.equal(tiny.json.error, 'PLAN_TOO_SMALL');
  });

  test('66: поръчката и webhook-ът — правата само след прочетената поръчка, веднъж', async () => {
    const before = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    const c = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer, totalCents: 1 },
    });
    assert.equal(c.status, 400, 'сума от клиента не се приема');
    const ok = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    assert.match(String(ok.json.checkoutUrl), /^https:\/\/sandbox-checkout\.revolut\.com\//);
    const paymentId = String(ok.json.paymentId);
    const pay = await h.db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    assert.equal(pay.status, 'PENDING');
    const order = rev.orders.get(pay.revolutOrderId!)!;
    assert.equal(order.amount, 99_000);
    assert.equal(order.merchant_order_data.reference, paymentId);

    assert.equal(
      await webhook({ event: 'ORDER_COMPLETED', order_id: order.id }, 'wsk_forged_secret'),
      401,
    );
    assert.equal(await webhook({ event: 'ORDER_COMPLETED', order_id: order.id }), 204);
    assert.equal(
      (await h.db.payment.findUniqueOrThrow({ where: { id: paymentId } })).status,
      'PENDING',
      'поръчката още не е платена — webhook-ът е само сигнал',
    );
    order.state = 'completed';
    assert.equal(await webhook({ event: 'ORDER_COMPLETED', order_id: order.id }), 204);
    const done = await h.db.payment.findUniqueOrThrow({ where: { id: paymentId } });
    assert.equal(done.status, 'COMPLETED');
    const company = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    const from = before.trialUntil!;
    const expected = new Date(from);
    expected.setUTCMonth(expected.getUTCMonth() + 12);
    assert.equal(
      company.paidUntil?.toISOString(),
      expected.toISOString(),
      'след пробата, 12 месеца',
    );
    assert.equal(company.maxDrivers, 10);
    // The same event again, and the reconciler: still one period.
    await webhook({ event: 'ORDER_AUTHORISED', order_id: order.id });
    await reconcilePending({ db: h.db, config: h.config }, new Date());
    const again = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    assert.equal(again.paidUntil?.toISOString(), expected.toISOString());
    assert.equal(
      await h.db.auditLog.count({
        where: { action: 'billing.payment.completed', entityId: paymentId },
      }),
      1,
    );
    const mine = await call(h, 'GET', '/api/v1/billing', { cookie: owner });
    assert.equal((mine.json.payments as { status: string }[])[0]!.status, 'COMPLETED');
  });

  test('66: друга сума в Revolut → за проверка, нищо не се дава; сверката хваща изгубен webhook', async () => {
    const r = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    const id = String(r.json.paymentId);
    const pay = await h.db.payment.findUniqueOrThrow({ where: { id } });
    const order = rev.orders.get(pay.revolutOrderId!)!;
    order.state = 'completed';
    order.amount = 100;
    const before = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    const check = await call(h, 'POST', `/api/v1/billing/payments/${id}/check`, { cookie: owner });
    assert.equal(check.status, 200);
    assert.equal(check.json.status, 'TO_REVIEW');
    const after = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    assert.equal(
      after.paidUntil?.toISOString(),
      before.paidUntil?.toISOString(),
      'нищо не е дадено',
    );

    // A lost webhook: the reconciler reads the order.
    const r2 = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    const id2 = String(r2.json.paymentId);
    const p2 = await h.db.payment.findUniqueOrThrow({ where: { id: id2 } });
    rev.orders.get(p2.revolutOrderId!)!.state = 'completed';
    await h.db.payment.update({
      where: { id: id2 },
      data: { createdAt: new Date(Date.now() - 5 * 60_000) },
    });
    await reconcilePending({ db: h.db, config: h.config }, new Date());
    assert.equal(
      (await h.db.payment.findUniqueOrThrow({ where: { id: id2 } })).status,
      'COMPLETED',
    );
  });

  test('66: таймаут при поръчката — намира се по reference, не се прави втора', async () => {
    const saved = h.config.revolutTimeoutMs;
    h.config.revolutTimeoutMs = 1_000;
    rev.timeoutNextCreate = true;
    try {
      const r = await call(h, 'POST', '/api/v1/billing/checkout', {
        cookie: owner,
        body: { planId, ...buyer },
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      const id = String(r.json.paymentId);
      const mine = [...rev.orders.values()].filter((o) => o.merchant_order_data.reference === id);
      assert.equal(mine.length, 1, 'една поръчка в Revolut');
      const pay = await h.db.payment.findUniqueOrThrow({ where: { id } });
      assert.equal(pay.revolutOrderId, mine[0]!.id);
      assert.ok(
        rev.seen.some((s) => s.path.startsWith(`/api/orders?merchant_order_data_reference=${id}`)),
      );
    } finally {
      h.config.revolutTimeoutMs = saved;
    }
  });

  test('66: мастърът — за фактуриране със срок 5 дни, номер и дата; връщане с причина', async () => {
    const list = await call(h, 'GET', '/api/v1/master/billing/payments', { cookie });
    assert.equal(list.status, 200);
    const rows = list.json.payments as { id: string; status: string; invoiceDue: string | null }[];
    const done = rows.find((p) => p.status === 'COMPLETED')!;
    assert.ok(done.invoiceDue);
    const due = (new Date(done.invoiceDue!).getTime() - Date.now()) / DAY;
    assert.ok(due > 4.9 && due <= 5, `срок ${due}`);
    const inv = await call(h, 'POST', `/api/v1/master/billing/payments/${done.id}/invoice`, {
      cookie,
      body: { invoiceNumber: '0000000123', invoiceDate: new Date().toISOString().slice(0, 10) },
    });
    assert.equal(inv.status, 200, JSON.stringify(inv.json));
    const ref = await call(h, 'POST', `/api/v1/master/billing/payments/${done.id}/refunded`, {
      cookie,
      body: { reason: 'Rimborso concordato', ...(await reauth()) },
    });
    assert.equal(ref.status, 200, JSON.stringify(ref.json));
    assert.equal(
      (await h.db.payment.findUniqueOrThrow({ where: { id: done.id } })).status,
      'REFUNDED',
    );
  });

  test('66: спор — записан със срока, без да отнема нищо', async () => {
    await h.db.paymentConfig.update({
      where: { id: 'revolut' },
      data: { environment: 'PRODUCTION' },
    });
    const pay = await h.db.payment.findFirstOrThrow({ where: { status: 'REFUNDED' } });
    rev.disputes.set('dsp-1', {
      id: 'dsp-1',
      state: 'needs_response',
      reason: 'fraudulent',
      amount: 99_000,
      currency: 'EUR',
      order_id: pay.revolutOrderId,
      due_at: new Date(Date.now() + 7 * DAY).toISOString(),
    });
    const company = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    assert.equal(await webhook({ event: 'DISPUTE_ACTION_REQUIRED', dispute_id: 'dsp-1' }), 204);
    const d = await h.db.dispute.findUniqueOrThrow({ where: { revolutDisputeId: 'dsp-1' } });
    assert.equal(d.state, 'needs_response');
    assert.equal(d.paymentId, pay.id);
    assert.ok(d.dueAt);
    const after = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    assert.equal(after.paidUntil?.toISOString(), company.paidUntil?.toISOString());
    const list = await call(h, 'GET', '/api/v1/master/billing/disputes', { cookie });
    assert.equal((list.json.disputes as unknown[]).length, 1);
  });
});
