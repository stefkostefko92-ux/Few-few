import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient } from './http.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { invalidateSettings } = await import('../../src/admin/settings.js');
const { saveIntegration } = await import('../../src/admin/integrations.js');
const { createOrder, activatePayment, BillingError } = await import('../../src/billing/orders.js');
const { settleRevolutOrder } = await import('../../src/billing/card.js');
const { composeMasterMail } = await import('../../src/mail/master-mail.js');

/** Одит 2, №7, 11 и 13: платено с карта, което не активира план — вижда се от клиента и от мастъра. */
const PASSWORD = 'дълга-и-трудна-парола-2026';
let http: HttpClient;
let orgId = '';
let supplierId = '';
let masterId = '';
const base = {
  kind: 'company' as const,
  password: PASSWORD,
  acceptTerms: 'on' as const,
  addressStreet: 'ул. „Витоша“ 1',
  addressCity: 'София',
  postalCode: '1000',
};

/** Поръчка с карта и платената ѝ поръчка при Revolut (отговорът на `GET /api/orders/{id}`). */
async function paidCard(id: string, amount?: number) {
  const { paymentId } = await createOrder({
    organizationId: orgId,
    actorId: masterId,
    planCode: 'pro',
    interval: 'MONTH',
    method: 'card',
  });
  const payment = await prisma.payment.update({
    where: { id: paymentId },
    data: { providerOrderId: id },
  });
  const at = new Date(Date.now() - 1000).toISOString();
  const fetchImpl = (async () =>
    Response.json({
      id,
      state: 'completed',
      amount: amount ?? payment.amountCents,
      outstanding_amount: 0,
      currency: 'EUR',
      merchant_order_data: { reference: payment.reference },
      payments: [{ id: 'p1', state: 'completed', created_at: at, updated_at: at }],
    })) as typeof fetch;
  return { payment, fetchImpl };
}

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  masterId = (
    await prisma.user.create({
      data: { email: 'm@example.test', name: 'Мастър', passwordHash: 'x', platformRole: 'MASTER' },
    })
  ).id;
  const supplier = await register({
    ...base,
    name: 'Стефан Костадинов',
    email: 'supplier@example.test',
    legalName: 'Карбон Стелт ЕООД',
    eik: '208725180',
    vatNumber: 'BG208725180',
  });
  supplierId = supplier.organizationId;
  await prisma.setting.create({ data: { key: 'billing.supplierOrgId', value: supplierId } });
  invalidateSettings();
  orgId = (
    await register({
      ...base,
      name: 'Иван Петров',
      email: 'customer@example.test',
      legalName: 'Пекарна Зора ЕООД',
      eik: '131063188',
    })
  ).organizationId;
  await saveIntegration({
    code: 'revolut',
    config: { environment: 'sandbox' },
    secrets: { secretKey: ['sk', 'test', '0'.repeat(20)].join('_') },
    changed: ['secretKey'],
    cleared: [],
    actorId: masterId,
  });
  await prisma.notification.deleteMany();
  http = await startHttp(createServer);
});

after(async () => {
  await http.close();
  await prisma.$disconnect();
});

test('№11: в писмото за връщане е взетата от Revolut сума, не поръчаната', async () => {
  const { payment, fetchImpl } = await paidCard('order-0011-abcd', 5000);
  assert.equal(await settleRevolutOrder('order-0011-abcd', fetchImpl), 'mismatch');
  const note = await prisma.notification.findFirstOrThrow({ where: { kind: 'master.refund' } });
  assert.deepEqual(
    [
      (note.payload as { amountCents: number }).amountCents,
      (note.payload as { paidCents: number }).paidCents,
    ],
    [5000, 5000],
  );
  const mail = await composeMasterMail(note.kind, note.toEmail, note.payload);
  assert.match(mail.text, /50,00/);
  assert.equal(payment.amountCents, 1080);
});

test('№7: клиентът вижда взетото плащане в историята и че го връщаме; неплатеното неуспешно — не', async () => {
  const owner = await http.login('customer@example.test', PASSWORD);
  const paid = await prisma.payment.findFirstOrThrow({ where: { status: 'FAILED' } });
  await prisma.payment.create({
    data: {
      organizationId: orgId,
      provider: 'REVOLUT',
      amountCents: 1080,
      planCode: 'pro',
      interval: 'MONTH',
      status: 'FAILED',
      reference: 'FKT-NEPLATEN',
    },
  });
  const list = await (await http.get(owner, `/app/o/${orgId}/plan`)).text();
  assert.match(list, new RegExp(paid.reference!));
  assert.match(list, /получено — връщаме го/);
  assert.match(list, /50,00\s€/, 'взетата сума');
  assert.doesNotMatch(list, /FKT-NEPLATEN/);
  const page = await (await http.get(owner, `/app/o/${orgId}/plan/${paid.id}`)).text();
  assert.match(page, /Получихме плащането ви от 50,00\s€/);
  assert.match(page, /до 14 дни/);
});

test('№13: фактурата не минава проверките → при карта едно писмо до мастъра, поръчката чака; после минава', async () => {
  await prisma.organization.update({ where: { id: supplierId }, data: { vatNumber: null } });
  const { payment, fetchImpl } = await paidCard('order-0013-abcd');
  const rejected = (error: unknown) =>
    error instanceof BillingError && error.code === 'invoiceRejected';
  await assert.rejects(settleRevolutOrder('order-0013-abcd', fetchImpl), rejected);
  await assert.rejects(settleRevolutOrder('order-0013-abcd', fetchImpl), rejected);
  const notes = await prisma.notification.findMany({ where: { kind: 'master.planInvoice' } });
  assert.equal(notes.length, 1, 'едно писмо, макар опитите да са на 10 минути');
  const mail = await composeMasterMail(notes[0]!.kind, notes[0]!.toEmail, notes[0]!.payload);
  assert.match(mail.text, /Пекарна Зора ЕООД/);
  assert.match(mail.text, /10,80/);
  assert.match(mail.text, /„Провери в Revolut“/);
  assert.equal(
    (await prisma.payment.findUniqueOrThrow({ where: { id: payment.id } })).status,
    'PENDING',
  );
  await assert.rejects(
    activatePayment({ paymentId: payment.id, paidAt: new Date() }),
    rejected,
    'същият код вижда и панелът при банков превод',
  );
  await prisma.organization.update({
    where: { id: supplierId },
    data: { vatNumber: 'BG208725180' },
  });
  assert.equal(await settleRevolutOrder('order-0013-abcd', fetchImpl), 'activated');
});
