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
const { submitVerification } = await import('../../src/verification/submit.js');
const { decideVerification } = await import('../../src/verification/decide.js');
const { revokeOwnership } = await import('../../src/accounts/ownership.js');

/**
 * SPEC 102–104 (Кодаджията, 28.11.2026): когато фирмата смени статуса си по друг път („Отнеми
 * собствеността“, прехвърляне, пълномощно от мастъра), отворената заявка се затваря — старите документи не
 * могат да я одобрят, а новият собственик може да подаде. Дневната квота на профила важи и при подавания
 * едновременно за няколко фирми.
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
  kind: 'company' as const,
  name: 'Иван Петров',
};

const submit = (organizationId: string, actorId: string) =>
  submitVerification({
    organizationId,
    actorId,
    viaFirmId: null,
    mandateId: null,
    applicant: 'REPRESENTATIVE',
    representativeName: 'Иван Петров',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'deklaratsiya.png', buffer: PNG }],
  });
const code = (error: unknown) => (error as { code?: string }).code;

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

test('„Отнеми собствеността“ при отворена заявка: заявката се затваря, одобрението ѝ — не, новото подаване — да', async () => {
  const reg = await register({
    ...base,
    email: 'disputed@example.test',
    legalName: 'Спорна ЕООД',
    eik: '131063188',
  });
  const { requestId } = await submit(reg.organizationId, reg.userId);
  await revokeOwnership({
    organizationId: reg.organizationId,
    actorId: masterId,
    reason: 'disputed',
  });
  const closed = await prisma.verificationRequest.findUniqueOrThrow({ where: { id: requestId } });
  assert.equal(closed.status, 'CLOSED');
  assert.ok(closed.decidedAt);
  await assert.rejects(
    decideVerification({ requestId, actorId: masterId, decision: 'approve' }),
    (error: unknown) => code(error) === 'state',
  );
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: reg.organizationId } });
  assert.equal(org.verificationStatus, 'REQUIRED');
  // Истинският собственик (нов профил) подава наново.
  const rightful = await prisma.user.create({
    data: { email: 'rightful@example.test', name: 'Мария Иванова', passwordHash: 'x' },
  });
  const again = await submit(reg.organizationId, rightful.id);
  assert.notEqual(again.requestId, requestId);
});

test('решение по заявка на фирма, която вече не чака проверка — отказано', async () => {
  const reg = await register({
    ...base,
    email: 'drift@example.test',
    legalName: 'Разминаване ЕООД',
    eik: '121604974',
  });
  const { requestId } = await submit(reg.organizationId, reg.userId);
  // Състояние, до което кодът не стига, но решението не бива да му вярва.
  await prisma.organization.update({
    where: { id: reg.organizationId },
    data: { verificationStatus: 'REQUIRED' },
  });
  await assert.rejects(
    decideVerification({ requestId, actorId: masterId, decision: 'approve' }),
    (error: unknown) => code(error) === 'state',
  );
  assert.equal(
    (await prisma.verificationRequest.findUniqueOrThrow({ where: { id: requestId } })).status,
    'SUBMITTED',
  );
});

test('квотата на профила (10 за денонощие) — и при едновременни подавания за няколко фирми', async () => {
  const user = await prisma.user.create({
    data: { email: 'many@example.test', name: 'Много Фирми', passwordHash: 'x' },
  });
  const [first, second] = await Promise.all([
    register({ ...base, email: 'm1@example.test', legalName: 'Първа ЕООД', eik: '831641791' }),
    register({ ...base, email: 'm2@example.test', legalName: 'Втора ЕООД', eik: '175074752' }),
  ]);
  // Девет подавания днес (по стара заявка на първата фирма).
  await prisma.verificationRequest.createMany({
    data: Array.from({ length: 9 }, () => ({
      organizationId: first.organizationId,
      submittedById: user.id,
      applicant: 'REPRESENTATIVE' as const,
      representativeName: 'Иван Петров',
      signing: 'HANDWRITTEN' as const,
      status: 'NEEDS_MORE' as const,
    })),
  });
  const results = await Promise.allSettled([
    submit(first.organizationId, user.id),
    submit(second.organizationId, user.id),
  ]);
  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const quota = results.filter((r) => r.status === 'rejected' && code(r.reason) === 'quota');
  assert.equal(fulfilled.length, 1, 'само едното подаване минава');
  assert.equal(quota.length, 1);
  assert.equal(await prisma.verificationRequest.count({ where: { submittedById: user.id } }), 10);
});
