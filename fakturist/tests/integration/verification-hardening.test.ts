import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';

process.env['VERIFICATION_REQUIRED'] = 'true';
prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { submitVerification } = await import('../../src/verification/submit.js');
const { decideVerification } = await import('../../src/verification/decide.js');
const { updateCompanyProfile } = await import('../../src/accounts/company-profile.js');
const { decideMandate } = await import('../../src/accounts/mandates.js');

/**
 * Предпусковият червен екип (Разбивача, 16.12.2026):
 * Н1 — наименованието се заключва от подаването на документите, не от одобрението: иначе мастърът одобрява
 *      име, което не е видял („ЕТ Малко“ → „Голяма Банка АД“, докато заявката чака);
 * Н2 — собственик „за проверка“ (или фирма със спор за собствеността) не потвърждава пълномощно: иначе
 *      забраната да издава пряко се заобикаля през кантора.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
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
  name: 'Иван Петров',
};
const code = (error: unknown) => (error as { code?: string; status?: number }).code;
const status = (error: unknown) => (error as { status?: number }).status;

async function profileInput(organizationId: string, legalName: string) {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: organizationId } });
  return {
    legalName,
    addressStreet: org.addressStreet,
    addressCity: org.addressCity,
    postalCode: org.postalCode,
    vatNumber: '',
    iban: '',
    bic: '',
    bankName: '',
    email: '',
    phone: '',
  };
}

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

test('Н1: докато документите се проверяват, собственикът не сменя наименованието; одобрява се подаденото', async () => {
  const reg = await register({
    ...base,
    kind: 'company',
    email: 'small@example.test',
    legalName: 'ЕТ Малко',
    eik: '131063188',
  });
  // Преди подаването — може (поправка на грешка при регистрацията).
  await updateCompanyProfile({
    organizationId: reg.organizationId,
    actor: { userId: reg.userId, master: false },
    input: await profileInput(reg.organizationId, 'ЕТ Малко - Иван Петров'),
  });
  const { requestId } = await submitVerification({
    organizationId: reg.organizationId,
    actorId: reg.userId,
    viaFirmId: null,
    mandateId: null,
    applicant: 'REPRESENTATIVE',
    representativeName: 'Иван Петров',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'deklaratsiya.png', buffer: PNG }],
  });
  await assert.rejects(
    updateCompanyProfile({
      organizationId: reg.organizationId,
      actor: { userId: reg.userId, master: false },
      input: await profileInput(reg.organizationId, 'Голяма Банка АД'),
    }),
    (error: unknown) => code(error) === 'nameLocked',
  );
  await decideVerification({ requestId, actorId: masterId, decision: 'approve' });
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: reg.organizationId } });
  assert.equal(org.verificationStatus, 'APPROVED');
  assert.equal(org.legalName, 'ЕТ Малко - Иван Петров');
});

test('Н2: собственик „за проверка“ и фирма със спор не потвърждават пълномощно; мастърът — може', async () => {
  const firm = await register({
    ...base,
    kind: 'accountant',
    email: 'firm@example.test',
    legalName: 'Кантора Баланс ООД',
    eik: '121604974',
  });
  const client = await register({
    ...base,
    kind: 'company',
    email: 'client@example.test',
    legalName: 'Клиент ЕООД',
    eik: '831641791',
  });
  await prisma.organization.updateMany({
    where: { id: { in: [firm.organizationId, client.organizationId] } },
    data: { verificationStatus: 'APPROVED', verifiedAt: new Date() },
  });
  const mandate = await prisma.clientMandate.create({
    data: {
      firmId: firm.organizationId,
      clientId: client.organizationId,
      documentRef: '1/2026',
      validFrom: new Date(),
      createdById: firm.userId,
    },
  });
  for (const flag of ['ownerReviewPendingAt', 'ownershipLockedAt'] as const) {
    await prisma.organization.update({
      where: { id: client.organizationId },
      data: { ownerReviewPendingAt: null, ownershipLockedAt: null, [flag]: new Date() },
    });
    await assert.rejects(
      decideMandate({
        mandateId: mandate.id,
        actorId: client.userId,
        decision: 'approve',
        clientOrgId: client.organizationId,
      }),
      (error: unknown) => status(error) === 409,
      flag,
    );
    assert.equal(
      (await prisma.clientMandate.findUniqueOrThrow({ where: { id: mandate.id } })).status,
      'PENDING',
    );
  }
  // Мастърът е проверил писменото пълномощно — неговото решение минава.
  await decideMandate({
    mandateId: mandate.id,
    actorId: masterId,
    decision: 'approve',
    clientOrgId: null,
  });
  assert.equal(
    (await prisma.clientMandate.findUniqueOrThrow({ where: { id: mandate.id } })).status,
    'ACTIVE',
  );
});
