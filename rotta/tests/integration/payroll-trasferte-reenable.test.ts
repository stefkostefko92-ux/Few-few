import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { effectiveTrasfertaFixes } from '../../src/payroll/trasferte.js';
import { enabled, startHarness, call, type Harness } from './harness.js';
import {
  acknowledgeInfo,
  hoursOf,
  presenzeCompanies,
  statusesOf,
  syncOps,
} from './payroll-fixture.js';
import { trasferteSteps } from './trasferte-fixture.js';
import { exportData } from './export-fixture.js';

/**
 * Командировките (SPEC инв. 93), вторият преглед: повторното включване, потвърждението от приложение без ревизия
 * на текста и поправките към момента на затварянето.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('Trasferte — повторно включване и поправки към затварянето (М29)', { skip }, () => {
  let h: Harness;
  let c: Awaited<ReturnType<typeof presenzeCompanies>>;
  let s: ReturnType<typeof trasferteSteps>;
  const month = shiftMonth(romeMonth(new Date()), -1);
  const since = () =>
    h.db.payrollConfig
      .findUniqueOrThrow({ where: { companyId: c.A.id } })
      .then((r) => r.trasferteEnabledAt);
  const info = async () =>
    (await hoursOf(h, c.dev, month)).json.info as { version: string; acknowledged: boolean };

  before(async () => {
    h = await startHarness();
    c = await presenzeCompanies(h, 'trrena', 'trrenb');
    s = trasferteSteps(h, c, month);
    await s.depot();
    assert.equal((await s.enable()).status, 200);
    await acknowledgeInfo(h, c.dev, month);
  });
  after(async () => {
    await h?.close();
  });

  test('93: повторно включване при включени командировки не мести деня, от който се смятат', async () => {
    const first = await since();
    const again = await s.enable();
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.deepEqual(await since(), first);
    const audits = await h.db.auditLog.count({
      where: { companyId: c.A.id, action: 'payroll.trasferte_enable' },
    });
    assert.equal(audits, 1, 'без втори запис в одита');
  });

  test('93: включване след изключване иска ново потвърждение; новото потвърждение е след новия ден', async () => {
    const before = await info();
    assert.equal(before.acknowledged, true);
    const firstAck = (await h.db.driver.findUniqueOrThrow({ where: { id: c.driverId } }))
      .trasferteInfoAt;
    assert.equal((await s.reauth('/api/v1/payroll/trasferte/disable')).status, 200);
    assert.equal((await s.enable()).status, 200);
    const after = await info();
    assert.notEqual(after.version, before.version, 'новото включване е в отпечатъка');
    assert.equal(after.acknowledged, false);
    await acknowledgeInfo(h, c.dev, month);
    const second = (await h.db.driver.findUniqueOrThrow({ where: { id: c.driverId } }))
      .trasferteInfoAt;
    const now = await since();
    assert.ok(firstAck && second && now);
    assert.ok(second >= now, 'денят на потвърждението е след последното включване');
  });

  test('93: потвърждение без ревизия на текста (старо приложение) → CONFLICT, не 400', async () => {
    const r = await syncOps(h, c.dev, [
      { type: 'HOURS_INFO_ACK', version: (await info()).version },
    ]);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.deepEqual(statusesOf(r), ['CONFLICT']);
  });

  test('93: листът показва поправките, от които е сметната снимката, не по-късните', async () => {
    await s.backdate();
    const post = await call(h, 'POST', '/api/v1/payroll/trasferte/corrections', {
      cookie: c.mgr,
      body: { driverId: c.driverId, date: s.date(12), awayMin: 600, reason: 'Viaggio a Verona' },
    });
    assert.equal(post.status, 201, JSON.stringify(post.json));
    const created = await h.db.trasfertaCorrection.findFirstOrThrow({
      where: { driverId: c.driverId, voidedAt: null },
    });
    const earlier = new Date(created.createdAt.getTime() - 1000);
    assert.deepEqual(await effectiveTrasfertaFixes(h.db, c.A.id, c.driverId, month, earlier), []);
    const at = await effectiveTrasfertaFixes(h.db, c.A.id, c.driverId, month, created.createdAt);
    assert.deepEqual(
      at.map((f) => [f.date, f.reason]),
      [[s.date(12), 'Viaggio a Verona']],
    );
    // Анулирана след затварянето — към затварянето още важи.
    await h.db.trasfertaCorrection.update({
      where: { id: created.id },
      data: {
        voidedAt: new Date(created.createdAt.getTime() + 5000),
        voidedById: created.createdById,
        voidReason: 'Errore',
      },
    });
    assert.equal(
      (await effectiveTrasfertaFixes(h.db, c.A.id, c.driverId, month, created.createdAt)).length,
      1,
    );
  });

  test('67: пълният износ носи поправките на командировките, и анулираните — с причината', async () => {
    const data = await exportData(h, c.owner);
    const fixes = (data.trasfertaCorrections ?? []) as Record<string, unknown>[];
    assert.equal(fixes.length, 1);
    assert.equal(fixes[0]!.reason, 'Viaggio a Verona');
    assert.equal(fixes[0]!.voidReason, 'Errore');
    assert.equal(fixes[0]!.driverId, c.driverId);
  });
});
