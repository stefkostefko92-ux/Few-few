import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';

prepareTestDatabase();
const { prisma } = await import('../../src/db.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { purgeVerificationRecords } = await import('../../src/verification/lifecycle.js');
const { purgeLegalRecords } = await import('../../src/legal/retention.js');
const { setLegalHold } = await import('../../src/legal/hold.js');
const { purgeExpiredPayments } = await import('../../src/billing/retention.js');
const { audit } = await import('../../src/audit.js');

/**
 * Сроковете от политиката с изпълнител (Правният Разбирач, 16.12.2026):
 * - задържане при започнало производство: докато е зададено, заявките за проверка, одитът и приетите условия на
 *   изтрита фирма не се трият по 5-годишния срок; махнато — трият се;
 * - плащанията за план: 10 години от 1 януари на годината след плащането — после без връзката с човека (кой е
 *   поръчал, кой е потвърдил); сумата и фактурата остават (счетоводството на фирмата и нашата верига).
 */
const DAY = 24 * 3600 * 1000;
let masterId = '';

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  masterId = (
    await prisma.user.create({
      data: {
        email: 'admin@example.test',
        name: 'Мастър',
        passwordHash: 'x',
        platformRole: 'MASTER',
      },
    })
  ).id;
});

after(async () => {
  await prisma.$disconnect();
});

async function deletedOrg(eik: string) {
  const org = await prisma.organization.create({
    data: {
      kind: 'COMPANY',
      legalName: `Изтрита ${eik}`,
      addressStreet: 'ул. 1',
      addressCity: 'София',
      postalCode: '1000',
      verificationStatus: 'REJECTED',
      deletedAt: new Date('2026-01-10T00:00:00Z'),
    },
  });
  await prisma.verificationRequest.create({
    data: {
      organizationId: org.id,
      applicant: 'REPRESENTATIVE',
      representativeName: 'Иван Петров',
      signing: 'HANDWRITTEN',
      status: 'REJECTED',
    },
  });
  await prisma.$transaction((tx) =>
    audit(tx, {
      actorId: null,
      organizationId: org.id,
      action: 'verification.reject',
      targetType: 'Organization',
      targetId: org.id,
    }),
  );
  return org.id;
}

test('задържането спира 5-годишното триене; махнато — триенето тръгва', async () => {
  const held = await deletedOrg('A');
  const free = await deletedOrg('B');
  await setLegalHold({
    organizationId: held,
    actorId: masterId,
    on: true,
    note: 'Сигнал до прокуратурата за фалшива регистрация, преписка 123/2026.',
  });
  await assert.rejects(
    setLegalHold({ organizationId: free, actorId: masterId, on: true, note: 'х' }),
  );
  const later = new Date('2031-06-01T00:00:00Z');
  await purgeVerificationRecords(later);
  await purgeLegalRecords(later);
  const count = (organizationId: string) =>
    Promise.all([
      prisma.verificationRequest.count({ where: { organizationId } }),
      prisma.auditLog.count({ where: { organizationId, action: 'verification.reject' } }),
    ]);
  assert.deepEqual(await count(held), [1, 1], 'задържаната остава');
  assert.deepEqual(await count(free), [0, 0], 'другата е изтрита по срока');
  await setLegalHold({
    organizationId: held,
    actorId: masterId,
    on: false,
    note: 'Производството е приключило.',
  });
  await purgeVerificationRecords(later);
  await purgeLegalRecords(later);
  assert.deepEqual(await count(held), [0, 0]);
});

test('плащанията: след 10 години от 1 януари на следващата година — без кой е поръчал и потвърдил', async () => {
  const org = await prisma.organization.create({
    data: {
      kind: 'COMPANY',
      legalName: 'Платила ЕООД',
      addressStreet: 'ул. 2',
      addressCity: 'София',
      postalCode: '1000',
      verificationStatus: 'EXEMPT',
    },
  });
  const payment = (reference: string, paidAt: Date) =>
    prisma.payment.create({
      data: {
        organizationId: org.id,
        amountCents: 1079,
        netCents: 899,
        vatCents: 180,
        reference,
        provider: 'MANUAL',
        status: 'COMPLETED',
        paidAt,
        createdById: masterId,
        confirmedById: masterId,
      },
    });
  const old = await payment('FKT-OLD-2026', new Date('2026-12-30T10:00:00Z'));
  const recent = await payment('FKT-NEW-2027', new Date('2027-01-05T10:00:00Z'));
  // 31.12.2036 — още в срока (10 години от 01.01.2027).
  assert.equal((await purgeExpiredPayments(new Date('2036-12-31T12:00:00Z'))).payments, 0);
  const result = await purgeExpiredPayments(new Date('2037-01-01T12:00:00Z'));
  assert.equal(result.payments, 1);
  const after1 = await prisma.payment.findUniqueOrThrow({ where: { id: old.id } });
  assert.equal(after1.createdById, null);
  assert.equal(after1.confirmedById, null);
  assert.equal(after1.amountCents, 1079, 'сумата остава');
  const after2 = await prisma.payment.findUniqueOrThrow({ where: { id: recent.id } });
  assert.equal(after2.createdById, masterId);
  assert.ok(new Date('2037-01-01').getTime() - after2.paidAt!.getTime() < 11 * 365 * DAY);
});
