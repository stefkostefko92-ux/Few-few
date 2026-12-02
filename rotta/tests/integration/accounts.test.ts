import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Акаунтите на шофьорите: вход с имейл и парола, смяна при първия вход (SPEC инв. 39–43). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const TEMP = /^[2-9a-hjkmnp-z]{4}(-[2-9a-hjkmnp-z]{4}){3}$/;

interface Account {
  email: string;
  tempPassword: string;
}
interface DeviceLogin {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
  mustChangePassword: boolean;
}

describe('акаунти на шофьорите (М1)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let manager: string;
  let disp: string;
  let managerB: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    manager = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    managerB = await login(h, B.users.MANAGER);
  });
  after(async () => {
    await h?.close();
  });

  const appLogin = (email: string, password: string) =>
    call(h, 'POST', '/api/driver/v1/login', {
      body: { email, password, label: 'Pixel 9' },
      origin: null,
    });

  async function newDriver(email: string): Promise<{ id: string; account: Account }> {
    const r = await call(h, 'POST', '/api/v1/drivers', {
      cookie: manager,
      body: { firstName: 'Luca', lastName: 'Bianchi', email },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    return {
      id: String((r.json.driver as { id: string }).id),
      account: r.json.account as Account,
    };
  }

  async function changed(email: string): Promise<{ id: string; password: string }> {
    const d = await newDriver(email);
    const l = await appLogin(email, d.account.tempPassword);
    const password = `nuova-${email}-sicura`;
    const c = await call(h, 'POST', '/api/driver/v1/password', {
      bearer: String(l.json.accessToken),
      body: { currentPassword: d.account.tempPassword, newPassword: password },
      origin: null,
    });
    assert.equal(c.status, 200);
    return { id: d.id, password };
  }

  test('39: офисът създава шофьор с имейл — временна парола веднъж, флаг, членство DRIVER', async () => {
    const { id, account } = await newDriver('Luca.Bianchi@Alfa.test');
    assert.equal(account.email, 'luca.bianchi@alfa.test', 'имейлът е с малки букви');
    assert.match(account.tempPassword, TEMP);

    const driver = await h.db.driver.findUniqueOrThrow({ where: { id }, include: { user: true } });
    assert.ok(driver.user);
    assert.equal(driver.user.mustChangePassword, true);
    assert.notEqual(driver.user.passwordHash, account.tempPassword);
    const m = await h.db.membership.findUniqueOrThrow({
      where: { userId_companyId: { userId: driver.user.id, companyId: A.id } },
    });
    assert.equal(m.role, 'DRIVER');

    const a = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'driver.account', entityId: id },
    });
    assert.ok(a, 'одит');
    assert.ok(
      !JSON.stringify(a.meta ?? null).includes(account.tempPassword),
      'паролата не е в одита',
    );
    assert.ok(!h.logs.join('\n').includes(account.tempPassword), 'паролата не е в логовете');

    const list = await call(h, 'GET', '/api/v1/drivers', { cookie: disp });
    const row = (list.json.drivers as Record<string, unknown>[]).find((d) => d.id === id);
    assert.deepEqual(row?.account, {
      email: 'luca.bianchi@alfa.test',
      mustChangePassword: true,
      locked: false,
    });
    const raw = JSON.stringify(list.json);
    assert.ok(!raw.includes('passwordHash') && !raw.includes('$argon2'), 'без хеш');
  });

  test('39: само MANAGER и нагоре; зает имейл и втори акаунт → 409; чужд шофьор → 404', async () => {
    const asDisp = await call(h, 'POST', '/api/v1/drivers', {
      cookie: disp,
      body: { firstName: 'N', lastName: 'M', email: 'nm@alfa.test' },
    });
    assert.equal(asDisp.status, 403);

    const taken = await call(h, 'POST', '/api/v1/drivers', {
      cookie: manager,
      body: { firstName: 'N', lastName: 'M', email: A.users.DISPATCHER.email },
    });
    assert.equal(taken.status, 409);
    assert.equal(taken.json.error, 'EMAIL_TAKEN');
    assert.equal(
      await h.db.driver.count({ where: { companyId: A.id, firstName: 'N' } }),
      0,
      'шофьорът не остава наполовина',
    );

    const existing = A.drivers[1]!.id;
    const add = await call(h, 'POST', `/api/v1/drivers/${existing}/account`, {
      cookie: manager,
      body: { email: 'autista2@alfa.test' },
    });
    assert.equal(add.status, 201);
    assert.match((add.json.account as Account).tempPassword, TEMP);
    const again = await call(h, 'POST', `/api/v1/drivers/${existing}/account`, {
      cookie: manager,
      body: { email: 'altro@alfa.test' },
    });
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'HAS_ACCOUNT');

    const foreign = await call(h, 'POST', `/api/v1/drivers/${existing}/account`, {
      cookie: managerB,
      body: { email: 'furto@beta.test' },
    });
    assert.equal(foreign.status, 404);
  });

  test('41: вход в приложението — ново устройство, флаг, одит; грешките са еднакви', async () => {
    const { id, account } = await newDriver('marco@alfa.test');
    const ok = await appLogin('MARCO@alfa.test', account.tempPassword);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const out = ok.json as unknown as DeviceLogin;
    assert.equal(out.mustChangePassword, true);
    assert.ok(out.accessToken && out.refreshToken);
    assert.equal((ok.json.driver as { id: string }).id, id);
    assert.equal((ok.json.company as { id: string }).id, A.id);
    const dev = await h.db.device.findUniqueOrThrow({ where: { id: out.deviceId } });
    assert.equal(dev.driverId, id);
    assert.ok(dev.userId, 'устройството знае с кой акаунт е влязло');
    assert.ok(
      await h.db.auditLog.findFirst({ where: { action: 'device.login', entityId: dev.id } }),
    );

    const unknown = await appLogin('nessuno@alfa.test', 'qualcosa-di-lungo');
    const wrong = await appLogin('marco@alfa.test', 'password-sbagliata');
    for (const r of [unknown, wrong]) {
      assert.equal(r.status, 401);
      assert.deepEqual(r.json, { error: 'INVALID_CREDENTIALS' });
    }

    const office = await appLogin(A.users.DISPATCHER.email, A.users.DISPATCHER.password);
    assert.equal(office.status, 403);
    assert.equal(office.json.error, 'NO_DRIVER_ACCESS');

    const web = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: 'marco@alfa.test', password: account.tempPassword },
    });
    assert.equal(web.status, 403, 'DRIVER няма вход в уеба (инв. 7)');
  });

  test('41: пет грешни опита заключват и верната парола', async () => {
    const { account } = await newDriver('chiuso@alfa.test');
    for (let i = 0; i < 5; i++) await appLogin('chiuso@alfa.test', 'password-sbagliata');
    const locked = await appLogin('chiuso@alfa.test', account.tempPassword);
    assert.equal(locked.status, 401);
    assert.deepEqual(locked.json, { error: 'INVALID_CREDENTIALS' });
    const list = await call(h, 'GET', '/api/v1/drivers', { cookie: disp });
    const row = (
      list.json.drivers as { account: { email: string; locked: boolean } | null }[]
    ).find((d) => d.account?.email === 'chiuso@alfa.test');
    assert.equal(row?.account?.locked, true, 'офисът вижда заключването');
  });

  test('42: с вдигнат флаг устройството с парола чака смяната; QR устройството не', async () => {
    const { id, account } = await newDriver('attesa@alfa.test');
    const l = (await appLogin('attesa@alfa.test', account.tempPassword))
      .json as unknown as DeviceLogin;
    const blocked = await call(h, 'GET', '/api/driver/v1/trips', { bearer: l.accessToken });
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.error, 'PASSWORD_CHANGE_REQUIRED');
    const sync = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: l.accessToken,
      body: { ops: [] },
      origin: null,
    });
    assert.equal(sync.status, 403);

    const qr = await activateDevice(h, disp, id);
    const free = await call(h, 'GET', '/api/driver/v1/trips', { bearer: qr.accessToken });
    assert.equal(free.status, 200, 'QR кодът е даден лично от диспечера');

    const refreshed = await call(h, 'POST', '/api/driver/v1/token/refresh', {
      body: { refreshToken: l.refreshToken },
      origin: null,
    });
    assert.equal(refreshed.status, 200, 'refresh работи, за да стигне до смяната');
    const out = await call(h, 'POST', '/api/driver/v1/logout', {
      bearer: String(refreshed.json.accessToken),
    });
    assert.equal(out.status, 200, 'изходът е позволен');
  });

  test('43: смяната иска текущата парола, различна нова; флагът пада, другите устройства с парола излизат', async () => {
    const { id, account } = await newDriver('cambio@alfa.test');
    const first = (await appLogin('cambio@alfa.test', account.tempPassword))
      .json as unknown as DeviceLogin;
    const second = (await appLogin('cambio@alfa.test', account.tempPassword))
      .json as unknown as DeviceLogin;
    const qr = await activateDevice(h, disp, id);
    const change = (currentPassword: string, newPassword: string) =>
      call(h, 'POST', '/api/driver/v1/password', {
        bearer: first.accessToken,
        body: { currentPassword, newPassword },
        origin: null,
      });

    const bad = await change('non-e-questa-password', 'una-nuova-password-lunga');
    assert.equal(bad.status, 403, 'не 401 — токенът е валиден');
    assert.equal(bad.json.error, 'REAUTH_FAILED');
    const u = await h.db.user.findUniqueOrThrow({ where: { email: 'cambio@alfa.test' } });
    assert.equal(u.failedLogins, 1, 'брои към заключването');

    const same = await change(account.tempPassword, account.tempPassword);
    assert.equal(same.status, 400);
    assert.equal(same.json.error, 'SAME_PASSWORD');
    const short = await change(account.tempPassword, 'corta');
    assert.equal(short.status, 400);

    const ok = await change(account.tempPassword, 'la-mia-password-segreta');
    assert.equal(ok.status, 200);
    const after = await h.db.user.findUniqueOrThrow({ where: { id: u.id } });
    assert.equal(after.mustChangePassword, false);
    assert.equal(after.failedLogins, 0);

    const mine = await call(h, 'GET', '/api/driver/v1/trips', { bearer: first.accessToken });
    assert.equal(mine.status, 200, 'това устройство продължава');
    const other = await call(h, 'GET', '/api/driver/v1/trips', { bearer: second.accessToken });
    assert.equal(other.status, 401, 'другото устройство с паролата излиза');
    const viaQr = await call(h, 'GET', '/api/driver/v1/trips', { bearer: qr.accessToken });
    assert.equal(viaQr.status, 200, 'QR устройството остава');

    const a = await h.db.auditLog.findFirst({
      where: { action: 'user.password', entityId: u.id, actorDeviceId: first.deviceId },
    });
    assert.ok(a, 'одит с устройството');

    assert.equal((await appLogin('cambio@alfa.test', account.tempPassword)).status, 401);
    const fresh = await appLogin('cambio@alfa.test', 'la-mia-password-segreta');
    assert.equal(fresh.status, 200);
    assert.equal(fresh.json.mustChangePassword, false);
  });

  test('43: QR устройство без акаунт не може да сменя парола', async () => {
    const qr = await activateDevice(h, disp, A.drivers[0]!.id);
    const r = await call(h, 'POST', '/api/driver/v1/password', {
      bearer: qr.accessToken,
      body: { currentPassword: 'qualunque-cosa-xx', newPassword: 'una-nuova-password-lunga' },
      origin: null,
    });
    assert.equal(r.status, 404);
    assert.equal(r.json.error, 'NO_ACCOUNT');
  });

  test('40: нулирането дава нова временна парола, вдига флага, маха заключването, отписва всичко', async () => {
    const { id, password } = await changed('reset@alfa.test');
    const withPassword = (await appLogin('reset@alfa.test', password))
      .json as unknown as DeviceLogin;
    const qr = await activateDevice(h, disp, id);
    for (let i = 0; i < 5; i++) await appLogin('reset@alfa.test', 'password-sbagliata');

    const asDisp = await call(h, 'POST', `/api/v1/drivers/${id}/password-reset`, { cookie: disp });
    assert.equal(asDisp.status, 403);
    const foreign = await call(h, 'POST', `/api/v1/drivers/${id}/password-reset`, {
      cookie: managerB,
    });
    assert.equal(foreign.status, 404);
    const noAccount = await call(h, 'POST', `/api/v1/drivers/${A.drivers[0]!.id}/password-reset`, {
      cookie: manager,
    });
    assert.equal(noAccount.status, 409);
    assert.equal(noAccount.json.error, 'NO_ACCOUNT');

    const r = await call(h, 'POST', `/api/v1/drivers/${id}/password-reset`, { cookie: manager });
    assert.equal(r.status, 200);
    const temp = (r.json.account as Account).tempPassword;
    assert.match(temp, TEMP);
    for (const t of [withPassword.accessToken, qr.accessToken]) {
      const gone = await call(h, 'GET', '/api/driver/v1/trips', { bearer: t });
      assert.equal(gone.status, 401, 'всички устройства са отписани');
    }
    assert.equal((await appLogin('reset@alfa.test', password)).status, 401, 'старата не важи');
    const again = await appLogin('reset@alfa.test', temp);
    assert.equal(again.status, 200, 'заключването е махнато');
    assert.equal(again.json.mustChangePassword, true);
    assert.ok(
      await h.db.auditLog.findFirst({ where: { action: 'driver.password_reset', entityId: id } }),
    );
  });

  test('40: деактивираният шофьор не влиза', async () => {
    const { id, password } = await changed('via@alfa.test');
    const d = await call(h, 'POST', `/api/v1/drivers/${id}/deactivate`, { cookie: manager });
    assert.equal(d.status, 200);
    const r = await appLogin('via@alfa.test', password);
    assert.equal(r.status, 401);
    assert.deepEqual(r.json, { error: 'INVALID_CREDENTIALS' });
    const u = await h.db.user.findUniqueOrThrow({ where: { email: 'via@alfa.test' } });
    assert.equal(u.active, false);
  });
});
