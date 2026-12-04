import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  activateDevice,
  currentTotp,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { monthRange, romeMonth, shiftMonth } from '../../src/domain/month.js';
import { romeInstant } from '../../src/domain/month.js';
import { HOURS_INFO_TEXT } from '../../src/payroll/info.js';
import { purgeExpired } from '../../src/services/maintenance.js';
import { readZip } from '../zip-read.js';
import { officeRoutePaths } from './route-walk.js';

/** Часовете за заплатите — Presenze (SPEC инв. 91). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface OpResult {
  opId: string;
  status: string;
}

const CODES = {
  ORDINARY: 'ORD',
  OVERTIME: 'STR',
  NIGHT: 'NOT',
  HOLIDAY: 'FES',
  SUNDAY: 'DOM',
  AVAILABLE: 'DISP',
};
const CONFIG = {
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  weeklyNormalMin: 2340,
  nightFromMin: 1320,
  nightToMin: 360,
  patronDay: '06-24',
  useTacho: true,
  useApp: true,
  csvSeparator: ';',
  decimalComma: true,
  codes: CODES,
};

describe('часовете за заплатите (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let disp: string;
  let mgrB: string;
  let paghe: string;
  let dev: DeviceTokens;
  let driverId: string;
  const cur = romeMonth(new Date());
  const prev = shiftMonth(cur, -1);
  /** Момент в миналия месец по римско време. */
  const at = (day: number, hm: string): string => {
    const [hh, mm] = hm.split(':').map(Number) as [number, number];
    return romeInstant(`${prev}-${String(day).padStart(2, '0')}`, hh * 60 + mm).toISOString();
  };

  const reauth = (u: SeedCompany['users']['OWNER']) => ({
    password: u.password,
    totpCode: currentTotp(u),
  });
  const fresh = async (u: SeedCompany['users']['OWNER']) =>
    h.db.user.update({ where: { id: u.id }, data: { totpLastStep: null } });

  const sync = (ops: Record<string, unknown>[], d: DeviceTokens = dev) =>
    call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d.accessToken,
      origin: null,
      body: { ops: ops.map((o) => ({ opId: randomUUID(), ...o })) },
    });
  const statuses = (r: { json: Record<string, unknown> }) =>
    (r.json.results as OpResult[]).map((x) => x.status);
  const punch = async (kind: string, when: string) =>
    statuses(await sync([{ type: 'SHIFT_PUNCH', kind, at: when }]))[0];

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
    mgrB = await login(h, B.users.MANAGER);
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
      await sync([{ type: 'HOURS_INFO_ACK', version: HOURS_INFO_TEXT }]).then(statuses),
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

  test('91: отметката — информация преди първата, редът, бъдещето, позиция → 400, срок 5 години', async () => {
    assert.equal(await punch('START', at(10, '06:00')), 'CONFLICT', 'без информацията');
    assert.deepEqual(await sync([{ type: 'HOURS_INFO_ACK', version: 'stara' }]).then(statuses), [
      'CONFLICT',
    ]);
    const hours = await call(h, 'GET', `/api/driver/v1/hours/${prev}`, {
      bearer: dev.accessToken,
      origin: null,
    });
    const info = hours.json.info as { version: string; acknowledged: boolean };
    assert.equal(info.acknowledged, false);
    assert.ok(info.version.startsWith(`${HOURS_INFO_TEXT}:`));
    assert.deepEqual(
      await sync([{ type: 'HOURS_INFO_ACK', version: HOURS_INFO_TEXT }]).then(statuses),
      ['CONFLICT'],
      'без отпечатъка на данните',
    );
    assert.deepEqual(
      await sync([{ type: 'HOURS_INFO_ACK', version: info.version }]).then(statuses),
      ['APPLIED'],
    );
    const drv = await h.db.driver.findUniqueOrThrow({ where: { id: driverId } });
    assert.equal(drv.hoursInfoVersion, info.version);
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'payroll.info_ack' } }),
    );

    assert.equal(await punch('BREAK_START', at(10, '05:00')), 'CONFLICT');
    assert.equal(await punch('START', at(10, '06:00')), 'APPLIED');
    assert.equal(await punch('START', at(10, '06:05')), 'CONFLICT');
    assert.equal(await punch('BREAK_START', at(10, '10:00')), 'APPLIED');
    assert.equal(await punch('END', at(10, '10:10')), 'CONFLICT');
    assert.equal(await punch('BREAK_END', at(10, '09:00')), 'CONFLICT', 'преди последната');
    assert.equal(await punch('BREAK_END', at(10, '10:30')), 'APPLIED');
    assert.equal(await punch('END', at(10, '15:00')), 'APPLIED');
    const future = new Date(Date.now() + 10 * 60_000).toISOString();
    assert.equal(await punch('START', future), 'CONFLICT');

    const withPos = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dev.accessToken,
      origin: null,
      body: {
        ops: [
          { opId: randomUUID(), type: 'SHIFT_PUNCH', kind: 'START', at: at(11, '06:00'), lat: 45 },
        ],
      },
    });
    assert.equal(withPos.status, 400);

    const opId = randomUUID();
    const once = await sync([{ opId, type: 'SHIFT_PUNCH', kind: 'START', at: at(11, '06:00') }]);
    const twice = await sync([{ opId, type: 'SHIFT_PUNCH', kind: 'START', at: at(11, '06:00') }]);
    assert.deepEqual(statuses(once), ['APPLIED']);
    assert.deepEqual(statuses(twice), ['APPLIED']);
    assert.equal(await punch('END', at(11, '14:00')), 'APPLIED');

    const rows = await h.db.shiftPunch.findMany({ where: { driverId }, orderBy: { at: 'asc' } });
    assert.equal(rows.length, 6);
    assert.ok(rows.every((r) => r.source === 'APP' && r.deviceId === dev.deviceId && r.receivedAt));
    const fiveYears = monthRange(shiftMonth(prev, 60)).to;
    assert.ok(rows.every((r) => r.purgeAt.getTime() === fiveYears.getTime()));
  });

  test('91: офисът — отметки и поправки с причина, решетката и денят; чужда фирма → 404', async () => {
    const add = (body: Record<string, unknown>, cookie = mgr) =>
      call(h, 'POST', '/api/v1/payroll/punches', { cookie, body: { driverId, ...body } });
    assert.equal((await add({ kind: 'START', at: at(12, '06:00') })).status, 400, 'без причина');
    assert.equal(
      (await add({ kind: 'START', at: at(12, '06:00'), reason: 'dimenticato' }, disp)).status,
      403,
    );
    const s = await add({ kind: 'START', at: at(12, '06:00'), reason: 'Timbratura dimenticata' });
    assert.equal(s.status, 201, JSON.stringify(s.json));
    const wrong = await add({ kind: 'BREAK_END', at: at(12, '09:00'), reason: 'prova' });
    assert.equal(wrong.status, 409);
    assert.equal(wrong.json.error, 'PUNCH_ORDER');
    const e = await add({ kind: 'END', at: at(12, '17:00'), reason: 'Fine turno da foglio' });
    assert.equal(e.status, 201);
    // Поправка на часа: нова отметка, която анулира старата в същата стъпка.
    const fix = await add({
      kind: 'END',
      at: at(12, '16:00'),
      reason: 'Orario corretto dal disco',
      replaces: e.json.id,
    });
    assert.equal(fix.status, 201, JSON.stringify(fix.json));
    const old = await h.db.shiftPunch.findUniqueOrThrow({ where: { id: e.json.id as string } });
    assert.ok(old.voidedAt);
    assert.equal(old.voidReason, 'Orario corretto dal disco');

    const v = await call(h, 'POST', '/api/v1/payroll/punches/void', {
      cookie: mgr,
      body: { ids: [s.json.id], reason: 'Errore' },
    });
    assert.equal(v.status, 409, 'END остава сам');
    const both = await call(h, 'POST', '/api/v1/payroll/punches/void', {
      cookie: mgr,
      body: { ids: [s.json.id, fix.json.id], reason: 'Giorno di riposo' },
    });
    assert.equal(both.status, 200, JSON.stringify(both.json));

    const adj = await call(h, 'POST', '/api/v1/payroll/adjustments', {
      cookie: mgr,
      body: {
        driverId,
        date: `${prev}-13`,
        category: 'WORK',
        minutes: 120,
        reason: 'Carico in magazzino',
      },
    });
    assert.equal(adj.status, 201, JSON.stringify(adj.json));
    assert.equal(
      (
        await call(h, 'POST', '/api/v1/payroll/adjustments', {
          cookie: mgr,
          body: { driverId, date: `${prev}-13`, category: 'WORK', minutes: 0, reason: 'zero' },
        })
      ).status,
      400,
    );

    const one = await call(h, 'GET', `/api/v1/payroll/drivers/${driverId}/months/${prev}`, {
      cookie: mgr,
    });
    assert.equal(one.status, 200, JSON.stringify(one.json));
    const days = (one.json.result as { days: { date: string; workMin: number; source: string }[] })
      .days;
    const byDate = new Map(days.map((d) => [d.date, d]));
    assert.equal(byDate.get(`${prev}-10`)?.workMin, 510);
    assert.equal(byDate.get(`${prev}-11`)?.workMin, 480);
    assert.equal(byDate.get(`${prev}-12`)?.workMin, 0);
    assert.equal(byDate.get(`${prev}-13`)?.source, 'OFFICE');
    assert.ok((one.json.punches as { voided: boolean }[]).some((p) => p.voided));
    assert.equal(one.json.status, 'OPEN');

    const grid = await call(h, 'GET', `/api/v1/payroll/months/${prev}`, { cookie: mgr });
    assert.equal(grid.status, 200);
    const mine = (grid.json.drivers as { id: string; totals: { workMin: number } }[]).find(
      (d) => d.id === driverId,
    );
    assert.equal(mine?.totals.workMin, 510 + 480 + 120);
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'payroll.read' } }),
    );

    assert.equal(
      (
        await call(h, 'GET', `/api/v1/payroll/drivers/${B.drivers[0]!.id}/months/${prev}`, {
          cookie: mgr,
        })
      ).status,
      404,
      'шофьор на чужда фирма',
    );
    const offB = await call(h, 'GET', `/api/v1/payroll/drivers/${driverId}/months/${prev}`, {
      cookie: mgrB,
    });
    assert.equal(offB.status, 409);
    assert.equal(offB.json.error, 'PRESENZE_OFF');
    const foreign = await call(h, 'POST', '/api/v1/payroll/punches', {
      cookie: mgrB,
      body: { driverId, kind: 'START', at: at(20, '06:00'), reason: 'x' },
    });
    assert.equal(foreign.status, 409, 'фирма Б е без модула');
    assert.equal(foreign.json.error, 'PRESENZE_OFF');
  });

  test('91: затваряне, износ, потвърждение и оспорване, отваряне наново', async () => {
    assert.equal(
      (await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.csv`, { cookie: mgr })).status,
      409,
      'NOT_CLOSED',
    );
    const now = await call(h, 'POST', `/api/v1/payroll/months/${cur}/close`, { cookie: admin });
    assert.equal(now.status, 409);
    assert.equal(now.json.error, 'MONTH_NOT_OVER');
    assert.equal(
      (await call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: mgr })).status,
      403,
    );
    const closed = await call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: admin });
    assert.equal(closed.status, 200, JSON.stringify(closed.json));

    const snap = await h.db.workMonthClose.findFirstOrThrow({
      where: { workMonth: { driverId, month: prev } },
    });
    assert.equal(snap.version, 1);
    assert.equal(createHash('sha256').update(snap.json, 'utf8').digest('hex'), snap.sha256);
    assert.equal(
      await h.db.workMonth.count({ where: { driverId: A.drivers[1]!.id, month: prev } }),
      0,
      'само EMPLOYEE',
    );

    const late = await call(h, 'POST', '/api/v1/payroll/punches', {
      cookie: mgr,
      body: { driverId, kind: 'START', at: at(20, '06:00'), reason: 'tardiva' },
    });
    assert.equal(late.status, 409);
    assert.equal(late.json.error, 'MONTH_CLOSED');
    assert.equal(await punch('START', at(25, '06:00')), 'CONFLICT');

    const csv = await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.csv`, { cookie: mgr });
    assert.equal(csv.status, 200);
    assert.match(csv.headers.get('content-type') ?? '', /text\/csv/);
    const text = csv.body.toString('utf8').replace(/^﻿/, '');
    assert.equal(text.split('\r\n')[0], 'matricola;cognome;nome;data;codice;ore');
    assert.ok(text.includes(`"0042";"alfa";"Autista1";${prev}-10;"ORD";8,50`));
    const xlsx = await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.xlsx`, {
      cookie: mgr,
    });
    assert.equal(xlsx.status, 200);
    assert.ok(readZip(xlsx.body).has('xl/worksheets/sheet1.xml'));
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'payroll.export' } }),
    );
    const pdf = await call(h, 'GET', `/api/v1/payroll/drivers/${driverId}/months/${prev}/pdf`, {
      cookie: mgr,
    });
    assert.equal(pdf.status, 200);
    assert.equal(pdf.body.subarray(0, 5).toString(), '%PDF-');

    const phone = await call(h, 'GET', `/api/driver/v1/hours/${prev}`, {
      bearer: dev.accessToken,
      origin: null,
    });
    assert.equal(phone.json.status, 'CLOSED');
    assert.equal(phone.json.version, 1);
    const confirm = (version: number) =>
      sync([{ type: 'MONTH_CONFIRM', month: prev, version, otherEmployer: false }]).then(statuses);
    assert.deepEqual(await confirm(2), ['CONFLICT']);
    assert.deepEqual(
      await sync([
        { type: 'MONTH_DISPUTE', month: prev, version: 1, note: 'Il 12 ho lavorato' },
      ]).then(statuses),
      ['APPLIED'],
    );
    const month = await h.db.workMonth.findFirstOrThrow({ where: { driverId, month: prev } });
    assert.equal(month.status, 'DISPUTED');
    const copy = await call(h, 'GET', `/api/driver/v1/hours/${prev}/pdf`, {
      bearer: dev.accessToken,
      origin: null,
    });
    assert.equal(copy.status, 200, 'копието и при оспорен месец');
    assert.equal(copy.body.subarray(0, 5).toString(), '%PDF-');

    const reopen = (cookie: string, body: unknown) =>
      call(h, 'POST', `/api/v1/payroll/drivers/${driverId}/months/${prev}/reopen`, {
        cookie,
        body,
      });
    assert.equal((await reopen(admin, { reason: 'Contestazione' })).status, 403);
    assert.equal((await reopen(owner, {})).status, 400);
    assert.equal((await reopen(owner, { reason: 'Contestazione del 12' })).status, 200);
    const again = await call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: admin });
    assert.equal(again.status, 200);
    assert.equal(
      await h.db.workMonthClose.count({ where: { workMonth: { driverId, month: prev } } }),
      2,
    );
    assert.deepEqual(await confirm(2), ['APPLIED']);
    const done = await h.db.workMonth.findFirstOrThrow({ where: { driverId, month: prev } });
    assert.equal(done.status, 'CONFIRMED');
    assert.equal(done.otherEmployer, false);
  });

  test('91: ролята PAYROLL — TOTP, само /me и четене на Presenze; всичко друго 403', async () => {
    const add = await call(h, 'POST', '/api/v1/members', {
      cookie: mgr,
      body: {
        email: 'paghe@studio.test',
        name: 'Studio Paghe',
        role: 'PAYROLL',
        password: 'Password-lunga-2026',
      },
    });
    assert.equal(add.status, 403, 'MANAGER не кани');
    const u = await createUser(h, 'paghe@studio.test', { totp: true });
    await h.db.membership.create({ data: { userId: u.id, companyId: A.id, role: 'PAYROLL' } });
    const first = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: u.email, password: u.password },
    });
    assert.equal(first.json.status, 'TOTP_REQUIRED');
    paghe = await login(h, u);

    assert.equal((await call(h, 'GET', '/api/v1/me', { cookie: paghe })).status, 200);
    assert.equal(
      (await call(h, 'GET', `/api/v1/payroll/months/${prev}`, { cookie: paghe })).status,
      200,
    );
    assert.equal(
      (await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.csv`, { cookie: paghe })).status,
      200,
    );
    assert.equal((await call(h, 'GET', '/api/v1/payroll/config', { cookie: paghe })).status, 403);

    const allowed = [
      'GET /me',
      'PATCH /me',
      'GET /payroll/drivers',
      'GET /payroll/months/:month',
      'GET /payroll/months/:month/export.csv',
      'GET /payroll/months/:month/export.xlsx',
      'GET /payroll/drivers/:id/months/:month',
      'GET /payroll/drivers/:id/months/:month/pdf',
      // Отсъствията (инв. 92): консултантът ги чете; модулът е изключен тук → 409, не 403.
      'GET /payroll/absences',
    ];
    const paths = officeRoutePaths(h);
    assert.ok(paths.length > 100, `маршрути: ${paths.length}`);
    for (const p of paths) {
      const [method, path] = p.split(' ') as [string, string];
      const real = path
        .replace(/:month/g, prev)
        .replace(/:[A-Za-z]+/g, driverId)
        .replace(/\*[A-Za-z]+/g, 'x');
      const r = await call(h, method, `/api/v1${real}`, {
        cookie: paghe,
        body: method === 'GET' ? undefined : {},
      });
      if (allowed.includes(p)) assert.notEqual(r.status, 403, p);
      else assert.equal(r.status, 403, `${p} → ${r.status}`);
    }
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

  test('91: срокът — отметките, поправките и месеците се трият след края на месеца + 5 години', async () => {
    const later = new Date(monthRange(shiftMonth(prev, 60)).to.getTime() + 1000);
    assert.ok((await h.db.shiftPunch.count({ where: { driverId } })) > 0);
    const out = await purgeExpired(h.db, later);
    assert.ok((out.shiftPunches ?? 0) > 0);
    assert.equal(await h.db.shiftPunch.count({ where: { driverId } }), 0);
    assert.equal(await h.db.workAdjustment.count({ where: { driverId } }), 0);
    assert.equal(await h.db.workMonth.count({ where: { driverId } }), 0);
  });
});
