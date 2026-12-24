import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { invalidateSettings } = await import('../../src/admin/settings.js');
const { activatePayment, createOrder, BillingError } = await import('../../src/billing/orders.js');
const { expireSubscriptions } = await import('../../src/billing/expiry.js');
const { unusedPaid } = await import('../../src/billing/refund-notice.js');
const { refundMail } = await import('../../src/mail/refund-mail.js');
const { sofiaToday } = await import('../../src/time.js');

/** Одит 2 (22.12.2026), №4, 5, 6, 12 и 14: платеното от клиента не изчезва и сумите са верни. */
const DAY = 86_400_000;
let masterId = '';
let n = 0;

const EIKS = [
  '131063188',
  '121604974',
  '175000168',
  '175000175',
  '175074752',
  '200000002',
  '200000015',
  '200000034',
  '200000041',
];
async function company(): Promise<string> {
  const eik = EIKS[n]!;
  n += 1;
  const created = await register({
    kind: 'company',
    name: 'Иван Петров',
    email: `c${n}@example.test`,
    password: 'дълга-и-трудна-парола-2026',
    acceptTerms: 'on',
    legalName: `Фирма ${n} ЕООД`,
    eik,
    addressStreet: 'ул. „Витоша“ 1',
    addressCity: 'София',
    postalCode: '1000',
  });
  return created.organizationId;
}

const order = (organizationId: string, planCode: string, interval: 'MONTH' | 'YEAR') =>
  createOrder({ organizationId, actorId: masterId, planCode, interval, method: 'transfer' });
const active = (organizationId: string) =>
  prisma.subscription.findFirstOrThrow({ where: { organizationId, status: 'ACTIVE' } });

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  masterId = (
    await prisma.user.create({
      data: { email: 'm@example.test', name: 'Мастър', passwordHash: 'x', platformRole: 'MASTER' },
    })
  ).id;
  const supplier = await register({
    kind: 'company',
    name: 'Стефан Костадинов',
    email: 'supplier@example.test',
    password: 'дълга-и-трудна-парола-2026',
    acceptTerms: 'on',
    legalName: 'Карбон Стелт ЕООД',
    eik: '208725180',
    vatNumber: 'BG208725180',
    addressStreet: 'ул. „Самуил“ 3',
    addressCity: 'Бобов дол',
    postalCode: '2670',
  });
  await prisma.setting.upsert({
    where: { key: 'billing.supplierOrgId' },
    create: { key: 'billing.supplierOrgId', value: supplier.organizationId },
    update: { value: supplier.organizationId },
  });
  invalidateSettings();
});

after(async () => {
  await prisma.$disconnect();
});

test('№4: платени и старата, и новата поръчка → втората чака мастъра, платеният план остава', async () => {
  const orgId = await company();
  const old = await order(orgId, 'business', 'YEAR');
  const newer = await order(orgId, 'pro', 'MONTH');
  await activatePayment({ paymentId: old.paymentId, paidAt: new Date(Date.now() - DAY) });
  await assert.rejects(
    activatePayment({ paymentId: newer.paymentId, paidAt: new Date() }),
    (error: unknown) => error instanceof BillingError && error.code === 'needsReview',
  );
  const current = await active(orgId);
  assert.equal(current.planCode, 'business');
  assert.equal(current.interval, 'YEAR');
  assert.equal(
    (await prisma.payment.findUniqueOrThrow({ where: { id: newer.paymentId } })).status,
    'PENDING',
    'отказът не пипа поръчката',
  );
});

test('№5: удължаване, платено преди края, но потвърдено след него → от стария край', async () => {
  const orgId = await company();
  const first = await order(orgId, 'pro', 'MONTH');
  const start = new Date(Date.now() - 32 * DAY);
  await activatePayment({ paymentId: first.paymentId, paidAt: start, now: start });
  const before = await active(orgId);
  const renewal = await order(orgId, 'pro', 'MONTH');
  assert.equal(await expireSubscriptions(), 1);
  assert.equal((await active(orgId)).planCode, 'free');
  await activatePayment({
    paymentId: renewal.paymentId,
    paidAt: new Date(before.currentPeriodEnd.getTime() - 5 * DAY),
  });
  const renewed = await active(orgId);
  assert.equal(renewed.planCode, 'pro');
  assert.equal(renewed.currentPeriodStart.toISOString(), before.currentPeriodEnd.toISOString());

  // Платено СЛЕД края — от плащането, старият период не се брои.
  const lateOrg = await company();
  const a = await order(lateOrg, 'pro', 'MONTH');
  const old = new Date(Date.now() - 40 * DAY);
  await activatePayment({ paymentId: a.paymentId, paidAt: old, now: old });
  const b = await order(lateOrg, 'pro', 'MONTH');
  await expireSubscriptions();
  const paidAt = new Date();
  await activatePayment({ paymentId: b.paymentId, paidAt });
  assert.equal((await active(lateOrg)).currentPeriodStart.toISOString(), paidAt.toISOString());
});

test('№6: неизползваното включва и прихванатото от предишния план; писмото ги показва отделно', async () => {
  const orgId = await company();
  const pro = await order(orgId, 'pro', 'YEAR');
  await activatePayment({ paymentId: pro.paymentId, paidAt: new Date(Date.now() - 60_000) });
  const upgrade = await order(orgId, 'business', 'YEAR');
  assert.ok(upgrade.quote.creditCents > 0);
  const now = new Date();
  await activatePayment({ paymentId: upgrade.paymentId, paidAt: now });
  const unused = await prisma.$transaction((tx) => unusedPaid(tx, orgId, now));
  assert.equal(
    unused?.amountCents,
    34_800,
    '290,00 € + ДДС — целият период, а не само доплатеното',
  );
  assert.equal(unused?.paidCents, upgrade.quote.totalCents);
  assert.equal(unused?.creditedCents, 34_800 - upgrade.quote.totalCents);
  const mail = refundMail(
    {
      reason: 'legalRefused',
      organizationId: orgId,
      legalName: 'Фирма ЕООД',
      ...unused,
      paidAt: now.toISOString(),
      dueBy: null,
    },
    true,
    'https://x.test',
  );
  assert.match(mail.paragraphs.join('\n'), /ориентировъчно 348,00/);
  assert.match(mail.paragraphs.join('\n'), /и \d+,\d\d\s€, приспаднати от предишния план/);
});

test('№12: платен на 31-во и удължен → 28.02, 31.03, 30.04 (котвата е от началото на веригата)', async () => {
  const orgId = await company();
  const ends: string[] = [];
  const paidAt = new Date('2026-01-31T10:00:00Z');
  for (let i = 0; i < 3; i += 1) {
    const next = await order(orgId, 'pro', 'MONTH');
    await activatePayment({ paymentId: next.paymentId, paidAt, now: paidAt });
    ends.push(sofiaToday((await active(orgId)).currentPeriodEnd));
  }
  assert.deepEqual(ends, ['2026-02-28', '2026-03-31', '2026-04-30']);
});

test('№14: счупен запис не спира изтичането на останалите', async () => {
  // Първата по ред фирма хвърля при създаването на безплатния план (тригер вместо подменен модул).
  const rows = await prisma.subscription.findMany({
    where: { status: 'ACTIVE', currentPeriodEnd: { lt: new Date('2100-01-01T00:00:00Z') } },
    orderBy: { currentPeriodEnd: 'asc' },
  });
  assert.ok(rows.length >= 2);
  await prisma.$executeRawUnsafe(`
    CREATE FUNCTION test_expiry_fail() RETURNS trigger AS $$
    BEGIN
      IF NEW."organizationId" = '${rows[0]!.organizationId}' THEN RAISE EXCEPTION 'счупен запис'; END IF;
      RETURN NEW;
    END $$ LANGUAGE plpgsql`);
  await prisma.$executeRawUnsafe(`
    CREATE TRIGGER test_expiry_fail BEFORE INSERT ON "Subscription"
    FOR EACH ROW EXECUTE FUNCTION test_expiry_fail()`);
  try {
    assert.equal(await expireSubscriptions(new Date('2028-06-01T00:00:00Z')), rows.length - 1);
  } finally {
    await prisma.$executeRawUnsafe('DROP TRIGGER test_expiry_fail ON "Subscription"');
    await prisma.$executeRawUnsafe('DROP FUNCTION test_expiry_fail()');
  }
  assert.equal((await active(rows[0]!.organizationId)).id, rows[0]!.id, 'счупеният остава');
});

test('две поръчки на една фирма, платени едновременно: и двете приключват без грешка от базата', async () => {
  const orgId = await company();
  const first = await order(orgId, 'pro', 'MONTH');
  const second = await order(orgId, 'pro', 'MONTH');
  const paidAt = new Date();
  const results = await Promise.all(
    [first, second].map(({ paymentId }) => activatePayment({ paymentId, paidAt })),
  );
  assert.deepEqual(
    results.map((result) => result.activated),
    [true, true],
  );
  assert.equal(
    await prisma.subscription.count({ where: { organizationId: orgId, status: 'ACTIVE' } }),
    1,
  );
  const now = await active(orgId);
  assert.ok(now.currentPeriodEnd.getTime() - paidAt.getTime() > 55 * DAY, 'двата платени месеца');
});

test('превод, потвърден след като платеният период е минал, дава цял период от днес', async () => {
  const orgId = await company();
  const { paymentId } = await order(orgId, 'pro', 'MONTH');
  const now = new Date();
  await activatePayment({ paymentId, paidAt: new Date(now.getTime() - 50 * DAY), now });
  const current = await active(orgId);
  assert.equal(current.currentPeriodStart.toISOString(), now.toISOString());
  await expireSubscriptions();
  assert.equal((await active(orgId)).planCode, 'pro', 'не изтича веднага');
});
