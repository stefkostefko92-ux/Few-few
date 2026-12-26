import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { hashPassword } = await import('../../src/auth/password.js');
const { createServer } = await import('../../src/server.js');
const { updateCompanyProfile, changeCompanyEik } =
  await import('../../src/accounts/company-profile.js');
const { sellerOf } = await import('../../src/documents/issue-parts.js');
const { issueDocument } = await import('../../src/documents/issue.js');
const { documentPdf } = await import('../../src/documents/render.js');
const { DOWNLOAD_SELECT } = await import('../../src/routes/app-shared.js');
const { verifyOrganizationChain } = await import('../../src/ledger/verify-org.js');
const { cancelTermination, requestTermination, TerminationError } =
  await import('../../src/accounts/termination.js');
const { masterHandover } = await import('../../src/accounts/handover-master.js');
const { closeAccount } = await import('../../src/accounts/close.js');
const { inviteMember, MemberError } = await import('../../src/accounts/members.js');
const { decryptMemberInviteToken, encryptTotpSecret } = await import('../../src/auth/keys.js');
const { effectiveRole } = await import('../../src/auth/roles.js');
const { generateTotpSecret, totpCodeAt, totpStep } = await import('../../src/auth/totp.js');
const { DAY } = await import('../../src/time.js');
const { domestic } = await import('../fixtures/einvoice-samples.js');

/** Одит 3 (22.12.2026), №5, 7, 10, 11, 12, 16, 17, 18 и 19: профилите, пълномощните и поканите. */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const secret = generateTotpSecret();
let http: HttpClient;
let masterId = '';

function eik(n: number): string {
  const base = String(10_000_000 + n);
  const sum = (weight: number) =>
    [...base].reduce((total, digit, i) => total + Number(digit) * (i + weight), 0) % 11;
  const check = sum(1) === 10 ? sum(3) % 10 : sum(1);
  return `${base}${check}`;
}
let next = 700;
async function company(email: string, kind: 'company' | 'accountant' = 'company') {
  const id = eik(next++);
  const created = await register({
    kind,
    name: 'Иван Петров',
    email,
    password: PASSWORD,
    acceptTerms: 'on',
    legalName: `Фирма ${email.split('@')[0]} ЕООД`,
    eik: id,
    vatNumber: `BG${id}`,
    addressStreet: 'ул. „Раковски“ 2',
    addressCity: 'Перник',
    postalCode: '2300',
    iban: 'BG80BNBG96611020345678',
  });
  return { ...created, eik: id, email };
}
const organization = (id: string) => prisma.organization.findUniqueOrThrow({ where: { id } });
async function masterCode(): Promise<string> {
  await prisma.user.update({ where: { id: masterId }, data: { totpLastStep: null } });
  return totpCodeAt(secret, totpStep(Math.floor(Date.now() / 1000)));
}
async function member(organizationId: string, email: string, role: 'ADMIN' | 'VIEWER') {
  const user = await prisma.user.create({
    data: { email, name: 'Мария Колева', passwordHash: await hashPassword(PASSWORD) },
  });
  await prisma.membership.create({ data: { userId: user.id, organizationId, role } });
  return user;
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
        totpEnabledAt: new Date(),
      },
    })
  ).id;
  await prisma.user.update({
    where: { id: masterId },
    data: { totpSecretEnc: encryptTotpSecret(secret, masterId) },
  });
  http = await startHttp(createServer);
});
after(async () => {
  await http.close();
  await prisma.$disconnect();
});

test('№5: смяна на ЕИК и махнат ДДС номер — е-адресът на продавача следва номера', async () => {
  const org = await company('eaddress@example.test');
  const newEik = eik(next++);
  await changeCompanyEik({
    organizationId: org.organizationId,
    actorId: masterId,
    code: await masterCode(),
    reason: 'Сгрешена цифра при регистрацията',
    eik: newEik,
  });
  const changed = sellerOf(await organization(org.organizationId));
  assert.equal(changed.vatId, `BG${newEik}`);
  assert.deepEqual(changed.electronicAddress, { scheme: '9926', value: `BG${newEik}` });
  const profile = {
    legalName: 'Фирма ЕООД',
    addressStreet: 'ул. „Раковски“ 2',
    addressCity: 'Перник',
    postalCode: '2300',
    iban: '',
    bic: '',
    bankName: '',
    email: '',
    phone: '',
  };
  const actor = { userId: org.userId, master: false };
  const update = (vatNumber: string) =>
    updateCompanyProfile({
      organizationId: org.organizationId,
      actor,
      input: { ...profile, vatNumber },
    });
  await update('');
  assert.equal(sellerOf(await organization(org.organizationId)).electronicAddress, undefined);
  await update(`BG${newEik}`);
  assert.deepEqual(sellerOf(await organization(org.organizationId)).electronicAddress, {
    scheme: '9926',
    value: `BG${newEik}`,
  });
});

test('№7: отказана проверка — собственикът не отменя прекратяването, мастърът я връща за документи', async () => {
  const org = await company('rejected@example.test');
  await prisma.organization.update({
    where: { id: org.organizationId },
    data: {
      verificationStatus: 'REJECTED',
      terminatedAt: new Date(),
      purgeAfter: new Date(Date.now() + 30 * DAY),
    },
  });
  await assert.rejects(
    cancelTermination({
      organizationId: org.organizationId,
      actor: { userId: org.userId, master: false },
      password: PASSWORD,
    }),
    (error: unknown) => error instanceof TerminationError && error.code === 'rejected',
  );
  const session = await http.login(org.email, PASSWORD);
  const page = await http.post(session, `/app/o/${org.organizationId}/prekratyavane/otmeni`, {
    password: PASSWORD,
  });
  assert.equal(page.status, 400);
  assert.match(await page.text(), /Проверката на фирмата е отказана/);
  await cancelTermination({
    organizationId: org.organizationId,
    actor: { userId: masterId, master: true },
    code: await masterCode(),
  });
  const back = await organization(org.organizationId);
  assert.equal(back.terminatedAt, null);
  assert.equal(back.verificationStatus, 'REQUIRED');
  assert.ok(back.verificationRequiredSince!.getTime() > Date.now() - DAY, 'нов срок');
});

test('№10: мастърът предава на кантора със заварено бъдещо или изтекло пълномощно — достъпът е веднага', async () => {
  const firm = await company('firm10@example.test', 'accountant');
  for (const [name, validFrom, validTo] of [
    ['future', new Date(Date.now() + 60 * DAY), null],
    ['expired', new Date(Date.now() - 60 * DAY), new Date(Date.now() - 30 * DAY)],
  ] as const) {
    const org = await company(`${name}10@example.test`);
    await prisma.clientMandate.create({
      data: {
        firmId: firm.organizationId,
        clientId: org.organizationId,
        status: 'ACTIVE',
        documentRef: '1/2026',
        validFrom,
        validTo,
      },
    });
    await masterHandover({
      organizationId: org.organizationId,
      actorId: masterId,
      code: await masterCode(),
      reason: 'Договор за счетоводно обслужване',
      target: { kind: 'firm', eik: firm.eik, firmDeclared: true },
    });
    const [memberships, mandates] = await Promise.all([
      prisma.membership.findMany({ where: { userId: firm.userId } }),
      prisma.clientMandate.findMany({ where: { clientId: org.organizationId } }),
    ]);
    assert.deepEqual(
      effectiveRole(org.organizationId, memberships, mandates),
      { role: 'ACCOUNTANT', viaFirmId: firm.organizationId },
      name,
    );
  }
});

test('№11: прекратена фирма с още един член не спира закриването на профила', async () => {
  const org = await company('close@example.test');
  await member(org.organizationId, 'close-member@example.test', 'ADMIN');
  const close = () => closeAccount({ userId: org.userId, password: PASSWORD });
  await assert.rejects(close(), (e: unknown) => (e as { code?: string }).code === 'transferFirst');
  await requestTermination({
    organizationId: org.organizationId,
    actor: { userId: org.userId, master: false },
    password: PASSWORD,
  });
  await close();
  assert.ok((await prisma.user.findUniqueOrThrow({ where: { id: org.userId } })).disabledAt);
});

const hasPdfToText = (() => {
  try {
    execFileSync('pdftotext', ['-v'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

test('№12: ново пълномощно не сменя номера в PDF-а на издадените; веригата е цяла', async () => {
  const firm = await company('firm12@example.test', 'accountant');
  const org = await company('client12@example.test');
  const mandate = await prisma.clientMandate.create({
    data: {
      firmId: firm.organizationId,
      clientId: org.organizationId,
      status: 'ACTIVE',
      documentRef: 'СТАРО 1/2026',
      validFrom: new Date(Date.now() - DAY),
    },
  });
  const series = await prisma.documentSeries.findFirstOrThrow({
    where: { organizationId: org.organizationId },
  });
  const { number: _n, seller: _s, ...rest } = domestic;
  const issue = () =>
    issueDocument(
      {
        organizationId: org.organizationId,
        role: 'ACCOUNTANT',
        viaFirmId: firm.organizationId,
        mandateId: mandate.id,
      },
      firm.userId,
      { ...rest, seriesId: series.id },
    );
  const old = await issue();
  await prisma.clientMandate.update({
    where: { id: mandate.id },
    data: { documentRef: 'НОВО 2/2026' },
  });
  const fresh = await issue();
  const load = (id: string) =>
    prisma.document.findUniqueOrThrow({ where: { id }, select: DOWNLOAD_SELECT });
  assert.equal((await load(old.id)).mandateRef, 'СТАРО 1/2026');
  assert.equal((await load(fresh.id)).mandateRef, 'НОВО 2/2026');
  assert.deepEqual(await verifyOrganizationChain(org.organizationId), { count: 2, problem: null });
  if (hasPdfToText) {
    const text = execFileSync('pdftotext', ['-layout', '-', '-'], {
      input: await documentPdf(await load(old.id)),
      encoding: 'utf8',
    });
    assert.match(text, /СТАРО 1\/2026/);
    assert.doesNotMatch(text, /НОВО 2\/2026/);
  }
});

const clientForm = (id: string, extra: Record<string, string> = {}) => ({
  legalName: 'Нов клиент ЕООД',
  eik: id,
  vatNumber: '',
  addressStreet: 'ул. „Раковски“ 2',
  addressCity: 'Перник',
  postalCode: '2300',
  iban: '',
  documentRef: '7/2026',
  validFrom: '2026-12-01',
  ownerEmail: '',
  processorDeclaration: 'on',
  ...extra,
});

test('№16 и 19: невъзможна дата, двоен клик и собственият ЕИК — съобщение, не 500', async () => {
  const firm = await company('firm16@example.test', 'accountant');
  const session: Session = await http.login(firm.email, PASSWORD);
  const path = `/app/o/${firm.organizationId}/klienti/nov`;
  for (const validFrom of ['2026-13-45', '2026-02-31', 'утре']) {
    const response = await http.post(session, path, clientForm(eik(next++), { validFrom }));
    assert.equal(response.status, 400, validFrom);
    assert.match(await response.text(), /Въведете съществуваща дата/);
  }
  const own = await http.post(session, path, clientForm(firm.eik));
  assert.equal(own.status, 400);
  assert.match(await own.text(), /ЕИК на вашата кантора/);
  assert.equal(await prisma.clientMandate.count({ where: { firmId: firm.organizationId } }), 0);
  const clicked = clientForm(eik(next++));
  const responses = await Promise.all([1, 2, 3, 4].map(() => http.post(session, path, clicked)));
  const statuses = responses.map((r) => r.status);
  assert.ok(statuses.includes(303), String(statuses));
  assert.ok(
    statuses.every((status) => status === 303 || status === 400),
    String(statuses),
  );
  for (const response of responses.filter((r) => r.status === 400)) {
    assert.match(await response.text(), /току-що беше добавена/);
  }
  assert.equal(await prisma.clientMandate.count({ where: { firmId: firm.organizationId } }), 1);
});

test('№17 и 18: пълен план — новата покана към същия имейл замества старата; приемането казва защо', async () => {
  const org = await company('seats@example.test');
  const plan = await prisma.subscription.findFirstOrThrow({
    where: { organizationId: org.organizationId, status: 'ACTIVE' },
  });
  await prisma.plan.update({ where: { code: plan.planCode }, data: { maxUsers: 2 } });
  const invite = (email: string) =>
    inviteMember({
      organizationId: org.organizationId,
      actor: { userId: org.userId, role: 'OWNER' },
      email,
      role: 'VIEWER',
    });
  await invite('kanen@example.test');
  const { inviteId } = await invite('kanen@example.test');
  const isLimit = (error: unknown) => error instanceof MemberError && error.code === 'limit';
  await assert.rejects(invite('drug@example.test'), isLimit);
  const open = await prisma.memberInvite.findMany({
    where: { organizationId: org.organizationId, revokedAt: null },
  });
  assert.deepEqual(
    open.map((row) => row.id),
    [inviteId],
  );
  // Мястото се заема преди приемането: поканеният вече има профил, полета във формата няма.
  const other = await company('zaeto@example.test');
  await prisma.membership.create({
    data: { userId: other.userId, organizationId: org.organizationId, role: 'VIEWER' },
  });
  await prisma.user.create({
    data: {
      email: 'kanen@example.test',
      name: 'Канен Човек',
      passwordHash: await hashPassword(PASSWORD),
    },
  });
  const notice = await prisma.notification.findFirstOrThrow({
    where: { kind: 'member.invite', payload: { path: ['inviteId'], equals: inviteId } },
  });
  const token = decryptMemberInviteToken(
    (notice.payload as { tokenEnc: string }).tokenEnc,
    inviteId,
  );
  const session = await http.login('kanen@example.test', PASSWORD).catch(() => null);
  assert.ok(session, 'вход на поканения');
  const response = await http.post(session, `/chlen/${token}`, {});
  assert.equal(response.status, 400);
  assert.match(await response.text(), /няма свободно място/);
});
