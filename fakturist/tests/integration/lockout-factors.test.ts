import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { prepareTestDatabase, truncateAll } from './harness.js';
import { startHttp, type HttpClient } from './http.js';

process.env['REGISTRATION_OPEN'] = 'true';
prepareTestDatabase();
delete process.env['SMTP_HOST'];
const { prisma } = await import('../../src/db.js');
const { register } = await import('../../src/accounts/register.js');
const { seedPlans } = await import('../../src/billing/seed-plans.js');
const { createServer } = await import('../../src/server.js');
const lockout = await import('../../src/auth/lockout.js');
const { generateTotpSecret, totpCodeAt, totpStep } = await import('../../src/auth/totp.js');
const { encryptTotpSecret } = await import('../../src/auth/keys.js');
const { composeLockedMail } = await import('../../src/mail/account-mail.js');
const { DAY, MINUTE } = await import('../../src/time.js');

/**
 * Одит 3, №4, 20 и 23: паролата и кодът от приложението имат отделни броячи. Вярна парола никога не заключва;
 * пет грешни кода заключват с писмо; прекъснат опит не оставя профила заключен завинаги.
 */
const PASSWORD = 'дълга-и-трудна-парола-2026';
const EMAIL = 'owner@example.test';
const secret = generateTotpSecret();
let http: HttpClient;
let userId = '';
let organizationId = '';

before(async () => {
  await truncateAll(prisma);
  await prisma.$transaction((tx) => seedPlans(tx));
  ({ userId, organizationId } = await register({
    kind: 'company',
    name: 'Иван Петров',
    email: EMAIL,
    password: PASSWORD,
    acceptTerms: 'on',
    legalName: 'Пекарна Зора ЕООД',
    eik: '131063188',
    addressStreet: 'ул. „Раковски“ 2',
    addressCity: 'Перник',
    postalCode: '2300',
  }));
});
after(async () => {
  await prisma.$disconnect();
});
const twoFactor = (on: boolean) => ({
  totpSecretEnc: on ? encryptTotpSecret(secret, userId) : null,
  totpEnabledAt: on ? new Date() : null,
  totpLastStep: null,
  failedLogins: 0,
  failedCodes: 0,
  lockouts: 0,
  lockedUntil: null,
});
beforeEach(async () => {
  await prisma.notification.deleteMany({});
  await prisma.user.update({ where: { id: userId }, data: twoFactor(true) });
});
/** Всеки тест — свой сървър (портът е в ключа на бисквитките, таванът по адрес е общ за процеса). */
async function withServer(run: () => Promise<void>): Promise<void> {
  http = await startHttp(createServer);
  try {
    await run();
  } finally {
    await http.close();
  }
}
const user = () => prisma.user.findUniqueOrThrow({ where: { id: userId } });
const lockedMails = () => prisma.notification.findMany({ where: { kind: 'account.locked' } });
const login = (password: string) => http.post(null, '/vhod', { email: EMAIL, password });
async function codePage(response: Response) {
  const cookie = response.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  const page = await (await http.get({ cookie, csrf: '' }, '/vhod/kod')).text();
  return { cookie, csrf: /name="_csrf" value="([^"]+)"/.exec(page)?.[1] ?? '' };
}
const validCode = () => totpCodeAt(secret, totpStep(Math.floor(Date.now() / 1000)));

test('вярна парола никога не заключва: шест пъти без код, после пак се влиза', async () => {
  await withServer(async () => {
    for (let i = 1; i <= 6; i += 1) assert.equal((await login(PASSWORD)).status, 303, `опит ${i}`);
    const state = await user();
    assert.deepEqual([state.failedLogins, state.failedCodes, state.lockedUntil], [0, 0, null]);
  });
});

test('четири грешни пароли, петата вярна, верният код — вход, без заключване', async () => {
  await withServer(async () => {
    for (let i = 1; i <= 4; i += 1) {
      assert.equal(await lockout.reserveAttempt(userId), true);
      assert.equal(await lockout.attemptFailed(userId), null);
    }
    const password = await login(PASSWORD);
    assert.equal(password.status, 303);
    const done = await http.post(await codePage(password), '/vhod/kod', { code: validCode() });
    assert.equal(done.status, 303);
    const state = await user();
    assert.deepEqual([state.failedLogins, state.lockedUntil], [0, null]);
    assert.equal((await lockedMails()).length, 0);
  });
});

test('пет грешни кода заключват и пращат едно писмо — за кода, не за паролата', async () => {
  await withServer(async () => {
    // Четири грешни кода в предишна сесия; петият е през формата.
    await prisma.user.update({ where: { id: userId }, data: { failedCodes: 4 } });
    const session = await codePage(await login(PASSWORD));
    const wrong = validCode() === '000000' ? '111111' : '000000';
    assert.equal((await http.post(session, '/vhod/kod', { code: wrong })).status, 400);
    const state = await user();
    assert.ok(state.lockedUntil && state.lockedUntil.getTime() > Date.now() + 14 * MINUTE);
    const mails = await lockedMails();
    assert.equal(mails.length, 1);
    const mail = await composeLockedMail(EMAIL, mails[0]!.payload);
    assert.match(mail.text, /пет грешни кода/);
    await prisma.user.update({ where: { id: userId }, data: { locale: 'en' } });
    assert.match((await composeLockedMail(EMAIL, mails[0]!.payload)).text, /five wrong app codes/);
    await prisma.user.update({ where: { id: userId }, data: { locale: 'bg' } });
    // Писмо, записано преди промяната — без поле.
    const old = await composeLockedMail(EMAIL, { until: new Date().toISOString() });
    assert.match(old.text, /пет грешни пароли/);
  });
});

test('прекъснат опит: пълен брояч без заключване се освобождава сам, но не веднага', async () => {
  await prisma.user.update({ where: { id: userId }, data: { failedLogins: 5, failedCodes: 5 } });
  for (const [factor, days] of [
    ['password', 30],
    ['code', 60],
  ] as const) {
    assert.equal(await lockout.reserveAttempt(userId, new Date(), factor), false, factor);
    assert.equal(
      await lockout.reserveAttempt(userId, new Date(Date.now() + days * DAY), factor),
      true,
      factor,
    );
  }
});

test('POST /registraciya без тяло — страница с грешки, не 500; паролите в „Прекратяване“ — в общия таван', async () => {
  await withServer(async () => {
    const empty = await fetch(`${http.origin}/registraciya`, { method: 'POST' });
    assert.equal(empty.status, 400);
    await prisma.user.update({ where: { id: userId }, data: twoFactor(false) });
    const session = await http.login(EMAIL, PASSWORD);
    const left = async (path: string, fields: Record<string, string>) =>
      /r=(\d+)/.exec((await http.post(session, path, fields)).headers.get('ratelimit') ?? '')?.[1];
    const wrong = { password: 'грешна-парола', confirm: 'on' };
    const first = await left('/app/sigurnost/zakrii', wrong);
    const second = await left(`/app/o/${organizationId}/prekratyavane`, wrong);
    assert.ok(first !== undefined);
    assert.equal(Number(second), Number(first) - 1);
    let last = '';
    for (let i = 0; i < 9; i += 1) {
      const res = await http.post(session, `/app/o/${organizationId}/prekratyavane`, wrong);
      last = res.headers.get('location') ?? '';
    }
    assert.equal(last, `/app/o/${organizationId}/prekratyavane?err=rateLimited`);
    assert.match(await (await http.get(session, last)).text(), /Твърде много опити/);
  });
});
