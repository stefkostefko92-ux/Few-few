import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';

process.env['VERIFICATION_REQUIRED'] = 'true';
prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { hashPassword } = await import('../../src/auth/password.js');
const { recheckAccess } = await import('../../src/documents/recheck.js');
const { submitVerification } = await import('../../src/verification/submit.js');
const { decideVerification, releaseEik } = await import('../../src/verification/decide.js');
const { expireUnverified } = await import('../../src/verification/deadline.js');
const { purgeVerificationRecords } = await import('../../src/verification/lifecycle.js');
const { decideMandate } = await import('../../src/accounts/mandates.js');
const { revokeOwnership } = await import('../../src/accounts/ownership.js');
const { newOrganizationVerification } = await import('../../src/verification/status.js');

/**
 * SPEC 105–107 (собственикът, 28.11.2026: „изтриване след 30 дни + ръчно“; документите — 5 години след
 * изтриването): отказ → прекратяване и история по ЕИК; „Освободи ЕИК“; напомняне на 23-тия ден и изтриване на
 * 30-тия (само ако не е издавала); кантора — пълномощното от клиента; старите пътища до `verifiedAt` минават
 * през един преход.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const DAY = 24 * 3600 * 1000;
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
let masterId = '';
const base = {
  password: PASSWORD,
  acceptTerms: 'on' as const,
  addressStreet: 'ул. „Раковски“ 2',
  addressCity: 'Перник',
  postalCode: '2300',
};

async function company(email: string, eik: string, name = 'Тест ЕООД') {
  return register({ ...base, kind: 'company', name: 'Иван Петров', email, legalName: name, eik });
}
async function submit(organizationId: string, actorId: string) {
  return submitVerification({
    organizationId,
    actorId,
    viaFirmId: null,
    mandateId: null,
    applicant: 'REPRESENTATIVE',
    representativeName: 'Иван Петров',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'deklaratsiya.png', buffer: PNG }],
  });
}

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  masterId = (
    await prisma.user.create({
      data: {
        email: 'admin@example.test',
        name: 'Мастър',
        passwordHash: await hashPassword(PASSWORD),
        platformRole: 'MASTER',
      },
    })
  ).id;
});

after(async () => {
  await prisma.$disconnect();
});

test('„Откажи“: REJECTED, фирмата прекратена, отказът в историята по ЕИК, нова заявка — не', async () => {
  const reg = await company('reject@example.test', '131063188');
  const { requestId } = await submit(reg.organizationId, reg.userId);
  await assert.rejects(
    decideVerification({ requestId, actorId: masterId, decision: 'reject', note: 'кратко' }),
    (error: unknown) => (error as { code?: string }).code === 'note',
  );
  await decideVerification({
    requestId,
    actorId: masterId,
    decision: 'reject',
    note: 'Документът е за друга фирма, не за тази регистрация.',
    rejectReason: 'WRONG_COMPANY',
  });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: reg.organizationId } });
  assert.equal(org.verificationStatus, 'REJECTED');
  assert.ok(org.terminatedAt && org.purgeAfter);
  assert.deepEqual(
    (await prisma.verificationRejection.findMany()).map((r) => [r.eik, r.reason]),
    [['131063188', 'WRONG_COMPANY']],
  );
  assert.equal(await prisma.notification.count({ where: { kind: 'verification.rejected' } }), 1);
  await assert.rejects(submit(reg.organizationId, reg.userId));
});

test('„Освободи ЕИК“: непроверена, неиздавала → изтрита веднага, ЕИК свободен, заявките остават', async () => {
  const squatter = await company('squatter@example.test', '121604974', 'Чужда фирма АД');
  await submit(squatter.organizationId, squatter.userId);
  await assert.rejects(
    releaseEik({ organizationId: squatter.organizationId, actorId: masterId, note: 'х' }),
  );
  await releaseEik({
    organizationId: squatter.organizationId,
    actorId: masterId,
    note: 'Истинската фирма ни писа с документ от регистъра.',
  });
  const gone = await prisma.organization.findUniqueOrThrow({
    where: { id: squatter.organizationId },
  });
  assert.ok(gone.deletedAt, 'изтрита (надгробие)');
  assert.equal(gone.eik, null);
  // Заявката и файлът остават (5 години след изтриването) — доказателство.
  assert.equal(
    await prisma.verificationRequest.count({ where: { organizationId: squatter.organizationId } }),
    1,
  );
  const real = await company('real@example.test', '121604974', 'Чужда фирма АД');
  assert.ok(real.organizationId);
  // Срокът от политиката: 5 години след изтриването — тогава и заявките.
  const later = new Date(Date.now() + 5 * 366 * DAY);
  const purged = await purgeVerificationRecords(later);
  assert.ok(purged.requests >= 1);
  assert.equal(
    await prisma.verificationRequest.count({ where: { organizationId: squatter.organizationId } }),
    0,
  );
});

test('срокът: напомняне на 23-тия ден, изтриване на 30-тия — само без издадени документи', async () => {
  const idle = await company('idle@example.test', '831641791', 'Бездейна ООД');
  const busy = await company('busy@example.test', '175074752', 'Заета ООД');
  const old = new Date(Date.now() - 24 * DAY);
  await prisma.organization.updateMany({
    where: { id: { in: [idle.organizationId, busy.organizationId] } },
    data: { verificationRequiredSince: old },
  });
  const first = await expireUnverified();
  assert.equal(first.reminded, 2);
  assert.equal(first.expired, 0);
  assert.equal(await prisma.notification.count({ where: { kind: 'verification.reminder' } }), 2);
  // Повторен проход — без второ напомняне.
  assert.equal((await expireUnverified()).reminded, 0);
  // „Заета“ е издавала (напр. била е проверена и после проверката е отнета) — не се трие.
  await prisma.proforma.create({
    data: {
      organizationId: busy.organizationId,
      number: 'ПФ-0000000001',
      issueDate: new Date(),
      currency: 'EUR',
      input: {},
      buyerName: 'Купувач ООД',
      taxExclusiveCents: 100n,
      vatCents: 20n,
      payableCents: 120n,
      createdById: busy.userId,
    },
  });
  const expiredAt = new Date(Date.now() - 31 * DAY);
  await prisma.organization.updateMany({
    where: { id: { in: [idle.organizationId, busy.organizationId] } },
    data: { verificationRequiredSince: expiredAt },
  });
  const second = await expireUnverified();
  assert.ok(second.expired >= 1);
  const idleOrg = await prisma.organization.findUniqueOrThrow({
    where: { id: idle.organizationId },
  });
  assert.ok(idleOrg.deletedAt, 'бездейната е изтрита');
  assert.equal(idleOrg.eik, null, 'ЕИК е свободен');
  assert.equal(await prisma.notification.count({ where: { kind: 'verification.expired' } }), 1);
});

test('кантора: пълномощното от клиента → одобрение → клиентът APPROVED и пълномощното ACTIVE; непроверена кантора не издава за клиента', async () => {
  const firm = await register({
    ...base,
    kind: 'accountant',
    name: 'Мария Колева',
    email: 'firm@example.test',
    legalName: 'Счетоводна кантора Баланс ООД',
    eik: '100007914',
  });
  const client = await prisma.organization.create({
    data: {
      kind: 'COMPANY',
      legalName: 'Клиент ЕООД',
      eik: '100015836',
      addressStreet: 'ул. 1',
      addressCity: 'София',
      postalCode: '1000',
      createdByFirmId: firm.organizationId,
      ...newOrganizationVerification(),
    },
  });
  const mandate = await prisma.clientMandate.create({
    data: {
      firmId: firm.organizationId,
      clientId: client.id,
      documentRef: '1/2026',
      validFrom: new Date(),
      createdById: firm.userId,
    },
  });
  const { requestId } = await submitVerification({
    organizationId: client.id,
    actorId: firm.userId,
    viaFirmId: firm.organizationId,
    mandateId: mandate.id,
    applicant: 'FIRM',
    representativeName: 'Петър Клиентов',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'palnomoshtno.png', buffer: PNG }],
  });
  await decideVerification({ requestId, actorId: masterId, decision: 'approve' });
  assert.equal(
    (await prisma.organization.findUniqueOrThrow({ where: { id: client.id } })).verificationStatus,
    'APPROVED',
  );
  assert.equal(
    (await prisma.clientMandate.findUniqueOrThrow({ where: { id: mandate.id } })).status,
    'ACTIVE',
  );
  // Кантората още не е проверена — не издава и за клиента.
  const access = {
    organizationId: client.id,
    role: 'ACCOUNTANT' as const,
    viaFirmId: firm.organizationId,
    mandateId: mandate.id,
  };
  await assert.rejects(
    prisma.$transaction((tx) => recheckAccess(tx, access, firm.userId)),
    (error: unknown) => (error as Error).message === 'unverified',
  );
  await prisma.organization.update({
    where: { id: firm.organizationId },
    data: { verificationStatus: 'APPROVED' },
  });
  await prisma.$transaction((tx) => recheckAccess(tx, access, firm.userId));
});

test('старите пътища до verifiedAt: пълномощно от мастъра → APPROVED; „Отнеми собствеността“ → REQUIRED', async () => {
  const firm = await prisma.organization.findFirstOrThrow({ where: { eik: '100007914' } });
  const client = await prisma.organization.create({
    data: {
      kind: 'COMPANY',
      legalName: 'Друг клиент ЕООД',
      eik: '130460283',
      addressStreet: 'ул. 2',
      addressCity: 'София',
      postalCode: '1000',
      createdByFirmId: firm.id,
      ...newOrganizationVerification(),
    },
  });
  const mandate = await prisma.clientMandate.create({
    data: { firmId: firm.id, clientId: client.id, documentRef: '2/2026', validFrom: new Date() },
  });
  await decideMandate({
    mandateId: mandate.id,
    actorId: masterId,
    decision: 'approve',
    clientOrgId: null,
  });
  const approved = await prisma.organization.findUniqueOrThrow({ where: { id: client.id } });
  assert.equal(approved.verificationStatus, 'APPROVED');
  assert.ok(approved.verifiedAt);

  const owned = await company('owned@example.test', '100023758', 'Собствена ЕООД');
  await prisma.organization.update({
    where: { id: owned.organizationId },
    data: { verificationStatus: 'APPROVED', verifiedAt: new Date() },
  });
  await revokeOwnership({
    organizationId: owned.organizationId,
    actorId: masterId,
    reason: 'disputed',
  });
  const revoked = await prisma.organization.findUniqueOrThrow({
    where: { id: owned.organizationId },
  });
  assert.equal(revoked.verificationStatus, 'REQUIRED');
  assert.equal(revoked.verifiedAt, null);
});
