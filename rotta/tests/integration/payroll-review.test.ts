import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { lastDayOf } from '../../src/domain/worktime/time.js';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { openStream, until } from './office-stream.js';
import { acknowledgeInfo, enablePresenze, romeAt, statusesOf, syncOps } from './payroll-fixture.js';

/** Presenze в офиса (SPEC инв. 91): поправките от ревюто на Кодаджията. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface GridDay {
  date: string;
  workMin: number;
}
interface GridRow {
  id: string;
  days: GridDay[];
}

describe('Presenze в офиса — поправките от ревюто (М27)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let disp: string;
  let dev: DeviceTokens;
  let driverId: string;
  const cur = romeMonth(new Date());
  const prev = shiftMonth(cur, -1);
  const prev2 = shiftMonth(cur, -2);

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'ufficio');
    ({ owner, admin } = await enablePresenze(h, A));
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    driverId = A.drivers[0]!.id;
    dev = await activateDevice(h, disp, driverId);
    await acknowledgeInfo(h, dev, prev);
  });
  after(async () => {
    await h?.close();
  });

  test('91: смяна през края на месеца — END в следващия я затваря, без OPEN_SHIFT', async () => {
    const last = Number(lastDayOf(prev2).slice(8));
    const ops = [
      { type: 'SHIFT_PUNCH', kind: 'START', at: romeAt(prev2, last, '22:00') },
      { type: 'SHIFT_PUNCH', kind: 'END', at: romeAt(prev, 1, '06:00') },
    ];
    assert.deepEqual(statusesOf(await syncOps(h, dev, ops)), ['APPLIED', 'APPLIED']);
    const detail = await call(h, 'GET', `/api/v1/payroll/drivers/${driverId}/months/${prev2}`, {
      cookie: mgr,
    });
    const days = (
      detail.json.result as { days: { date: string; workMin: number; warnings: string[] }[] }
    ).days;
    const end = days.find((d) => d.date === lastDayOf(prev2));
    assert.equal(end?.workMin, 120);
    assert.equal(end?.warnings.includes('OPEN_SHIFT'), false);
    const grid = await call(h, 'GET', `/api/v1/payroll/months/${prev}`, { cookie: mgr });
    const row = (grid.json.drivers as GridRow[]).find((d) => d.id === driverId);
    assert.equal(row?.days.find((d) => d.date === `${prev}-01`)?.workMin, 360);
  });

  test('91: износът — само когато всички служители са затворени, иначе 409 NOT_CLOSED', async () => {
    const csv = () => call(h, 'GET', `/api/v1/payroll/months/${prev2}/export.csv`, { cookie: mgr });
    assert.equal((await csv()).status, 409);
    assert.equal(
      (await call(h, 'POST', `/api/v1/payroll/months/${prev2}/close`, { cookie: admin })).status,
      200,
    );
    assert.equal((await csv()).status, 200);
    const reopen = await call(
      h,
      'POST',
      `/api/v1/payroll/drivers/${A.drivers[1]!.id}/months/${prev2}/reopen`,
      { cookie: owner, body: { reason: 'Verifica ore' } },
    );
    assert.equal(reopen.status, 200);
    const open = await csv();
    assert.equal(open.status, 409);
    assert.equal(open.json.error, 'NOT_CLOSED');
    const xlsx = await call(h, 'GET', `/api/v1/payroll/months/${prev2}/export.xlsx`, {
      cookie: mgr,
    });
    assert.equal(xlsx.status, 409);
  });

  test('91: SSE — събитието за часовете стига до MANAGER, не и до DISPATCHER', async () => {
    const m = await openStream(h, mgr);
    const d = await openStream(h, disp);
    try {
      assert.equal(m.status, 200);
      assert.equal(d.status, 200);
      const adj = await call(h, 'POST', '/api/v1/payroll/adjustments', {
        cookie: mgr,
        body: { driverId, date: `${prev}-10`, category: 'WORK', minutes: 15, reason: 'Attesa' },
      });
      assert.equal(adj.status, 201);
      assert.ok(await until(() => m.events.some((e) => e.type === 'payroll')));
      // Контролно събитие, което DISPATCHER получава: щом е стигнало, payroll преди него вече би бил там.
      await createTrip(h, mgr, driverId);
      assert.ok(await until(() => d.events.some((e) => e.type === 'trip')));
      assert.equal(
        d.events.some((e) => e.type === 'payroll'),
        false,
      );
    } finally {
      m.close();
      d.close();
    }
  });

  test('91: старият месец с тахограф не се отваря наново — TACHO_EXPIRED; само с отметки — да', async () => {
    const old = shiftMonth(cur, -15);
    await h.db.tachoActivity.create({
      data: {
        companyId: A.id,
        driverId,
        start: new Date(romeAt(old, 10, '08:00')),
        end: new Date(romeAt(old, 10, '10:00')),
        kind: 'DRIVING',
        purgeAt: new Date(Date.now() + 86_400_000),
      },
    });
    assert.equal(
      (await call(h, 'POST', `/api/v1/payroll/months/${old}/close`, { cookie: admin })).status,
      200,
    );
    const reopen = (id: string) =>
      call(h, 'POST', `/api/v1/payroll/drivers/${id}/months/${old}/reopen`, {
        cookie: owner,
        body: { reason: 'Verifica ore' },
      });
    const r = await reopen(driverId);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'TACHO_EXPIRED');
    assert.equal((await reopen(A.drivers[1]!.id)).status, 200, 'без тахограф');
  });
});
