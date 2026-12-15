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

/** След прегледа на Разбивача: споделен акаунт, атомарно заключване, надпревари (SPEC инв. 44–46). */
describe('акаунти на шофьорите — атаки (М1, инв. 44–46)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let manager: string;
  let admin: string;
  let adminB: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    manager = await login(h, A.users.MANAGER);
    admin = await login(h, A.users.ADMIN);
    adminB = await login(h, B.users.ADMIN);
  });
  after(async () => {
    await h?.close();
  });

  const appLogin = (email: string, password: string) =>
    call(h, 'POST', '/api/driver/v1/login', { body: { email, password }, origin: null });

  async function driverWith(email: string) {
    const r = await call(h, 'POST', '/api/v1/drivers', {
      cookie: manager,
      body: { firstName: 'Paolo', lastName: 'Verdi', email },
    });
    assert.equal(r.status, 201, JSON.stringify(r.json));
    const id = String((r.json.driver as { id: string }).id);
    const temp = (r.json.account as Account).tempPassword;
    const l = (await appLogin(email, temp)).json as unknown as DeviceLogin;
    const password = `scelta-da-${email}`;
    const c = await call(h, 'POST', '/api/driver/v1/password', {
      bearer: l.accessToken,
      body: { currentPassword: temp, newPassword: password },
      origin: null,
    });
    assert.equal(c.status, 200);
    const user = await h.db.user.findUniqueOrThrow({ where: { email } });
    return { id, userId: user.id, password, token: l.accessToken };
  }

  const reset = (id: string) =>
    call(h, 'POST', `/api/v1/drivers/${id}/password-reset`, { cookie: manager });

  test('44: чужда фирма не закача акаунта на шофьор; ролята му не се сменя', async () => {
    const d = await driverWith('esclusivo@alfa.test');
    // Отговорът не издава, че имейлът е на шофьор (прегледът 05.12.2026): само покана, която акаунтът на
    // шофьор не може да приеме — иначе нулирането от А би дало вход в офиса на B.
    const add = await call(h, 'POST', '/api/v1/members', {
      cookie: adminB,
      body: {
        email: 'esclusivo@alfa.test',
        name: 'X',
        role: 'MANAGER',
        password: 'Password-lunga-2026',
      },
    });
    assert.equal(add.status, 201, JSON.stringify(add.json));
    assert.equal(
      await h.db.membership.count({ where: { userId: d.userId, companyId: B.id } }),
      0,
      'без членство в B',
    );

    const m = await h.db.membership.findUniqueOrThrow({
      where: { userId_companyId: { userId: d.userId, companyId: A.id } },
    });
    const promote = await call(h, 'PATCH', `/api/v1/members/${m.id}`, {
      cookie: admin,
      body: { role: 'MANAGER' },
    });
    assert.equal(promote.status, 409);
    assert.equal(promote.json.error, 'DRIVER_ACCOUNT');
  });

  test('44: стари споделени данни — нулирането отказва, деактивирането не спира акаунта в другата фирма', async () => {
    const d = await driverWith('condiviso@alfa.test');
    await h.db.membership.create({ data: { userId: d.userId, companyId: B.id, role: 'MANAGER' } });
    const r = await reset(d.id);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'ACCOUNT_SHARED');

    const off = await call(h, 'POST', `/api/v1/drivers/${d.id}/deactivate`, { cookie: manager });
    assert.equal(off.status, 200);
    const user = await h.db.user.findUniqueOrThrow({ where: { id: d.userId } });
    assert.equal(user.active, true, 'акаунтът живее във фирма B');
    const left = await h.db.membership.findMany({ where: { userId: d.userId } });
    assert.deepEqual(
      left.map((m) => m.companyId),
      [B.id],
      'членството DRIVER в А е махнато',
    );
    const trips = await call(h, 'GET', '/api/driver/v1/trips', { bearer: d.token });
    assert.equal(trips.status, 401);
  });

  test('44: офисът не пуска с вдигнат флаг; махнато членство DRIVER отписва устройствата', async () => {
    await h.db.user.update({
      where: { id: A.users.VIEWER.id },
      data: { mustChangePassword: true },
    });
    const web = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.users.VIEWER.email, password: A.users.VIEWER.password },
    });
    await h.db.user.update({
      where: { id: A.users.VIEWER.id },
      data: { mustChangePassword: false },
    });
    assert.equal(web.status, 403);
    assert.equal(web.json.error, 'PASSWORD_CHANGE_REQUIRED');

    const d = await driverWith('rimosso@alfa.test');
    const m = await h.db.membership.findUniqueOrThrow({
      where: { userId_companyId: { userId: d.userId, companyId: A.id } },
    });
    const del = await call(h, 'DELETE', `/api/v1/members/${m.id}`, { cookie: admin });
    assert.equal(del.status, 200);
    const trips = await call(h, 'GET', '/api/driver/v1/trips', { bearer: d.token });
    assert.equal(trips.status, 401, 'устройството излиза заедно с членството');
  });

  test('45: двадесет паралелни грешни опита заключват акаунта', async () => {
    const d = await driverWith('parallelo@alfa.test');
    await Promise.all(
      Array.from({ length: 20 }, () => appLogin('parallelo@alfa.test', 'password-sbagliata')),
    );
    const ok = await appLogin('parallelo@alfa.test', d.password);
    assert.equal(ok.status, 401, 'заключен — нито един опит не се е изгубил');
    const u = await h.db.user.findUniqueOrThrow({ where: { id: d.userId } });
    assert.ok(u.lockedUntil && u.lockedUntil > new Date());
  });

  test('46: смяна на паролата, паралелна с нулиране, не отменя нулирането', async () => {
    for (let i = 0; i < 6; i++) {
      const d = await driverWith(`gara${i}@alfa.test`);
      const [, r] = await Promise.all([
        call(h, 'POST', '/api/driver/v1/password', {
          bearer: d.token,
          body: { currentPassword: d.password, newPassword: `del-ladro-${i}-lunga` },
          origin: null,
        }),
        reset(d.id),
      ]);
      assert.equal(r.status, 200);
      const temp = (r.json.account as Account).tempPassword;
      const after = await appLogin(`gara${i}@alfa.test`, temp);
      assert.equal(after.status, 200, `опит ${i}: паролата на офиса важи`);
      assert.equal(after.json.mustChangePassword, true);
    }
  });

  test('46: вход, паралелен с нулиране, не оставя живо устройство със старата парола', async () => {
    for (let i = 0; i < 6; i++) {
      const d = await driverWith(`entra${i}@alfa.test`);
      await call(h, 'POST', '/api/driver/v1/logout', { bearer: d.token });
      const [l] = await Promise.all([appLogin(`entra${i}@alfa.test`, d.password), reset(d.id)]);
      const live = await h.db.device.count({
        where: { driverId: d.id, revokedAt: null },
      });
      assert.equal(live, 0, `опит ${i}: вход ${l.status}, живи устройства ${live}`);
    }
  });

  test('46: два паралелни акаунта към един шофьор — само един, без сирак', async () => {
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Doppio', lastName: 'Clic' },
    });
    const [a, b] = await Promise.all(
      ['primo@alfa.test', 'secondo@alfa.test'].map((email) =>
        call(h, 'POST', `/api/v1/drivers/${drv.id}/account`, { cookie: manager, body: { email } }),
      ),
    );
    assert.deepEqual([a!.status, b!.status].sort(), [201, 409]);
    const orphans = await h.db.user.count({
      where: { email: { in: ['primo@alfa.test', 'secondo@alfa.test'] }, driver: null },
    });
    assert.equal(orphans, 0);
  });

  test('46: временна парола и токени не се кешират', async () => {
    const r = await call(h, 'POST', '/api/v1/drivers', {
      cookie: manager,
      body: { firstName: 'Cache', lastName: 'No', email: 'cache@alfa.test' },
    });
    assert.match(r.headers.get('cache-control') ?? '', /no-store/);
    const l = await appLogin('cache@alfa.test', (r.json.account as Account).tempPassword);
    assert.match(l.headers.get('cache-control') ?? '', /no-store/);
    const rr = await reset(String((r.json.driver as { id: string }).id));
    assert.match(rr.headers.get('cache-control') ?? '', /no-store/);
  });
});
