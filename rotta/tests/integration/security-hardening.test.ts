import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  createTrip,
  activateDevice,
  currentTotp,
  login,
  call,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { purgeExpired } from '../../src/services/maintenance.js';

/**
 * Прегледът за сигурност на 05.12.2026 (SPEC инв. 5, 3, 86): заключването след вярна парола и грешен TOTP,
 * лимитът на смяната на паролата, ролята с TOTP без втори фактор в сесията и прочитането на чужда спирка.
 * Поканите за членове със съгласие са в member-invites.test.ts.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('прегледът за сигурност (05.12.2026)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;

  const loginStep = (u: SeedUser) =>
    call(h, 'POST', '/api/v1/auth/login', { body: { email: u.email, password: u.password } });
  /** Код, различен от текущия: грешен с вероятност 1 − 3·10⁻⁶ (прозорецът е ±1 стъпка). */
  const wrongCode = (u: SeedUser) =>
    String((Number(currentTotp(u)) + 500_000) % 1_000_000).padStart(6, '0');
  const userRow = (id: string) => h.db.user.findUniqueOrThrow({ where: { id } });
  const member = async (email: string, role: 'ADMIN' | 'MANAGER', totp: boolean) => {
    const u = await createUser(h, email, { totp });
    await h.db.membership.create({ data: { userId: u.id, companyId: A.id, role } });
    return u;
  };

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
  });
  after(async () => {
    await h?.close();
  });

  test('5: вярна парола и грешен TOTP пет пъти заключват акаунта', async () => {
    const u = await member('blocco@alfa.test', 'ADMIN', true);
    for (let i = 1; i <= 5; i++) {
      const r = await loginStep(u);
      assert.equal(r.json.status, 'TOTP_REQUIRED', `опит ${i}: ${JSON.stringify(r.json)}`);
      const t = await call(h, 'POST', '/api/v1/auth/totp', {
        body: { challenge: r.json.challenge, code: wrongCode(u) },
      });
      assert.equal(t.status, 401);
    }
    const row = await userRow(u.id);
    assert.ok(
      row.lockedUntil && row.lockedUntil > new Date(),
      'паролата не нулира грешките по TOTP',
    );
    assert.equal(row.lockouts, 1);
    assert.equal((await loginStep(u)).status, 401, 'заключен акаунт не дава нов challenge');
  });

  test('5: броячът се нулира чак след втория фактор; без TOTP — след паролата', async () => {
    const u = await member('sblocco@alfa.test', 'ADMIN', true);
    await h.db.user.update({ where: { id: u.id }, data: { failedLogins: 3, lockouts: 2 } });
    assert.equal((await loginStep(u)).json.status, 'TOTP_REQUIRED');
    const half = await userRow(u.id);
    assert.deepEqual([half.failedLogins, half.lockouts], [3, 2], 'само паролата не нулира');
    await login(h, u);
    const full = await userRow(u.id);
    assert.deepEqual([full.failedLogins, full.lockouts, full.lockedUntil], [0, 0, null]);

    const plain = await member('semplice@alfa.test', 'MANAGER', false);
    await h.db.user.update({ where: { id: plain.id }, data: { failedLogins: 3, lockouts: 1 } });
    assert.equal((await loginStep(plain)).json.status, 'OK');
    const after = await userRow(plain.id);
    assert.deepEqual([after.failedLogins, after.lockouts], [0, 0]);
  });

  test('5: смяната на паролата е с лимит и уважава заключването', async () => {
    const u = await member('cambio@alfa.test', 'MANAGER', false);
    const cookie = await login(h, u);
    const change = (currentPassword: string) =>
      call(h, 'POST', '/api/v1/auth/password', {
        cookie,
        body: { currentPassword, newPassword: 'Password-nuova-2026!' },
      });
    const wrong = await change('sbagliata-del-tutto');
    assert.equal(wrong.status, 401);
    assert.ok(wrong.headers.get('ratelimit-policy'), 'лимитът на входа важи и тук');
    const before = (await userRow(u.id)).passwordHash;
    await h.db.user.update({
      where: { id: u.id },
      data: { lockedUntil: new Date(Date.now() + 15 * 60_000) },
    });
    const locked = await change(u.password);
    assert.equal(locked.status, 401, 'заключеният акаунт не сменя паролата и с вярната');
    assert.equal(locked.json.error, 'REAUTH_FAILED');
    assert.equal((await userRow(u.id)).passwordHash, before);
  });

  test('3: повишение до роля с TOTP иска нов вход с втори фактор', async () => {
    const u = await createUser(h, 'promosso@alfa.test');
    const m = await h.db.membership.create({
      data: { userId: u.id, companyId: A.id, role: 'MANAGER' },
    });
    const cookie = await login(h, u);
    assert.equal((await call(h, 'GET', '/api/v1/me', { cookie })).status, 200);
    const up = await call(h, 'PATCH', `/api/v1/members/${m.id}`, {
      cookie: await login(h, A.users.OWNER),
      body: { role: 'ADMIN' },
    });
    assert.equal(up.status, 200);
    const me = await call(h, 'GET', '/api/v1/me', { cookie });
    assert.equal(me.status, 401, 'сесия без втори фактор не носи ADMIN');
    assert.equal((await loginStep(u)).json.status, 'TOTP_SETUP');
  });

  test('3: фирма, в която ролята иска TOTP, не се отваря от сесия без втори фактор', async () => {
    const u = await member('doppio@alfa.test', 'MANAGER', false);
    const cookie = await login(h, u);
    await h.db.membership.create({ data: { userId: u.id, companyId: B.id, role: 'OWNER' } });
    const sw = await call(h, 'POST', '/api/v1/auth/company', { cookie, body: { companyId: B.id } });
    assert.equal(sw.status, 401);
    assert.equal(sw.json.error, 'TOTP_REQUIRED');
    assert.ok(!/rotta_session=[^;]/.test(sw.headers.get('set-cookie') ?? ''), 'без нова сесия');
    const me = await call(h, 'GET', '/api/v1/me', { cookie });
    assert.equal((me.json.company as { id: string }).id, A.id, 'старата сесия остава в A');
  });

  test('3: платформен админ без втори фактор в сесията → 401', async () => {
    const u = await member('piattaforma@alfa.test', 'MANAGER', false);
    const cookie = await login(h, u);
    await h.db.user.update({ where: { id: u.id }, data: { platformAdmin: true } });
    assert.equal((await call(h, 'GET', '/api/v1/me', { cookie })).status, 401);
  });

  test('86: STOP_READ за спирка на друг шофьор не връща нищо за нея', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const dev = await activateDevice(h, disp, A.drivers[0]!.id);
    const { stopIds } = await createTrip(h, disp, A.drivers[1]!.id);
    const r = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: { ops: [{ opId: randomUUID(), type: 'STOP_READ', stopId: stopIds[0], version: 0 }] },
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const res = (r.json.results as { status: string; stop?: unknown }[])[0]!;
    assert.equal(res.status, 'NOT_FOUND', 'и при изключена настройка „Letta“');
    assert.equal(res.stop, undefined, 'без състоянието на чужда спирка');
  });

  test('44: изтеклите покани за членове се трият', async () => {
    const u = await createUser(h, 'scaduto@gamma.test');
    await h.db.memberInvite.create({
      data: {
        companyId: B.id,
        userId: u.id,
        role: 'VIEWER',
        name: 'Scaduto',
        createdById: B.users.ADMIN.id,
        expiresAt: new Date(Date.now() - 1000),
      },
    });
    const out = await purgeExpired(h.db, new Date());
    assert.equal(out.memberInvites, 1);
    assert.equal(await h.db.memberInvite.count({ where: { userId: u.id } }), 0);
  });
});
