import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp } from './http.js';

process.env['VERIFICATION_REQUIRED'] = 'true';
prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { hashPassword } = await import('../../src/auth/password.js');
const { createServer } = await import('../../src/server.js');
const { submitVerification } = await import('../../src/verification/submit.js');
const { decideVerification, releaseEik, revokeVerification } =
  await import('../../src/verification/decide.js');
const { expireUnverified } = await import('../../src/verification/deadline.js');
const { composeVerificationMail } = await import('../../src/mail/verification-mail.js');
const { composeMasterMail } = await import('../../src/mail/master-mail.js');
const { runMaintenance } = await import('../../src/maintenance.js');
const { newOrganizationVerification } = await import('../../src/verification/status.js');
const { DAY } = await import('../../src/time.js');

/** Одит 3 (22.12.2026), №3, 8, 9, 13, 14, 15 и 22: сроковете, решенията и писмата на проверката. */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const NOTE = 'Документът е за друга фирма, не за тази.';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
/** Валиден ЕИК по пореден номер (контролната цифра — по наредбата). */
function eik(n: number): string {
  const base = String(10_000_000 + n);
  const sum = (weight: number) =>
    [...base].reduce((total, digit, i) => total + Number(digit) * (i + weight), 0) % 11;
  const check = sum(1) === 10 ? sum(3) % 10 : sum(1);
  return `${base}${check}`;
}
let next = 100;
const company = (email: string, kind: 'company' | 'accountant' = 'company') =>
  register({
    kind,
    name: 'Иван Петров',
    email,
    password: PASSWORD,
    acceptTerms: 'on',
    legalName: `Фирма ${email.split('@')[0]} ЕООД`,
    eik: eik(next++),
    addressStreet: 'ул. „Раковски“ 2',
    addressCity: 'Перник',
    postalCode: '2300',
  });
const submit = (organizationId: string, actorId: string, fileName = 'deklaratsiya.png') =>
  submitVerification({
    organizationId,
    actorId,
    viaFirmId: null,
    mandateId: null,
    applicant: 'REPRESENTATIVE',
    representativeName: 'Иван Петров',
    signing: 'HANDWRITTEN',
    files: [{ originalName: fileName, buffer: PNG }],
  });
const since = (id: string, days: number) =>
  prisma.organization.update({
    where: { id },
    data: { verificationRequiredSince: new Date(Date.now() - days * DAY) },
  });
const mails = (kind: string) =>
  prisma.notification.findMany({ where: { kind }, orderBy: { createdAt: 'asc' } });
const organization = (id: string) => prisma.organization.findUniqueOrThrow({ where: { id } });
let masterId = '';

/** Платена година: 100 от 365 дни са минали; 120,00 € платени. */
async function paidYear(organizationId: string): Promise<void> {
  await prisma.subscription.updateMany({
    where: { organizationId },
    data: { status: 'CANCELLED' },
  });
  const start = new Date(Date.now() - 100 * DAY);
  const subscription = await prisma.subscription.create({
    data: {
      organizationId,
      planCode: 'business',
      interval: 'YEAR',
      currentPeriodStart: start,
      currentPeriodEnd: new Date(start.getTime() + 365 * DAY),
      provider: 'REVOLUT',
    },
  });
  await prisma.payment.create({
    data: {
      organizationId,
      subscriptionId: subscription.id,
      planCode: 'business',
      interval: 'YEAR',
      amountCents: 12_000,
      netCents: 10_000,
      vatCents: 2_000,
      reference: `FKT-${organizationId.slice(-8)}`,
      provider: 'REVOLUT',
      status: 'COMPLETED',
      paidAt: start,
    },
  });
}
/** Клиент, създаден от кантора, без собственик. */
async function clientOf(firmId: string) {
  const client = await prisma.organization.create({
    data: {
      kind: 'COMPANY',
      legalName: `Клиент ${next} ЕООД`,
      eik: eik(next++),
      addressStreet: 'ул. 1',
      addressCity: 'София',
      postalCode: '1000',
      createdByFirmId: firmId,
      ...newOrganizationVerification(),
    },
  });
  await prisma.clientMandate.create({
    data: { firmId, clientId: client.id, documentRef: '1/2026', validFrom: new Date() },
  });
  return client;
}

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
});
beforeEach(async () => {
  await prisma.notification.deleteMany({});
  // Фирмите от предишните тестове не участват в сроковете.
  await prisma.organization.updateMany({ data: { ownershipLockedAt: new Date() } });
  masterId = (
    await prisma.user.upsert({
      where: { email: 'admin@example.test' },
      update: {},
      create: {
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

test('№3: платила фирма — отказ и изтекъл срок дават точно едно писмо с неизползваното', async () => {
  const rejected = await company('paid-reject@example.test');
  await paidYear(rejected.organizationId);
  const { requestId } = await submit(rejected.organizationId, rejected.userId);
  await decideVerification({
    requestId,
    actorId: masterId,
    decision: 'reject',
    note: NOTE,
    rejectReason: 'WRONG_COMPANY',
  });
  const [first, ...rest] = await mails('master.refund');
  assert.equal(rest.length, 0);
  const payload = first!.payload as { amountCents: number; paidCents: number };
  // 265 от 365 дни × 120,00 €, надолу до цент (мигове по-малко от 265 дни).
  assert.ok(payload.amountCents >= 8711 && payload.amountCents <= 8712, `${payload.amountCents}`);
  assert.equal(payload.paidCents, 12_000);
  const mail = await composeMasterMail('master.refund', 'admin@example.test', first!.payload);
  assert.match(mail.text, /проверката ѝ не мина/);
  assert.doesNotMatch(mail.text, /без да приеме новата версия/);
  // „Освободи ЕИК“ след отказа не праща второ.
  await releaseEik({ organizationId: rejected.organizationId, actorId: masterId, note: NOTE });
  assert.equal((await mails('master.refund')).length, 1);

  await prisma.notification.deleteMany({});
  const expired = await company('paid-expire@example.test');
  await paidYear(expired.organizationId);
  await since(expired.organizationId, 31);
  assert.equal((await expireUnverified()).expired, 1);
  assert.equal((await mails('master.refund')).length, 1, 'остава и след изтриването');
  const entry = await prisma.auditLog.findFirstOrThrow({
    where: { action: 'verification.expired', organizationId: expired.organizationId },
  });
  assert.ok((entry.details as { refundCents: number }).refundCents > 8700);

  // Безплатна фирма — без писмо.
  await prisma.notification.deleteMany({});
  const free = await company('free-expire@example.test');
  await since(free.organizationId, 31);
  assert.equal((await expireUnverified()).expired, 1);
  assert.equal((await mails('master.refund')).length, 0);
});

test('№8: „Отнеми проверката“ на фирма отпреди проверката — образецът се изтегля', async () => {
  const old = await company('exempt@example.test');
  await prisma.organization.update({
    where: { id: old.organizationId },
    data: { verificationStatus: 'EXEMPT', verificationCode: null },
  });
  await revokeVerification({ organizationId: old.organizationId, actorId: masterId, note: NOTE });
  const { verificationCode } = await organization(old.organizationId);
  assert.match(verificationCode ?? '', /^FKT-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  const http = await startHttp(createServer);
  try {
    const session = await http.login('exempt@example.test', PASSWORD);
    const file = await http.get(
      session,
      `/app/o/${old.organizationId}/proverka/obrazets/deklaratsiya.pdf`,
    );
    assert.equal(file.status, 200);
  } finally {
    await http.close();
  }
});

test('№9: собственик „за проверка“ — писмото казва какво още чака, издаването остава спряно', async () => {
  const owner = await company('review@example.test');
  await prisma.organization.update({
    where: { id: owner.organizationId },
    data: { ownerReviewPendingAt: new Date() },
  });
  const { requestId } = await submit(owner.organizationId, owner.userId);
  await decideVerification({ requestId, actorId: masterId, decision: 'approve' });
  assert.ok((await organization(owner.organizationId)).ownerReviewPendingAt, 'флагът остава');
  const [notice] = await mails('verification.approved');
  const bg = await composeVerificationMail(notice!.kind, notice!.toEmail, notice!.payload);
  assert.match(bg.text, /остава още една проверка/);
  assert.doesNotMatch(bg.text, /вече може да издава/);
  await prisma.user.update({ where: { id: owner.userId }, data: { locale: 'en' } });
  const en = await composeVerificationMail(notice!.kind, notice!.toEmail, notice!.payload);
  assert.match(en.text, /one more check remains/);
  // Обикновеният случай (и писмо, записано преди промяната) — както досега.
  const plain = await composeVerificationMail('verification.approved', 'x@example.test', {
    legalName: 'Х',
    organizationId: owner.organizationId,
  });
  assert.match(plain.text, /вече може да издава/);
});

test('писмата за заявка на кантора водят до нейната страница за клиента, не до фирмата', async () => {
  const firm = await company('firmlink@example.test', 'accountant');
  const client = await clientOf(firm.organizationId);
  const mandate = await prisma.clientMandate.findFirstOrThrow({ where: { clientId: client.id } });
  const { requestId } = await submitVerification({
    organizationId: client.id,
    actorId: firm.userId,
    viaFirmId: firm.organizationId,
    mandateId: mandate.id,
    applicant: 'PROXY',
    representativeName: 'Иван Петров Иванов',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'palnomoshtno.png', buffer: PNG }],
  });
  await decideVerification({
    requestId,
    actorId: masterId,
    decision: 'needsMore',
    note: 'Липсва подпис',
  });
  const page = new RegExp(`/app/o/${firm.organizationId}/klienti/${client.id}/palnomoshtno`);
  for (const kind of ['verification.received', 'verification.needsMore']) {
    const mail = (await mails(kind)).find((m) => m.toEmail === 'firmlink@example.test');
    assert.ok(mail, kind);
    const { text } = await composeVerificationMail(mail.kind, mail.toEmail, mail.payload);
    assert.match(text, page, kind);
    assert.doesNotMatch(text, new RegExp(`/app/o/${client.id}/proverka`), kind);
  }
});

test('№13: клиент на кантора без собственик — напомнянето и изтриването стигат до кантората', async () => {
  const firm = await company('firm13@example.test', 'accountant');
  await prisma.organization.update({
    where: { id: firm.organizationId },
    data: { verificationStatus: 'APPROVED' },
  });
  const client = await clientOf(firm.organizationId);
  await since(client.id, 24);
  await expireUnverified();
  const [reminder] = await mails('verification.reminder');
  assert.equal(reminder?.toEmail, 'firm13@example.test');
  const text = (await composeVerificationMail(reminder!.kind, reminder!.toEmail, reminder!.payload))
    .text;
  assert.match(text, new RegExp(`/app/o/${firm.organizationId}/klienti/${client.id}/palnomoshtno`));
  await since(client.id, 31);
  await expireUnverified();
  assert.ok((await organization(client.id)).deletedAt);
  const [expired] = await mails('verification.expired');
  assert.equal(expired?.toEmail, 'firm13@example.test');
  assert.match(
    (await composeVerificationMail(expired!.kind, expired!.toEmail, expired!.payload)).text,
    /klienti\/nov/,
  );
});

test('№13: оттеглено пълномощно — кантората не получава писма за чуждата вече фирма', async () => {
  const firm = await company('firm13b@example.test', 'accountant');
  const client = await clientOf(firm.organizationId);
  await prisma.clientMandate.updateMany({
    where: { clientId: client.id },
    data: { status: 'REVOKED' },
  });
  await since(client.id, 24);
  await expireUnverified();
  assert.equal((await mails('verification.reminder')).length, 0);
});

test('№14: издавала фирма (кантора с клиент) — напомняне без заплаха за изтриване', async () => {
  const firm = await company('firm14@example.test', 'accountant');
  const client = await clientOf(firm.organizationId);
  await prisma.organization.update({
    where: { id: client.id },
    data: { ownershipLockedAt: new Date() },
  });
  await since(firm.organizationId, 24);
  await expireUnverified();
  const [reminder] = await mails('verification.reminder');
  const mail = await composeVerificationMail(reminder!.kind, reminder!.toEmail, reminder!.payload);
  assert.match(mail.text, /не изтриваме фирмата/);
  assert.doesNotMatch(mail.text + mail.subject, /ще я изтрием| до \d/);
  await since(firm.organizationId, 31);
  assert.equal((await expireUnverified()).expired, 0);
  assert.equal((await organization(firm.organizationId)).terminatedAt, null);
});

test('№14 и 22: над 200 фирми наведнъж, а паднала фирма не спира останалите', async () => {
  const day24 = new Date(Date.now() - 24 * DAY);
  await prisma.organization.createMany({
    data: Array.from({ length: 205 }, (_, i) => ({
      kind: 'COMPANY' as const,
      legalName: `Масова ${i}`,
      eik: eik(5000 + i),
      addressStreet: 'ул. 1',
      addressCity: 'София',
      postalCode: '1000',
      ...newOrganizationVerification(),
      verificationRequiredSince: day24,
    })),
  });
  const broken = await prisma.organization.findFirstOrThrow({
    where: { legalName: { startsWith: 'Масова' } },
    orderBy: { id: 'asc' },
  });
  await prisma.$executeRawUnsafe(
    `CREATE FUNCTION test_broken() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'повредена'; END $$ LANGUAGE plpgsql`,
  );
  await prisma.$executeRawUnsafe(
    `CREATE TRIGGER test_broken BEFORE UPDATE ON "Organization" FOR EACH ROW WHEN (OLD."id" = '${broken.id}') EXECUTE FUNCTION test_broken()`,
  );
  try {
    assert.equal((await expireUnverified()).reminded, 204);
  } finally {
    await prisma.$executeRawUnsafe('DROP TRIGGER test_broken ON "Organization"');
    await prisma.$executeRawUnsafe('DROP FUNCTION test_broken()');
  }
  assert.equal((await expireUnverified()).reminded, 1, 'следващият проход опитва пак');
});

test('№22: паднала стъпка от почистването не спира следващите', async () => {
  const ran: string[] = [];
  const { failed, results } = await runMaintenance(new Date(), {
    first: async () => ran.push('first'),
    second: async () => {
      throw new Error('базата прекъсна');
    },
    third: async () => ran.push('third'),
  });
  assert.deepEqual(ran, ['first', 'third']);
  assert.deepEqual(failed, ['second']);
  assert.deepEqual(Object.keys(results), ['first', 'third']);
  assert.deepEqual((await runMaintenance()).failed, []);
});

test('№15: кантората вижда само своите заявки, не бележките и файловете на собственика', async () => {
  const firm = await company('firm15@example.test', 'accountant');
  const client = await clientOf(firm.organizationId);
  const mandate = await prisma.clientMandate.findFirstOrThrow({ where: { clientId: client.id } });
  const mine = await submitVerification({
    organizationId: client.id,
    actorId: firm.userId,
    viaFirmId: firm.organizationId,
    mandateId: mandate.id,
    applicant: 'FIRM',
    representativeName: 'Петър Клиентов',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'ot-kantorata.png', buffer: PNG }],
  });
  await decideVerification({
    requestId: mine.requestId,
    actorId: masterId,
    decision: 'needsMore',
    note: 'Бележка към кантората, качете наново.',
  });
  const owner = await company('owner15@example.test');
  const own = await submit(client.id, owner.userId, 'delo-sreshtu-kantorata.png');
  await decideVerification({
    requestId: own.requestId,
    actorId: masterId,
    decision: 'needsMore',
    note: 'Поверителна бележка към собственика.',
  });
  const http = await startHttp(createServer);
  try {
    const session = await http.login('firm15@example.test', PASSWORD);
    const page = await http.get(
      session,
      `/app/o/${firm.organizationId}/klienti/${client.id}/palnomoshtno`,
    );
    const html = await page.text();
    assert.match(html, /Бележка към кантората/);
    assert.match(html, /ot-kantorata/);
    assert.doesNotMatch(html, /Поверителна бележка|delo-sreshtu/);
  } finally {
    await http.close();
  }
});
