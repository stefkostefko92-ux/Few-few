import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  currentTotp,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { romeMonth, shiftMonth } from '../../src/domain/month.js';
import { HOURS_INFO_TEXT, HOURS_INFO_TEXT_REV } from '../../src/payroll/info.js';
import { PAYROLL_CONFIG, statusesOf, syncOps } from './payroll-fixture.js';

/**
 * Часовете за заплатите — Presenze (SPEC инв. 91): включването, настройките, шофьорът и заключването на
 * дисциплинарната употреба. Отметките — payroll-punches.test.ts; затварянето и износът — payroll-close.test.ts.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

const CODES = PAYROLL_CONFIG.codes;
const CONFIG = { ...PAYROLL_CONFIG, patronDay: '06-24' };

describe('часовете за заплатите (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let disp: string;
  let dev: DeviceTokens;
  let driverId: string;
  const prev = shiftMonth(romeMonth(new Date()), -1);

  const reauth = (u: SeedCompany['users']['OWNER']) => ({
    password: u.password,
    totpCode: currentTotp(u),
  });
  const fresh = async (u: SeedCompany['users']['OWNER']) =>
    h.db.user.update({ where: { id: u.id }, data: { totpLastStep: null } });
  const sync = (ops: Record<string, unknown>[]) => syncOps(h, dev, ops);
  const statuses = statusesOf;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    // Контактът за правата в информацията (чл. 13 GDPR): без него модулът не се включва (payroll-legal.test.ts).
    await h.db.company.update({ where: { id: A.id }, data: { email: 'ufficio@alfa.test' } });
    owner = await login(h, A.users.OWNER);
    admin = await login(h, A.users.ADMIN);
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
  });
  after(async () => {
    await h?.close();
  });

  test('91: изключеният модул — 409 PRESENZE_OFF; включва само OWNER с текущия договор и повторен вход', async () => {
    const off = await call(h, 'GET', `/api/v1/payroll/months/${prev}`, { cookie: mgr });
    assert.equal(off.status, 409);
    assert.equal(off.json.error, 'PRESENZE_OFF');
    const phone = await call(h, 'GET', `/api/driver/v1/hours/${prev}`, {
      bearer: dev.accessToken,
      origin: null,
    });
    assert.equal(phone.status, 200);
    assert.equal(phone.json.enabled, false);
    assert.deepEqual(
      await sync([
        { type: 'HOURS_INFO_ACK', version: HOURS_INFO_TEXT, textRev: HOURS_INFO_TEXT_REV },
      ]).then(statuses),
      ['CONFLICT'],
    );

    const body = { acceptContractVersion: CONTRACT_VERSION, ...reauth(A.users.ADMIN) };
    assert.equal(
      (await call(h, 'POST', '/api/v1/payroll/enable', { cookie: admin, body })).status,
      403,
    );
    await fresh(A.users.OWNER);
    const old = await call(h, 'POST', '/api/v1/payroll/enable', {
      cookie: owner,
      body: { acceptContractVersion: '2026-12', ...reauth(A.users.OWNER) },
    });
    assert.equal(old.status, 409);
    assert.equal(old.json.error, 'CONTRACT_VERSION');
    const bad = await call(h, 'POST', '/api/v1/payroll/enable', {
      cookie: owner,
      body: {
        acceptContractVersion: CONTRACT_VERSION,
        password: 'sbagliata-davvero',
        totpCode: '000000',
      },
    });
    assert.equal(bad.status, 401);
    await fresh(A.users.OWNER);
    const ok = await call(h, 'POST', '/api/v1/payroll/enable', {
      cookie: owner,
      body: { acceptContractVersion: CONTRACT_VERSION, ...reauth(A.users.OWNER) },
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const row = await h.db.payrollConfig.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(row.contractVersion, CONTRACT_VERSION);
    assert.ok(row.enabledAt);
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'payroll.enable' } }),
    );
  });

  test('91: настройките — GET MANAGER+, PUT ADMIN+, проверки и одит', async () => {
    assert.equal((await call(h, 'GET', '/api/v1/payroll/config', { cookie: disp })).status, 403);
    assert.equal((await call(h, 'GET', '/api/v1/payroll/config', { cookie: mgr })).status, 200);
    const put = (body: unknown, cookie = admin) =>
      call(h, 'PUT', '/api/v1/payroll/config', { cookie, body });
    assert.equal((await put(CONFIG, mgr)).status, 403);
    assert.equal((await put({ ...CONFIG, useTacho: false, useApp: false })).status, 400);
    assert.equal((await put({ ...CONFIG, csvSeparator: ',', decimalComma: true })).status, 400);
    assert.equal((await put({ ...CONFIG, codes: { ...CODES, NIGHT: 'N;1' } })).status, 400);
    assert.equal((await put({ ...CONFIG, weeklyNormalMin: 5000 })).status, 400);
    assert.equal((await put({ ...CONFIG, patronDay: '02-30' })).status, 400);
    const ok = await put(CONFIG);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const log = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'payroll.config' },
      orderBy: { id: 'desc' },
    });
    assert.equal((log?.meta as { after: { patronDay: string } }).after.patronDay, '06-24');
  });

  test('91: шофьорът — matricola и вид на заетостта; списъкът на офиса не ги показва', async () => {
    const set = (id: string, body: unknown, cookie = admin) =>
      call(h, 'PUT', `/api/v1/payroll/drivers/${id}`, { cookie, body });
    assert.equal(
      (await set(driverId, { payrollCode: '0042', employment: 'EMPLOYEE' }, mgr)).status,
      403,
    );
    assert.equal(
      (await set(driverId, { payrollCode: '0042', employment: 'EMPLOYEE' })).status,
      200,
    );
    const taken = await set(A.drivers[1]!.id, { payrollCode: '0042', employment: 'EMPLOYEE' });
    assert.equal(taken.status, 409);
    assert.equal(taken.json.error, 'PAYROLL_CODE_TAKEN');
    assert.equal(
      (await set(A.drivers[1]!.id, { payrollCode: null, employment: 'SELF_EMPLOYED' })).status,
      200,
    );
    assert.equal(
      (await set(B.drivers[0]!.id, { payrollCode: '1', employment: 'EMPLOYEE' })).status,
      404,
    );
    const list = await call(h, 'GET', '/api/v1/drivers', { cookie: disp });
    const d = (list.json.drivers as Record<string, unknown>[]).find((x) => x.id === driverId);
    assert.equal(d && 'payrollCode' in d, false);
  });

  test('91: CCNL Logistica забранява дисциплинарната употреба и изключва вече включената', async () => {
    const ownerB = await login(h, B.users.OWNER);
    const adminB = await login(h, B.users.ADMIN);
    await h.db.complianceProfile.upsert({
      where: { companyId: B.id },
      create: { companyId: B.id, disciplinaryUse: true, disciplinarySince: new Date('2026-01-01') },
      update: { disciplinaryUse: true, disciplinarySince: new Date('2026-01-01') },
    });
    const custom = await call(h, 'PUT', '/api/v1/payroll/config', {
      cookie: adminB,
      body: { ...CONFIG, ccnl: 'CUSTOM' },
    });
    assert.equal(custom.status, 200, JSON.stringify(custom.json));
    let p = await h.db.complianceProfile.findUniqueOrThrow({ where: { companyId: B.id } });
    assert.equal(p.disciplinaryUse, true, 'CUSTOM не пипа флага');
    const lock = await call(h, 'PUT', '/api/v1/payroll/config', { cookie: adminB, body: CONFIG });
    assert.equal(lock.status, 200);
    p = await h.db.complianceProfile.findUniqueOrThrow({ where: { companyId: B.id } });
    assert.equal(p.disciplinaryUse, false);
    assert.equal(p.disciplinarySince, null);
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: B.id, action: 'compliance.ccnl_lock' } }),
    );

    await fresh(B.users.OWNER);
    const put = await call(h, 'PUT', '/api/v1/compliance-profile', {
      cookie: ownerB,
      body: {
        active: false,
        samplingSeconds: 300,
        retentionDays: 30,
        maxSessionHours: 14,
        liveViewRoles: [],
        disciplinaryUse: true,
        ...reauth(B.users.OWNER),
      },
    });
    assert.equal(put.status, 400);
    assert.equal(put.json.error, 'CCNL_FORBIDS_DISCIPLINARY');
  });
});
