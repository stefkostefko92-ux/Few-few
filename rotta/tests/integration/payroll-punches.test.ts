import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  call,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { monthRange, romeMonth, shiftMonth } from '../../src/domain/month.js';
import { HOURS_INFO_TEXT, HOURS_INFO_TEXT_REV } from '../../src/payroll/info.js';
import { presenzeCompanies, romeAt, statusesOf, syncOps } from './payroll-fixture.js';

/** Presenze (SPEC инв. 91): отметките на телефона и на офиса, поправките, решетката и денят. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('часовете за заплатите — отметки (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let mgr: string;
  let disp: string;
  let mgrB: string;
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

  before(async () => {
    h = await startHarness();
    ({ A, B, mgr, disp, mgrB, dev, driverId } = await presenzeCompanies(h, 'alfa', 'beta'));
  });
  after(async () => {
    await h?.close();
  });

  test('91: отметката — информация преди първата, редът, бъдещето, позиция → 400, срок 5 години', async () => {
    assert.equal(await punch('START', at(10, '06:00')), 'CONFLICT', 'без информацията');
    assert.deepEqual(
      await sync([{ type: 'HOURS_INFO_ACK', version: 'stara', textRev: HOURS_INFO_TEXT_REV }]).then(
        statuses,
      ),
      ['CONFLICT'],
    );
    const hours = await call(h, 'GET', `/api/driver/v1/hours/${prev}`, {
      bearer: dev.accessToken,
      origin: null,
    });
    const info = hours.json.info as { version: string; acknowledged: boolean };
    assert.equal(info.acknowledged, false);
    assert.ok(info.version.startsWith(`${HOURS_INFO_TEXT}:`));
    assert.deepEqual(
      await sync([
        { type: 'HOURS_INFO_ACK', version: HOURS_INFO_TEXT, textRev: HOURS_INFO_TEXT_REV },
      ]).then(statuses),
      ['CONFLICT'],
      'без отпечатъка на данните',
    );
    assert.deepEqual(
      await sync([
        { type: 'HOURS_INFO_ACK', version: info.version, textRev: HOURS_INFO_TEXT_REV - 1 },
      ]).then(statuses),
      ['CONFLICT'],
      'приложение с по-стар текст на информацията',
    );
    assert.deepEqual(
      await sync([
        { type: 'HOURS_INFO_ACK', version: info.version, textRev: HOURS_INFO_TEXT_REV },
      ]).then(statuses),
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

  test('91: редът се пази и спрямо следващата отметка след седмицата — без смяна от две седмици', async () => {
    const add = (kind: string, when: string) =>
      call(h, 'POST', '/api/v1/payroll/punches', {
        cookie: mgr,
        body: { driverId, kind, at: when, reason: 'Timbratura dal foglio' },
      });
    assert.equal((await add('START', at(25, '06:00'))).status, 201);
    assert.equal((await add('END', at(25, '15:00'))).status, 201);
    // START на 14-о без END: в седмицата около него редът е верен, но START на 25-о след него вече не е.
    const lone = await add('START', at(14, '06:00'));
    assert.equal(lone.status, 409, JSON.stringify(lone.json));
    assert.equal(lone.json.error, 'PUNCH_ORDER');
    // Анулиран END на 11-о оставя смяната отворена до START на 25-о.
    const end11 = await h.db.shiftPunch.findFirstOrThrow({
      where: { driverId, kind: 'END', voidedAt: null, at: new Date(at(11, '14:00')) },
    });
    const v = await call(h, 'POST', '/api/v1/payroll/punches/void', {
      cookie: mgr,
      body: { ids: [end11.id], reason: 'Errore' },
    });
    assert.equal(v.status, 409, JSON.stringify(v.json));
    assert.equal(v.json.error, 'PUNCH_ORDER');
    const days = await call(h, 'GET', `/api/v1/payroll/drivers/${driverId}/months/${prev}`, {
      cookie: mgr,
    });
    const rows = (days.json.result as { days: { date: string; workMin: number }[] }).days;
    assert.equal(rows.find((d) => d.date === `${prev}-25`)?.workMin, 540);
    assert.equal(rows.find((d) => d.date === `${prev}-14`)?.workMin, 0);
  });
});
