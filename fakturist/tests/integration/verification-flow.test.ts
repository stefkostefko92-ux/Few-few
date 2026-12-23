import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';

// Проверката е включена само в тестовете ѝ (харнесът я изключва за другите).
process.env['VERIFICATION_REQUIRED'] = 'true';
prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { generateTotpSecret, totpCodeAt, totpStep } = await import('../../src/auth/totp.js');
const { encryptTotpSecret } = await import('../../src/auth/keys.js');
const { hashPassword } = await import('../../src/auth/password.js');
const { recheckAccess } = await import('../../src/documents/recheck.js');
const { updateCompanyProfile } = await import('../../src/accounts/company-profile.js');
const { createOrder } = await import('../../src/billing/orders.js');
const { submitVerification } = await import('../../src/verification/submit.js');
const { invalidateSettings } = await import('../../src/admin/settings.js');

/**
 * SPEC 100–105 (собственикът, 28.11.2026: „регистрацията не трябва да е свободна“): нова фирма е REQUIRED и
 * не издава по никой път; собственикът качва документ (КЕП или скан) → SUBMITTED; мастърът вижда
 * сигналите, изтегля файла (одит) и решава — „Поискай още“ → нова заявка → „Одобри“ → издава.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const fixture = (name: string) =>
  readFileSync(new URL(`../fixtures/verification/${name}`, import.meta.url));
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
let http: HttpClient;
let owner: Session;
let masterId = '';
let masterSecret = '';
let orgId = '';
let ownerId = '';

const base = {
  password: PASSWORD,
  acceptTerms: 'on' as const,
  addressStreet: 'ул. „Раковски“ 2',
  addressCity: 'Перник',
  postalCode: '2300',
};

async function masterSession(): Promise<Session> {
  await prisma.user.update({ where: { id: masterId }, data: { totpLastStep: null } });
  const first = await http.post(null, '/vhod', { email: 'admin@example.test', password: PASSWORD });
  const cookie = first.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const form = await (await fetch(`${http.origin}/vhod/kod`, { headers: { cookie } })).text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(form)?.[1] ?? '';
  const verified = await http.post({ cookie, csrf }, '/vhod/kod', {
    code: totpCodeAt(masterSecret, totpStep(Math.floor(Date.now() / 1000))),
  });
  const fresh = verified.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] ?? '')
    .filter((c) => c.startsWith('fakturist_sid='))
    .join('; ');
  const page = await (await http.get({ cookie: fresh, csrf: '' }, '/admin')).text();
  const token = /name="_csrf" value="([^"]+)"/.exec(page)?.[1] ?? '';
  assert.ok(token);
  return { cookie: fresh, csrf: token };
}

function upload(
  session: Session,
  path: string,
  fields: Record<string, string>,
  files: Array<{ name: string; type: string; content: Buffer }>,
) {
  const form = new FormData();
  form.append('_csrf', session.csrf);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  for (const file of files)
    form.append('files', new Blob([file.content], { type: file.type }), file.name);
  return fetch(`${http.origin}${path}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie: session.cookie },
    body: form,
  });
}

const ownerAccess = () => ({
  organizationId: orgId,
  role: 'OWNER' as const,
  viaFirmId: null,
  mandateId: null,
});
const canIssueNow = () =>
  prisma
    .$transaction((tx) => recheckAccess(tx, ownerAccess(), ownerId))
    .then(
      () => true,
      (error: unknown) => {
        assert.equal((error as Error).message, 'unverified');
        return false;
      },
    );

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  masterSecret = generateTotpSecret();
  masterId = (
    await prisma.user.create({
      data: {
        email: 'admin@example.test',
        name: 'Собственик',
        passwordHash: await hashPassword(PASSWORD),
        platformRole: 'MASTER',
      },
    })
  ).id;
  await prisma.user.update({
    where: { id: masterId },
    data: { totpSecretEnc: encryptTotpSecret(masterSecret, masterId), totpEnabledAt: new Date() },
  });
  // Организацията на плановете (регистрирана преди 3.0) — EXEMPT.
  const supplier = await register({
    ...base,
    kind: 'company',
    name: 'Доставчик',
    email: 'supplier@example.test',
    legalName: 'Карбон Стелт ЕДПК',
    eik: '208725180',
  });
  await prisma.organization.update({
    where: { id: supplier.organizationId },
    data: { verificationStatus: 'EXEMPT' },
  });
  await prisma.setting.upsert({
    where: { key: 'billing.supplierOrgId' },
    create: { key: 'billing.supplierOrgId', value: supplier.organizationId },
    update: { value: supplier.organizationId },
  });
  invalidateSettings();
  const reg = await register({
    ...base,
    kind: 'company',
    name: 'Иван Петров',
    email: 'owner@example.test',
    legalName: 'Пекарна Зора ЕООД',
    eik: '131063188',
  });
  orgId = reg.organizationId;
  ownerId = reg.userId;
  http = await startHttp(createServer);
  owner = await http.login('owner@example.test', PASSWORD);
});

after(async () => {
  await http.close();
  await prisma.$disconnect();
});

test('нова регистрация: REQUIRED, код на проверката, не издава по никой път', async () => {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  assert.equal(org.verificationStatus, 'REQUIRED');
  assert.match(org.verificationCode ?? '', /^FKT-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  assert.equal(await canIssueNow(), false);
  // Формата за документ води към проверката; планът — отказ.
  const form = await http.get(owner, `/app/o/${orgId}/nov`);
  assert.equal(form.status, 303);
  assert.equal(form.headers.get('location'), `/app/o/${orgId}/proverka`);
  await assert.rejects(
    createOrder({
      organizationId: orgId,
      actorId: ownerId,
      planCode: 'pro',
      interval: 'MONTH',
      method: 'transfer',
    }),
    (error: unknown) => (error as { code?: string }).code === 'unverified',
  );
  // Страницата казва какво да направи и дава образците с кода.
  const page = await (await http.get(owner, `/app/o/${orgId}/proverka`)).text();
  assert.match(page, /Чака документи/);
  assert.match(page, new RegExp(org.verificationCode!));
  const template = await http.get(owner, `/app/o/${orgId}/proverka/obrazets/deklaratsiya.pdf`);
  assert.equal(template.status, 200);
  const pdf = Buffer.from(await template.arrayBuffer());
  assert.ok(pdf.toString('latin1').includes(org.verificationCode!), 'кодът е в метаданните');
});

test('качване: без декларация, без файл, с JavaScript — отказ; КЕП PDF + снимка → SUBMITTED', async () => {
  const path = `/app/o/${orgId}/proverka`;
  const fields = { applicant: 'REPRESENTATIVE', representative: 'Иван Петров', signing: 'QES' };
  const signed = {
    name: 'deklaratsiya.pdf',
    type: 'application/pdf',
    content: fixture('signed-rsa.pdf'),
  };
  const noDecl = await upload(owner, path, fields, [signed]);
  assert.equal(noDecl.status, 400);
  const kept = await noDecl.text();
  assert.match(kept, /Потвърдете декларацията/);
  assert.match(kept, /name="representative" value="Иван Петров"/, 'въведеното е запазено');
  const evil = Buffer.from(
    '%PDF-1.7\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF\n',
    'latin1',
  );
  const js = await upload(owner, path, { ...fields, declaration: 'on' }, [
    { name: 'x.pdf', type: 'application/pdf', content: evil },
  ]);
  assert.match(await js.text(), /активно съдържание/);
  const html = await upload(owner, path, { ...fields, declaration: 'on' }, [
    { name: 'x.pdf', type: 'application/pdf', content: Buffer.from('<html><script>') },
  ]);
  assert.match(await html.text(), /Приемаме само PDF, JPG и PNG/);
  const ok = await upload(owner, path, { ...fields, declaration: 'on' }, [
    signed,
    { name: '../../скан<script>.png', type: 'image/png', content: PNG },
  ]);
  assert.match(ok.headers.get('location') ?? '', /izprateno=1/);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  assert.equal(org.verificationStatus, 'SUBMITTED');
  const request = await prisma.verificationRequest.findFirstOrThrow({
    where: { organizationId: orgId },
    include: { files: { orderBy: { position: 'asc' } } },
  });
  assert.equal(request.files.length, 2);
  const [pdf, png] = request.files;
  // Шифровано в базата; името — чисто; сигналите — без ЕГН.
  assert.ok(!Buffer.from(pdf!.content!).includes(Buffer.from('/ByteRange')));
  assert.equal(png!.fileName, 'скан script.png');
  assert.doesNotMatch(JSON.stringify(pdf!.signature), /PNOBG-\d|0000000000/);
  assert.equal(pdf!.codeFound, false, 'тестовият PDF е без кода на проверката');
  // Писмата: до подаващия и до мастъра.
  const kinds = (
    await prisma.notification.findMany({
      where: { kind: { in: ['master.verification', 'verification.received'] } },
      select: { kind: true },
    })
  )
    .map((n) => n.kind)
    .sort();
  assert.deepEqual(kinds, ['master.verification', 'verification.received']);
  // Втора заявка, докато първата се проверява — отказ.
  const again = await upload(owner, path, { ...fields, declaration: 'on' }, [signed]);
  assert.equal(again.status, 400);
  assert.match(await again.text(), /Сега не може да се подаде/);
  assert.equal(await canIssueNow(), false);
});

test('мастърът: опашката, картата със сигналите, изтегляне в одита; „Поискай още“ → нова заявка → „Одобри“', async () => {
  const master = await masterSession();
  const queue = await (await http.get(master, '/admin/proverki')).text();
  assert.match(queue, /Пекарна Зора ЕООД/);
  const request = await prisma.verificationRequest.findFirstOrThrow({
    where: { organizationId: orgId },
    include: { files: { orderBy: { position: 'asc' } } },
  });
  const card = await (await http.get(master, `/admin/proverki/${request.id}`)).text();
  assert.match(card, /Иван Тестов Петров/);
  assert.match(card, /самоподписан/);
  assert.match(card, /кодът на проверката липсва/);
  const file = await http.get(master, `/admin/proverki/${request.id}/fail/${request.files[0]!.id}`);
  assert.equal(file.status, 200);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.match(file.headers.get('content-disposition') ?? '', /^attachment; filename="proverka-/);
  assert.equal(file.headers.get('cache-control'), 'no-store');
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), fixture('signed-rsa.pdf'));
  assert.equal(
    await prisma.auditLog.count({ where: { action: 'verification.file.downloaded' } }),
    1,
  );
  // Собственикът не вижда панела и файла.
  assert.equal((await http.get(owner, `/admin/proverki/${request.id}`)).status, 404);

  const short = await http.post(master, `/admin/proverki/${request.id}/reshenie`, {
    decision: 'needsMore',
    note: 'кратко',
  });
  assert.match(short.headers.get('location') ?? '', /greshka=note/);
  const more = await http.post(master, `/admin/proverki/${request.id}/reshenie`, {
    decision: 'needsMore',
    note: 'Подпишете декларацията от образеца — с кода на проверката.',
  });
  assert.match(more.headers.get('location') ?? '', /gotovo=needsMore/);
  assert.equal(
    (await prisma.organization.findUniqueOrThrow({ where: { id: orgId } })).verificationStatus,
    'REQUIRED',
  );
  // Остарял раздел: „Одобри“ по старата заявка — не минава.
  const stale = await http.post(master, `/admin/proverki/${request.id}/reshenie`, {
    decision: 'approve',
  });
  assert.match(stale.headers.get('location') ?? '', /greshka=state/);

  const second = await submitVerification({
    organizationId: orgId,
    actorId: ownerId,
    viaFirmId: null,
    mandateId: null,
    applicant: 'PROXY',
    representativeName: 'Иван Петров',
    signing: 'HANDWRITTEN',
    files: [{ originalName: 'palnomoshtno.png', buffer: PNG }],
  });
  const approve = await http.post(master, `/admin/proverki/${second.requestId}/reshenie`, {
    decision: 'approve',
  });
  assert.match(approve.headers.get('location') ?? '', /gotovo=approve/);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  assert.equal(org.verificationStatus, 'APPROVED');
  assert.ok(org.verifiedAt, 'verifiedAt — шкафчето и Peppol го четат');
  assert.equal(await canIssueNow(), true);
  const form = await http.get(owner, `/app/o/${orgId}/nov`);
  assert.equal(form.status, 200);
});

test('проверена фирма: наименованието — само от мастъра; собственик „за проверка“ не издава пряко', async () => {
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  const input = {
    legalName: 'Голяма Банка АД',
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
  await assert.rejects(
    updateCompanyProfile({
      organizationId: orgId,
      actor: { userId: ownerId, master: false },
      input,
    }),
    (error: unknown) => (error as { code?: string }).code === 'nameLocked',
  );
  await prisma.organization.update({
    where: { id: orgId },
    data: { ownerReviewPendingAt: new Date() },
  });
  assert.equal(await canIssueNow(), false);
  await prisma.organization.update({ where: { id: orgId }, data: { ownerReviewPendingAt: null } });
  assert.equal(await canIssueNow(), true);
});

test('„Отнеми проверката“ с 2FA: APPROVED → REQUIRED, писмо до собственика', async () => {
  const master = await masterSession();
  const bad = await http.post(master, `/admin/firmi/${orgId}/proverka/otnemi`, {
    note: 'Сигнал от получател за фалшива фактура.',
    code: '000000',
  });
  assert.match(bad.headers.get('location') ?? '', /greshka=verification\.code/);
  await prisma.user.update({ where: { id: masterId }, data: { totpLastStep: null } });
  const ok = await http.post(master, `/admin/firmi/${orgId}/proverka/otnemi`, {
    note: 'Сигнал от получател за фалшива фактура.',
    code: totpCodeAt(masterSecret, totpStep(Math.floor(Date.now() / 1000))),
  });
  assert.match(ok.headers.get('location') ?? '', /proverkaFirma=otnemi/);
  const org = await prisma.organization.findUniqueOrThrow({ where: { id: orgId } });
  assert.equal(org.verificationStatus, 'REQUIRED');
  assert.equal(org.verifiedAt, null);
  assert.equal(await canIssueNow(), false);
  assert.equal(await prisma.notification.count({ where: { kind: 'verification.revoked' } }), 1);
});
