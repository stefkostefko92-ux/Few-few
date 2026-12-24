import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { monthMondays } from '../../src/domain/worktime/time.js';
import { purgeExpired } from '../../src/services/maintenance.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import {
  acknowledgeInfo,
  enablePresenze,
  hoursOf,
  payrollMember,
  putConfig,
  romeAt,
  statusesOf,
  syncOps,
} from './payroll-fixture.js';

/** Presenze на телефона (SPEC инв. 91): информацията с версия, само служителите, друг работодател, поправките. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface Info {
  version: string;
  acknowledged: boolean;
  controller: string;
  contact: string | null;
  consultant: string | null;
  disciplinary: boolean;
  retentionYears: number;
}

describe('Presenze на телефона — правните поправки (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let admin: string;
  let mgr: string;
  let dev: DeviceTokens;
  let dev2: DeviceTokens;
  let driverId: string;
  let driver2: string;
  const prev = shiftMonth(romeMonth(new Date()), -1);
  const at = (day: number, hm: string) => romeAt(prev, day, hm);
  const punch = async (kind: string, when: string, d = dev) =>
    statusesOf(await syncOps(h, d, [{ type: 'SHIFT_PUNCH', kind, at: when }]))[0];
  const info = async (d = dev) => (await hoursOf(h, d, prev)).json.info as Info;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'telefono');
    ({ admin } = await enablePresenze(h, A));
    mgr = await login(h, A.users.MANAGER);
    const disp = await login(h, A.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    driver2 = A.drivers[1]!.id;
    dev = await activateDevice(h, disp, driverId);
    dev2 = await activateDevice(h, disp, driver2);
  });
  after(async () => {
    await h?.close();
  });

  test('91: информацията — данните на фирмата, срокът, версия по данните; промяна → ново потвърждение', async () => {
    const first = await info();
    assert.equal(first.controller, 'Trasporti telefono');
    assert.equal(first.retentionYears, 5);
    assert.equal(first.disciplinary, false);
    assert.equal(first.acknowledged, false);
    await h.db.company.update({ where: { id: A.id }, data: { pec: 'trasporti@pec.test' } });
    const withPec = await info();
    assert.equal(withPec.contact, 'trasporti@pec.test');
    assert.notEqual(withPec.version, first.version, 'данните са в отпечатъка');
    assert.ok(withPec.version.length <= 20);

    await acknowledgeInfo(h, dev, prev);
    assert.equal(await punch('START', at(3, '06:00')), 'APPLIED');
    assert.equal((await putConfig(h, admin, { infoConsultant: 'Studio Paghe Rossi' })).status, 200);
    const changed = await info();
    assert.equal(changed.consultant, 'Studio Paghe Rossi');
    assert.equal(changed.acknowledged, false);
    assert.equal(await punch('END', at(3, '14:00')), 'APPLIED', 'започнатата смяна се довършва');
    assert.equal(
      await punch('START', at(4, '06:00')),
      'CONFLICT',
      'нова смяна — първо информацията',
    );
    await acknowledgeInfo(h, dev, prev);
    assert.equal(await punch('START', at(4, '06:00')), 'APPLIED');
    assert.equal(await punch('END', at(4, '12:00')), 'APPLIED');

    assert.equal((await putConfig(h, admin, { infoNoticeUrl: 'http://x.test' })).status, 400);
    assert.equal((await putConfig(h, admin)).status, 200);
    assert.equal((await info()).consultant, 'Studio Paghe Rossi', 'без поле — стойността остава');
    const cfg = await call(h, 'GET', '/api/v1/payroll/config', { cookie: mgr });
    assert.equal((cfg.json.info as Info).version, (await info()).version, 'офисът вижда същото');
  });

  test('91: само служителите — самонаетият няма „Ore“ и отметки; консултантът не го вижда', async () => {
    const set = await call(h, 'PUT', `/api/v1/payroll/drivers/${driver2}`, {
      cookie: admin,
      body: { payrollCode: null, employment: 'SELF_EMPLOYED' },
    });
    assert.equal(set.status, 200);
    assert.deepEqual((await hoursOf(h, dev2, prev)).json, { enabled: false });
    assert.equal(await punch('START', at(5, '06:00'), dev2), 'CONFLICT');

    const paghe = await payrollMember(h, A, 'telefono');
    const list = await call(h, 'GET', '/api/v1/payroll/drivers', { cookie: paghe });
    const ids = (list.json.drivers as { id: string }[]).map((d) => d.id);
    assert.ok(ids.includes(driverId) && !ids.includes(driver2));
    const grid = await call(h, 'GET', `/api/v1/payroll/months/${prev}`, { cookie: paghe });
    assert.ok(!(grid.json.drivers as { id: string }[]).some((d) => d.id === driver2));
    const detail = (cookie: string) =>
      call(h, 'GET', `/api/v1/payroll/drivers/${driver2}/months/${prev}`, { cookie });
    assert.equal((await detail(paghe)).status, 404);
    assert.equal((await detail(mgr)).status, 200, 'офисът го вижда');
    const all = await call(h, 'GET', '/api/v1/payroll/drivers', { cookie: mgr });
    assert.ok((all.json.drivers as { id: string }[]).some((d) => d.id === driver2));
  });

  test('91: без отметки в приложението (useApp=false) — месецът се вижда, отметка → CONFLICT', async () => {
    assert.equal((await putConfig(h, admin, { useApp: false })).status, 200);
    const r = (await hoursOf(h, dev, prev)).json;
    assert.equal(r.enabled, true);
    assert.equal(r.punches, false);
    assert.equal(r.ccnl, 'LOGISTICA_TRASPORTO_MERCI', 'договорът решава напомнянето за болничния');
    assert.deepEqual(r.nextAllowed, []);
    assert.deepEqual(r.today, []);
    assert.equal(await punch('START', at(6, '06:00')), 'CONFLICT');
    assert.equal((await putConfig(h, admin, { useApp: true })).status, 200);
  });

  test('91: поправките на офиса — шофьорът ги вижда с причината; одитът е без причината', async () => {
    const add = (kind: string, when: string) =>
      call(h, 'POST', '/api/v1/payroll/punches', {
        cookie: mgr,
        body: { driverId, kind, at: when, reason: 'Timbratura dimenticata' },
      });
    const s = await add('START', at(20, '06:00'));
    const e = await add('END', at(20, '14:00'));
    assert.equal(s.status, 201, JSON.stringify(s.json));
    const v = await call(h, 'POST', '/api/v1/payroll/punches/void', {
      cookie: mgr,
      body: { ids: [s.json.id, e.json.id], reason: 'Giorno di riposo' },
    });
    assert.equal(v.status, 200, JSON.stringify(v.json));
    const adj = await call(h, 'POST', '/api/v1/payroll/adjustments', {
      cookie: mgr,
      body: {
        driverId,
        date: `${prev}-21`,
        category: 'WORK',
        minutes: 30,
        reason: 'Attesa al carico',
      },
    });
    assert.equal(adj.status, 201);
    await call(h, 'POST', `/api/v1/payroll/adjustments/${String(adj.json.id)}/void`, {
      cookie: mgr,
      body: { reason: 'Inserita due volte' },
    });

    const list = (await hoursOf(h, dev, prev)).json.corrections as {
      type: string;
      reason: string;
      minutes: number | null;
    }[];
    assert.deepEqual(
      list.map((c) => `${c.type}:${c.reason}`),
      [
        'PUNCH_ADDED:Timbratura dimenticata',
        'PUNCH_VOIDED:Giorno di riposo',
        'PUNCH_ADDED:Timbratura dimenticata',
        'PUNCH_VOIDED:Giorno di riposo',
        'ADJUSTMENT:Attesa al carico',
        'ADJUSTMENT_VOIDED:Inserita due volte',
      ],
    );
    const logs = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { startsWith: 'payroll.' } },
    });
    for (const l of logs) {
      assert.equal(JSON.stringify(l.meta ?? {}).includes('"reason"'), false, l.action);
    }
  });

  test('91: друг работодател — часовете по седмици, проверката, сметката на лимитите, срокът', async () => {
    const close = await call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: admin });
    assert.equal(close.status, 200);
    const version = (await hoursOf(h, dev, prev)).json.version as number;
    const mondays = monthMondays(prev);
    const week = mondays[1]!;
    const confirm = (extra: Record<string, unknown>) =>
      syncOps(h, dev, [{ type: 'MONTH_CONFIRM', month: prev, version, ...extra }]);
    assert.equal((await confirm({ otherEmployer: true })).status, 400, 'без часовете');
    assert.equal(
      (await confirm({ otherEmployer: false, otherWeeks: [{ monday: week, minutes: 60 }] })).status,
      400,
    );
    assert.equal(
      (await confirm({ otherEmployer: true, otherWeeks: [{ monday: week, minutes: 4300 }] }))
        .status,
      400,
    );
    const outside = shiftMonth(prev, 2) + '-01';
    assert.deepEqual(
      statusesOf(
        await confirm({ otherEmployer: true, otherWeeks: [{ monday: outside, minutes: 60 }] }),
      ),
      ['CONFLICT'],
    );
    assert.deepEqual(
      statusesOf(
        await confirm({ otherEmployer: true, otherWeeks: [{ monday: week, minutes: 3500 }] }),
      ),
      ['APPLIED'],
    );
    const r = (await hoursOf(h, dev, prev)).json;
    assert.equal(r.status, 'CONFIRMED');
    const weeks = r.weeks as { monday: string; otherMinutes: number | null }[];
    assert.deepEqual(
      weeks.map((w) => w.monday),
      mondays,
    );
    assert.equal(weeks.find((w) => w.monday === week)?.otherMinutes, 3500);
    assert.equal(weeks.find((w) => w.monday !== week)?.otherMinutes, null);

    const detail = await call(h, 'GET', `/api/v1/payroll/drivers/${driverId}/months/${prev}`, {
      cookie: mgr,
    });
    const w = (
      detail.json.result as { weeks: { monday: string; otherMin: number; warnings: string[] }[] }
    ).weeks.find((x) => x.monday === week);
    assert.equal(w?.otherMin, 3500);
    assert.ok(w?.warnings.includes('WEEK_OVER_60'), 'над 60 ч с другия работодател');

    const row = await h.db.otherEmployerWeek.findFirstOrThrow({ where: { driverId } });
    assert.ok(row.purgeAt.getUTCFullYear() >= new Date().getUTCFullYear() + 4);
    const far = new Date(row.purgeAt.getTime() + 1);
    const purged = await purgeExpired(h.db, far);
    assert.ok((purged.otherEmployerWeeks ?? 0) >= 1);
    assert.equal(await h.db.otherEmployerWeek.count({ where: { driverId } }), 0);
  });
});
