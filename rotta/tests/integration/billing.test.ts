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
import { reconcile, reconcilePending } from '../../src/billing/reconcile.js';
import { driverCap } from '../../src/billing/cap.js';
import { addMonths } from '../../src/billing/quote.js';
import { addDays, romeDate } from '../../src/domain/deadlines.js';
import type { MailMessage } from '../../src/mail/smtp.js';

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
  const sent: MailMessage[] = [];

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
    h = await startHarness(
      {
        revolutBase: { SANDBOX: rev.url, PRODUCTION: rev.url },
        viesUrl: vies.url,
        billingRateLimit: { quote: 10_000, checkout: 40, check: 10_000 },
        mail: {
          host: 'smtp-relay.brevo.com',
          port: 2525,
          user: 'u@smtp-brevo.com',
          pass: 'smtp-key-0123456789',
          from: { email: 'noreply@rotta.invalid', name: 'Rotta' },
        },
      },
      { mailerFactory: () => ({ send: async (m) => void sent.push(m) }) },
    );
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
    // Left over from an interrupted attempt: same URL, secret nowhere — it must go.
    rev.webhooks.set('wh-orphan', {
      url: 'https://rotta.test/api/revolut/webhook',
      events: ['ORDER_COMPLETED'],
      signing_secret: 'wsk_orphan_0123456789',
    });
    const ok = await call(h, 'PUT', '/api/v1/master/billing/config', {
      cookie,
      body: { environment: 'SANDBOX', active: true, secret: KEY, ...(await reauth()) },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.ok(!rev.webhooks.has('wh-orphan'), 'остатъкът е махнат');
    assert.deepEqual(ok.json.config, {
      environment: 'SANDBOX',
      active: true,
      keySet: true,
      webhook: true,
      disputes: true,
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

  test('66: Sandbox отказва споровете — webhook само за поръчките, не грешка', async () => {
    rev.rejectDisputes = true;
    try {
      const r = await call(h, 'PUT', '/api/v1/master/billing/config', {
        cookie,
        body: { environment: 'SANDBOX', active: true, secret: KEY, ...(await reauth()) },
      });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      assert.deepEqual(r.json.config, {
        environment: 'SANDBOX',
        active: true,
        keySet: true,
        webhook: true,
        disputes: false,
      });
      const hooks = [...rev.webhooks.values()];
      assert.equal(hooks.length, 1);
      assert.ok(!hooks[0]!.events.some((e) => e.startsWith('DISPUTE_')));
    } finally {
      rev.rejectDisputes = false;
    }
    const back = await call(h, 'PUT', '/api/v1/master/billing/config', {
      cookie,
      body: { environment: 'SANDBOX', active: true, secret: KEY, ...(await reauth()) },
    });
    assert.equal((back.json.config as { disputes: boolean }).disputes, true);
  });

  test('66: плановете — само мастър; изключеният не се предлага', async () => {
    const plan = (body: object) =>
      call(h, 'POST', '/api/v1/master/billing/plans', { cookie, body });
    assert.equal(
      (await call(h, 'POST', '/api/v1/master/billing/plans', { cookie: owner, body: {} })).status,
      403,
    );
    assert.equal((await plan({ maxDrivers: 10, months: 0, priceCents: 1000 })).status, 400);
    assert.equal(
      (await plan({ maxDrivers: 10, months: 1, priceCents: 50 })).status,
      400,
      'под 1 € — както CHECK в базата',
    );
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
      vatNumber: 'IT01234567890',
    });
    type Q = { vatCents: number; regime: string; vatNumber: string };
    const bg = await quote({ planId, ...buyer, vatNumber: 'BG208725180' });
    const bgq = bg.json.quote as Q;
    assert.deepEqual([bgq.vatCents, bgq.regime, bgq.vatNumber], [19_800, 'BG_VAT', 'BG208725180']);
    // Not VAT-registered: 20 % and the invoice carries the EIK, not a VAT number that does not exist.
    for (const typed of ['BG123456786', '123456786']) {
      const eik = (await quote({ planId, ...buyer, vatNumber: typed })).json.quote as Q;
      assert.deepEqual([eik.vatCents, eik.regime, eik.vatNumber], [19_800, 'BG_VAT', '123456786']);
    }
    const registeredEik = (await quote({ planId, ...buyer, vatNumber: '208725180' })).json
      .quote as Q;
    assert.equal(registeredEik.vatNumber, 'BG208725180', 'регистрирана — с ДДС номера от VIES');
    const bgWrong = await quote({ planId, ...buyer, vatNumber: 'BG123456789' });
    assert.equal(
      bgWrong.json.error,
      'VAT_NOT_SUPPORTED',
      'не е във VIES и ЕИК е с грешна контролна цифра',
    );
    assert.equal(
      (await quote({ planId, ...buyer, vatNumber: 'XI123456789' })).json.error,
      'VAT_NOT_SUPPORTED',
      'Северна Ирландия — за услуги извън ЕС',
    );
    const B = await seedCompany(h, 'beta');
    const free = await quote({ planId, ...buyer }, await login(h, B.users.OWNER));
    assert.equal(free.status, 409);
    assert.equal(free.json.error, 'NO_SUBSCRIPTION_NEEDED', 'фирма без срок не плаща');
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
    assert.equal(
      await webhook({ event: 'ORDER_COMPLETED', order_id: order.id }),
      409,
      '„платено“, а поръчката още не е — Revolut да прати пак',
    );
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
    // The cap of a period bought ahead starts with that period, not today.
    assert.equal(company.maxDrivers, null, 'лимитът на фирмата не се пипа');
    assert.equal(await driverCap(h.db, A.id, new Date()), null, 'пробата тече — както досега');
    assert.equal(
      await driverCap(h.db, A.id, new Date(from.getTime() + DAY)),
      10,
      'в платения период',
    );
    const confirm = sent.find((m) => m.subject.startsWith('Pagamento ricevuto'));
    assert.ok(confirm, 'потвърждение до собственика');
    assert.equal(confirm.to, A.users.OWNER.email);
    assert.match(confirm.text, /inversione contabile/);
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

  test('66: непрочетено не изтича; след 30 дни — за мастъра; връщане само на дошли пари', async () => {
    const r = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    const id = String(r.json.paymentId);
    // The key now is for another environment: the Sandbox order cannot be read.
    await h.db.paymentConfig.update({
      where: { id: 'revolut' },
      data: { environment: 'PRODUCTION' },
    });
    try {
      await h.db.payment.update({
        where: { id },
        data: { createdAt: new Date(Date.now() - 8 * DAY) },
      });
      await reconcilePending({ db: h.db, config: h.config }, new Date());
      assert.equal((await h.db.payment.findUniqueOrThrow({ where: { id } })).status, 'PENDING');
      const check = await call(h, 'POST', `/api/v1/billing/payments/${id}/check`, {
        cookie: owner,
      });
      assert.deepEqual(check.json, { status: 'PENDING', checked: false });
      await h.db.payment.update({
        where: { id },
        data: { createdAt: new Date(Date.now() - 31 * DAY) },
      });
      await reconcilePending({ db: h.db, config: h.config }, new Date());
      const unread = await h.db.payment.findUniqueOrThrow({ where: { id } });
      assert.deepEqual([unread.status, unread.reviewReason], ['TO_REVIEW', 'UNREAD']);
      const refund = await call(h, 'POST', `/api/v1/master/billing/payments/${id}/refunded`, {
        cookie,
        body: { reason: 'Prova', ...(await reauth()) },
      });
      assert.equal(refund.status, 409, 'не се знае дали парите са дошли');
      assert.equal(refund.json.error, 'NOT_PAID');
    } finally {
      await h.db.paymentConfig.update({
        where: { id: 'revolut' },
        data: { environment: 'SANDBOX' },
      });
    }
  });

  test('66: висяща над 2 ч. изтича; платено след това — при мастъра, без период, за фактуриране', async () => {
    const r = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    const id = String(r.json.paymentId);
    await h.db.payment.update({
      where: { id },
      data: { createdAt: new Date(Date.now() - 3 * 3_600_000) },
    });
    await reconcilePending({ db: h.db, config: h.config }, new Date());
    assert.equal((await h.db.payment.findUniqueOrThrow({ where: { id } })).status, 'EXPIRED');
    const before = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    const p = await h.db.payment.findUniqueOrThrow({ where: { id } });
    rev.orders.get(p.revolutOrderId!)!.state = 'completed';
    assert.equal(await webhook({ event: 'ORDER_COMPLETED', order_id: p.revolutOrderId }), 204);
    const late = await h.db.payment.findUniqueOrThrow({ where: { id } });
    assert.deepEqual([late.status, late.reviewReason], ['TO_REVIEW', 'PAID_AFTER_CLOSE']);
    assert.ok(late.completedAt, 'парите са дошли — срокът за фактурата тече');
    const after = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    assert.equal(after.paidUntil?.toISOString(), before.paidUntil?.toISOString());
    const list = await call(h, 'GET', '/api/v1/master/billing/payments', { cookie });
    const row = (list.json.payments as { id: string; invoiceDue: string | null }[]).find(
      (x) => x.id === id,
    )!;
    assert.ok(row.invoiceDue);
  });

  test('66: удължаване и плащане едновременно — никой не губи месеци', async () => {
    const r = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    const id = String(r.json.paymentId);
    const p = await h.db.payment.findUniqueOrThrow({ where: { id } });
    rev.orders.get(p.revolutOrderId!)!.state = 'completed';
    const P = (await h.db.company.findUniqueOrThrow({ where: { id: A.id } })).paidUntil!;
    const auth = await reauth();
    const [ext] = await Promise.all([
      call(h, 'POST', `/api/v1/master/companies/${A.id}/extend`, {
        cookie,
        body: { days: 30, maxDrivers: null, reason: 'Bonifico a parte', ...auth },
      }),
      reconcile({ db: h.db, config: h.config }, id, new Date()),
    ]);
    assert.equal(ext.status, 200, JSON.stringify(ext.json));
    const final = (
      await h.db.company.findUniqueOrThrow({ where: { id: A.id } })
    ).paidUntil!.toISOString();
    const grantFirst = new Date(addMonths(P, 12).getTime() + 30 * DAY).toISOString();
    const extendFirst = addMonths(new Date(P.getTime() + 30 * DAY), 12).toISOString();
    assert.ok([grantFirst, extendFirst].includes(final), `${final} — един от двата реда`);
  });

  test('66: мастърът — за фактуриране със срок 5 дни, номер и дата; връщане с причина', async () => {
    const list = await call(h, 'GET', '/api/v1/master/billing/payments', { cookie });
    assert.equal(list.status, 200);
    const rows = list.json.payments as { id: string; status: string; invoiceDue: string | null }[];
    const done = rows.find((p) => p.status === 'COMPLETED')!;
    assert.ok(done.invoiceDue);
    assert.equal(done.invoiceDue, addDays(romeDate(new Date()), 5), 'календарен ден в Рим');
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
    const alert = sent.find((m) => m.subject.startsWith('Contestazione Revolut'));
    assert.ok(alert, 'известие до мастъра');
    assert.equal(alert.to, 'master@carbonstealth.test');
    assert.match(alert.subject, /rispondi entro il \d{1,2}\/\d{1,2}\/\d{4}/);
  });

  test('66: условията — в Production без тях не се продава; приемат се в текущата версия, с одит', async () => {
    // The dispute test left the environment on Production.
    const missing = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer },
    });
    assert.equal(missing.status, 409);
    assert.equal(missing.json.error, 'TERMS_MISSING');
    const terms = {
      version: '2026-12',
      conditionsUrl: 'https://rotta.test/condizioni-2026-12.pdf',
      dpaUrl: 'https://rotta.test/dpa-2026-12.pdf',
    };
    const noAuth = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: { ...terms, password: 'x', totpCode: '0' },
    });
    assert.equal(noAuth.status, 401);
    const set = await call(h, 'PUT', '/api/v1/master/billing/terms', {
      cookie,
      body: { ...terms, ...(await reauth()) },
    });
    assert.equal(set.status, 200, JSON.stringify(set.json));
    const page = await call(h, 'GET', '/api/v1/billing', { cookie: owner });
    assert.deepEqual(page.json.terms, terms);
    const stale = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer, termsVersion: '2026-11' },
    });
    assert.equal(stale.json.error, 'TERMS_CHANGED');
    const ok = await call(h, 'POST', '/api/v1/billing/checkout', {
      cookie: owner,
      body: { planId, ...buyer, termsVersion: '2026-12' },
    });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const pay = await h.db.payment.findUniqueOrThrow({ where: { id: String(ok.json.paymentId) } });
    assert.equal(pay.termsVersion, '2026-12');
    const accepted = await h.db.auditLog.findFirstOrThrow({
      where: { action: 'billing.terms.accepted', entityId: pay.id },
    });
    assert.equal((accepted.meta as { version: string }).version, '2026-12');

    // The owner's invitation asks for the same terms before the first login.
    const created = await call(h, 'POST', '/api/v1/master/companies', {
      cookie,
      body: {
        name: 'Trasporti Gialli',
        ownerName: 'Sara Gialli',
        ownerEmail: 'sara@gialli.invalid',
      },
    });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const token = /\/invito\/([A-Za-z0-9_.-]+)/.exec(sent.at(-1)!.text)![1]!;
    const info = await call(h, 'GET', `/api/v1/invite/${token}`, { origin: null });
    assert.deepEqual(info.json.terms, terms);
    const blind = await call(h, 'POST', `/api/v1/invite/${token}`, {
      body: { password: 'una-password-lunga-123' },
    });
    assert.equal(blind.status, 409);
    assert.equal(blind.json.error, 'TERMS_CHANGED');
    const yes = await call(h, 'POST', `/api/v1/invite/${token}`, {
      body: { password: 'una-password-lunga-123', termsVersion: '2026-12' },
    });
    assert.equal(yes.status, 200, JSON.stringify(yes.json));
    const acc = await h.db.auditLog.findFirstOrThrow({ where: { action: 'owner.invite.accept' } });
    assert.equal((acc.meta as { termsVersion: string }).termsVersion, '2026-12');
  });

  test('66: поръчките — с ограничение по фирма', async () => {
    const C = await seedCompany(h, 'gamma');
    const c = await login(h, C.users.OWNER);
    const codes: number[] = [];
    for (let i = 0; i < 41; i++) {
      codes.push(
        (await call(h, 'POST', '/api/v1/billing/checkout', { cookie: c, body: {} })).status,
      );
    }
    assert.equal(codes.at(-1), 429);
    assert.ok(codes.slice(0, 40).every((s) => s === 400));
  });
});
