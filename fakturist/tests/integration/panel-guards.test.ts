import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { after, before, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient, type Session } from './http.js';

prepareTestDatabase();
delete process.env['SMTP_HOST'];
process.env['REGISTRATION_OPEN'] = 'true';
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const { generateTotpSecret, totpCodeAt, totpStep } = await import('../../src/auth/totp.js');
const { encryptTotpSecret } = await import('../../src/auth/keys.js');
const { hashPassword } = await import('../../src/auth/password.js');
const { listResource, resourceBySlug } = await import('../../src/admin/registry.js');
const { safeBack } = await import('../../src/http/view.js');

/**
 * Одитът на панела, API и витрината (22.12.2026): гол код вместо причина, загубено въведено, действия върху
 * закрита фирма, страниране без втори ключ, грешка на клиента като 500, изгубен адрес след вход.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
let http: HttpClient;
let master: Session;
let owner: Session;
let masterId = '';
let masterSecret = '';
let companyId = '';
let ownerId = '';
let firmId = '';

const base = {
  password: PASSWORD,
  acceptTerms: 'on' as const,
  addressStreet: 'ул. „Раковски“ 2',
  addressCity: 'Перник',
  postalCode: '2300',
};

async function code(): Promise<string> {
  await prisma.user.update({ where: { id: masterId }, data: { totpLastStep: null } });
  return totpCodeAt(masterSecret, totpStep(Math.floor(Date.now() / 1000)));
}

async function masterSession(): Promise<Session> {
  const first = await http.post(null, '/vhod', { email: 'admin@example.test', password: PASSWORD });
  const cookie = first.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const form = await (await fetch(`${http.origin}/vhod/kod`, { headers: { cookie } })).text();
  const csrf = /name="_csrf" value="([^"]+)"/.exec(form)?.[1] ?? '';
  const verified = await http.post({ cookie, csrf }, '/vhod/kod', { code: await code() });
  const fresh = verified.headers
    .getSetCookie()
    .map((c) => c.split(';')[0] ?? '')
    .filter((c) => c.startsWith('fakturist_sid='))
    .join('; ');
  const page = await (await http.get({ cookie: fresh, csrf: '' }, '/admin')).text();
  const token = /name="_csrf" value="([^"]+)"/.exec(page)?.[1] ?? '';
  assert.ok(token, 'CSRF токен в панела');
  return { cookie: fresh, csrf: token };
}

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
        emailVerifiedAt: new Date(),
        platformRole: 'MASTER',
      },
    })
  ).id;
  await prisma.user.update({
    where: { id: masterId },
    data: { totpSecretEnc: encryptTotpSecret(masterSecret, masterId), totpEnabledAt: new Date() },
  });
  const company = await register({
    ...base,
    kind: 'company',
    name: 'Ива Петрова',
    email: 'owner@example.test',
    legalName: 'Пекарна Зора ЕООД',
    eik: '131063188',
  });
  companyId = company.organizationId;
  ownerId = company.userId;
  firmId = (
    await register({
      ...base,
      kind: 'accountant',
      name: 'Цвета Колева',
      email: 'firm@example.test',
      legalName: 'Кантора ООД',
      eik: '121604974',
    })
  ).organizationId;
  http = await startHttp(createServer);
  master = await masterSession();
  owner = await http.login('owner@example.test', PASSWORD);
});

after(async () => {
  await http.close();
  await prisma.$disconnect();
});

const location = (res: Response) => res.headers.get('location') ?? '';

test('закрита фирма: „Потвърди фирмата“ и пълномощното не минават — изтрита, прекратена, отказана', async () => {
  const states = [
    { deletedAt: new Date() },
    { terminatedAt: new Date() },
    { verificationStatus: 'REJECTED' as const },
  ];
  for (const [index, state] of states.entries()) {
    const org = await prisma.organization.create({
      data: {
        kind: 'COMPANY',
        legalName: `Закрита ${index}`,
        addressStreet: 'ул. 1',
        addressCity: 'София',
        postalCode: '1000',
        verificationStatus: 'REQUIRED',
        ownerReviewPendingAt: new Date(),
        ...state,
      },
    });
    const mandate = await prisma.clientMandate.create({
      data: {
        firmId,
        clientId: org.id,
        status: 'PENDING',
        documentRef: 'П-1',
        validFrom: new Date(),
      },
    });
    const before = await prisma.organization.findUniqueOrThrow({ where: { id: org.id } });
    const confirm = await http.post(master, `/admin/firmi/${org.id}/potvardi`, {});
    assert.equal(location(confirm), `/admin/r/organizations/${org.id}?greshka=closed`);
    const approve = await http.post(master, `/admin/palnomoshtni/${mandate.id}/potvardi`, {});
    assert.equal(location(approve), `/admin/r/mandates/${mandate.id}?greshka=closed`);
    const after = await prisma.organization.findUniqueOrThrow({ where: { id: org.id } });
    assert.equal(after.verificationStatus, before.verificationStatus);
    assert.equal(after.verifiedAt, null);
    assert.equal(
      (await prisma.clientMandate.findUniqueOrThrow({ where: { id: mandate.id } })).status,
      'PENDING',
    );
    const card = await (
      await http.get(master, `/admin/r/organizations/${org.id}?greshka=closed`)
    ).text();
    assert.match(card, /изтрита, прекратена или отказана/);
  }
});

test('второ решение по пълномощно и датата на превода връщат на картата с причина, не гол код', async () => {
  const mandate = await prisma.clientMandate.create({
    data: {
      firmId,
      clientId: companyId,
      status: 'REVOKED',
      documentRef: 'П-2',
      validFrom: new Date(),
    },
  });
  const again = await http.post(master, `/admin/palnomoshtni/${mandate.id}/potvardi`, {});
  assert.equal(again.status, 303);
  assert.equal(location(again), `/admin/r/mandates/${mandate.id}?greshka=mandateDecided`);
  const payment = await prisma.payment.create({
    data: {
      organizationId: companyId,
      amountCents: 1800,
      netCents: 1500,
      vatCents: 300,
      provider: 'MANUAL',
      planCode: 'pro',
    },
  });
  const future = await http.post(master, `/admin/plashtaniya/${payment.id}/potvardi`, {
    paidOn: '2099-01-01',
  });
  assert.equal(location(future), `/admin/r/payments/${payment.id}?proverka=paidOn`);
  const card = await (await http.get(master, location(future))).text();
  assert.match(card, /Датата на плащането не е приета/);
  await prisma.clientMandate.delete({ where: { id: mandate.id } });
});

test('прехвърляне на прекратена фирма: причината е на картата, не 404', async () => {
  const org = await prisma.organization.create({
    data: {
      kind: 'COMPANY',
      legalName: 'Прекратена ЕООД',
      addressStreet: 'ул. 1',
      addressCity: 'София',
      postalCode: '1000',
      terminatedAt: new Date(),
    },
  });
  const res = await http.post(master, `/admin/firmi/${org.id}/prehvarli`, {
    email: 'new@example.test',
    representationChecked: 'on',
  });
  assert.equal(location(res), `/admin/r/organizations/${org.id}?greshka=terminated`);
  assert.match(
    await (await http.get(master, location(res))).text(),
    /Договорът с фирмата е прекратен/,
  );
});

test('настройки: невалидна стойност → формата с името ѝ и всичко въведено; празно число не става 0', async () => {
  for (const bad of ['abc', '']) {
    const res = await http.post(master, '/admin/nastroyki', {
      'issue.deadlineDays': bad,
      'issue.profile': 'peppol',
      'documents.signature': 'Моят подпис',
      'invites.firmDailyLimit': '7',
    });
    const html = await res.text();
    assert.equal(res.status, 400);
    assert.match(html, /<form/, 'страницата, не гол код');
    assert.match(html, /value="Моят подпис"/);
    assert.match(html, /name="issue\.deadlineDays"[^>]*aria-invalid="true"/);
    assert.equal(await prisma.setting.count({ where: { key: 'documents.signature' } }), 0);
  }
});

test('обявление: невъзможна дата → формата с текста, без писма; неуспешните не изчерпват тавана', async () => {
  const before = await prisma.notification.count();
  for (const effectiveOn of ['2027-13-45', '2027-02-31', '2027-02-31', '2027-02-31', 'x', 'y']) {
    const res = await http.post(master, '/admin/saobshteniya', {
      kind: 'legal',
      subject: 'Промяна в условията',
      body: 'Дълъг текст на обявлението.',
      effectiveOn,
      confirm: 'on',
      code: '000000',
    });
    const html = await res.text();
    assert.equal(res.status, 400, effectiveOn);
    assert.match(html, /Дълъг текст на обявлението\./, 'въведеното остава');
  }
  assert.equal(await prisma.notification.count(), before);
  assert.equal(await prisma.announcement.count(), 0);
});

test('страниране: 130 реда с еднакъв час излизат точно по веднъж; огромна страница и номер — без 500', async () => {
  const createdAt = new Date('2026-12-01T10:00:00Z');
  await prisma.notification.createMany({
    data: Array.from({ length: 130 }, (_, i) => ({
      kind: 'announcement',
      toEmail: `p${i}@example.test`,
      payload: {},
      createdAt,
    })),
  });
  const resource = resourceBySlug('notifications');
  assert.ok(resource);
  const ids: unknown[] = [];
  for (const page of [1, 2, 3, 4]) {
    ids.push(...(await listResource(resource, '', page)).rows.map((row) => row['id']));
  }
  assert.equal(ids.length, await prisma.notification.count());
  assert.equal(new Set(ids).size, ids.length);
  for (const p of ['1e30', 'Infinity', '-5', '999999']) {
    assert.equal((await http.get(master, `/admin/r/notifications?p=${p}`)).status, 200, p);
  }
  assert.equal((await http.get(master, '/admin/r/audit/9999999999999999999')).status, 404);
});

test('отворена карта на фирма влиза в нейния одит', async () => {
  await http.get(master, `/admin/r/organizations/${companyId}`);
  const viewed = await prisma.auditLog.findFirstOrThrow({
    where: { action: 'admin.viewed', targetId: companyId },
    orderBy: { id: 'desc' },
  });
  assert.equal(viewed.organizationId, companyId);
});

test('къса бележка не изразходва еднократния код: същият код минава с поправената', async () => {
  const once = await code();
  const path = `/admin/firmi/${companyId}/zadarzhane/vkl`;
  const short = await http.post(master, path, { note: 'къса', code: once });
  assert.match(location(short), /greshka=hold\.note/);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: masterId } });
  assert.equal(user.totpLastStep, null, 'кодът не е изразходван');
  const revoke = await http.post(master, `/admin/firmi/${companyId}/proverka/otnemi`, {
    note: ' ',
    code: once,
  });
  assert.match(location(revoke), /greshka=verification\.note/);
  assert.equal(
    (await prisma.user.findUniqueOrThrow({ where: { id: masterId } })).totpLastStep,
    null,
  );
});

test('API ключове: 50 оттеглени не скриват действащия', async () => {
  const key = (name: string, revokedAt: Date | null, i: number) => ({
    organizationId: companyId,
    name,
    prefix: `fk_${i}`,
    keyHash: `hash-${i}`,
    scopes: ['read'],
    createdById: ownerId,
    revokedAt,
  });
  await prisma.apiKey.createMany({
    data: [
      key('Действащ ключ', null, 999),
      ...Array.from({ length: 50 }, (_, i) => key(`Стар ${i}`, new Date(), i)),
    ],
  });
  const html = await (await http.get(owner, `/app/o/${companyId}/api`)).text();
  assert.match(html, /Действащ ключ/);
});

test('API: грешка на клиента е 4xx в JSON — неразчитаем адрес и повредено gzip тяло', async () => {
  const bad = await fetch(`${http.origin}/api/v1/documents/%zz`);
  assert.ok(bad.status >= 400 && bad.status < 500, String(bad.status));
  const broken = await fetch(`${http.origin}/api/v1/documents`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-encoding': 'gzip' },
    body: gzipSync('{"a":1}').subarray(0, 12),
  });
  assert.ok(broken.status >= 400 && broken.status < 500, String(broken.status));
});

test('изтекла сесия при изпращане: след входа — страницата на формата, никога адрес само за POST', async () => {
  const send = (path: string, referer?: string) =>
    fetch(`${http.origin}${path}`, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        ...(referer ? { referer } : {}),
      },
      body: 'a=1',
    });
  const publicBase = (await import('../../src/config.js')).config().PUBLIC_BASE_URL;
  const from = await send(
    `/app/o/${companyId}/nov`,
    `${publicBase}/app/o/${companyId}/nov?vid=380`,
  );
  assert.equal(
    location(from),
    `/vhod?next=${encodeURIComponent(`/app/o/${companyId}/nov?vid=380`)}`,
  );
  const foreign = await send('/admin/nastroyki', 'https://evil.example/admin');
  assert.equal(location(foreign), `/vhod?next=${encodeURIComponent('/admin')}`);
  const none = await send(`/app/o/${companyId}/nov`);
  assert.equal(location(none), `/vhod?next=${encodeURIComponent('/app')}`);
});

test('остарял CSRF: страница с причина на езика на човека; езикът след търсене с „+“ връща същия списък', async () => {
  const res = await http.post({ cookie: owner.cookie, csrf: 'x' }, '/app/ezik', { lang: 'bg' });
  assert.equal(res.status, 403);
  assert.match(await res.text(), /<h1[^>]*>Страницата е стояла отворена твърде дълго/);
  assert.equal(safeBack('/app/o/a1/dokumenti?q=a+b,c'), '/app/o/a1/dokumenti?q=a+b,c');
});

test('етикетът на кампанията минава през условията; /en → /en/', async () => {
  const terms = await (
    await fetch(`${http.origin}/obshti-usloviya?utm_source=google&utm_medium=cpc`)
  ).text();
  assert.match(terms, /href="\/registraciya\?utm_source=google&amp;utm_medium=cpc"/);
  assert.match(terms, /href="\/poveritelnost\?utm_source=google&amp;utm_medium=cpc"/);
  const home = await (await fetch(`${http.origin}/?utm_source=google&utm_medium=cpc`)).text();
  assert.match(home, /href="\/obshti-usloviya\?utm_source=google&amp;utm_medium=cpc"/);
  const en = await fetch(`${http.origin}/en`, { redirect: 'manual' });
  assert.equal(en.status, 301);
  assert.equal(location(en), '/en/');
  assert.equal((await fetch(`${http.origin}/en/`, { redirect: 'manual' })).status, 200);
});
