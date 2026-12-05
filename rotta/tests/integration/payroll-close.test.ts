import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  enabled,
  startHarness,
  createUser,
  login,
  call,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { monthRange, romeMonth, shiftMonth } from '../../src/domain/month.js';
import { purgeExpired } from '../../src/services/maintenance.js';
import { readZip } from '../zip-read.js';
import { officeRoutePaths } from './route-walk.js';
import {
  acknowledgeInfo,
  presenzeCompanies,
  romeAt,
  statusesOf,
  syncOps,
} from './payroll-fixture.js';

/** Presenze (SPEC инв. 91): затваряне, износ, потвърждение и оспорване, ролята PAYROLL и срокът за пазене. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('часовете за заплатите — затваряне и износ (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let dev: DeviceTokens;
  let driverId: string;
  const cur = romeMonth(new Date());
  const prev = shiftMonth(cur, -1);
  /** Момент в миналия месец по римско време. */
  const at = (day: number, hm: string): string => romeAt(prev, day, hm);
  const sync = (ops: Record<string, unknown>[]) => syncOps(h, dev, ops);
  const statuses = statusesOf;
  const punch = async (kind: string, when: string) =>
    statuses(await sync([{ type: 'SHIFT_PUNCH', kind, at: when }]))[0];
  let paghe: string;

  before(async () => {
    h = await startHarness();
    ({ A, owner, admin, mgr, dev, driverId } = await presenzeCompanies(h, 'alfa', 'beta'));
    // Денят 10: 06:00–15:00 с 30 мин. пауза (8 ч 30 мин.); денят 11: 06:00–14:00 — както в payroll-punches.test.ts.
    await acknowledgeInfo(h, dev, prev);
    for (const [kind, when] of [
      ['START', at(10, '06:00')],
      ['BREAK_START', at(10, '10:00')],
      ['BREAK_END', at(10, '10:30')],
      ['END', at(10, '15:00')],
      ['START', at(11, '06:00')],
      ['END', at(11, '14:00')],
    ] as const) {
      assert.equal(await punch(kind, when), 'APPLIED');
    }
  });
  after(async () => {
    await h?.close();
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
      // Поканите за членство са за неговия акаунт, не за данни на фирмата (инв. 44).
      'POST /me/invitations/:id/accept',
      'POST /me/invitations/:id/decline',
      'GET /payroll/drivers',
      'GET /payroll/months/:month',
      'GET /payroll/months/:month/export.csv',
      'GET /payroll/months/:month/export.xlsx',
      'GET /payroll/drivers/:id/months/:month',
      'GET /payroll/drivers/:id/months/:month/pdf',
      // Отсъствията (инв. 92) и командировките (инв. 93): консултантът ги чете; модулите са изключени тук → 409.
      'GET /payroll/absences',
      'GET /payroll/drivers/:id/months/:month/trasferte',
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
