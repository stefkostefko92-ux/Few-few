import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  currentTotp,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import {
  acknowledgeInfo,
  enableAbsences,
  enablePresenze,
  hoursOf,
  statusesOf,
  syncOps,
  type AbsenceJson,
} from './payroll-fixture.js';

/**
 * Отсъствията от офиса (SPEC инв. 92): въвеждане, решение и отмяна, застъпване, не-служител, чужда фирма, тригерът
 * в базата и изключването на модула. Включването, телефонът и видът — в payroll-absences.test.ts.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('Assenze — офисът и изключването (М28)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let dev: DeviceTokens;
  let d2: string;
  const next = shiftMonth(romeMonth(new Date()), 1);
  const at = (day: number) => `${next}-${String(day).padStart(2, '0')}`;
  const list = (cookie: string) =>
    call(h, 'GET', `/api/v1/payroll/absences?month=${next}`, { cookie });
  const absencesOf = (r: { json: Record<string, unknown> }) => r.json.absences as AbsenceJson[];
  const create = (body: Record<string, unknown>, cookie = admin) =>
    call(h, 'POST', '/api/v1/payroll/absences', { cookie, body });
  const auditText = async () =>
    JSON.stringify(
      await h.db.auditLog.findMany({
        where: { companyId: A.id, action: { startsWith: 'payroll.absence' } },
        select: { meta: true, action: true },
      }),
    );

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'assenzeoff');
    B = await seedCompany(h, 'assenzeoffb');
    ({ owner, admin } = await enablePresenze(h, A));
    mgr = await login(h, A.users.MANAGER);
    d2 = A.drivers[1]!.id;
    dev = await activateDevice(h, await login(h, A.users.DISPATCHER), A.drivers[0]!.id);
    await enableAbsences(h, A, owner);
    await acknowledgeInfo(h, dev, next);
  });
  after(async () => {
    await h?.close();
  });

  test('92: офисът — въвеждане, решение, отмяна, застъпване, не-служител, чужда фирма, тригерът', async () => {
    const byMgr = await create(
      { driverId: d2, kind: 'CONGEDO', fromDate: at(12), toDate: at(12) },
      mgr,
    );
    assert.equal(byMgr.status, 403);
    const made = await create({ driverId: d2, kind: 'CONGEDO', fromDate: at(12), toDate: at(12) });
    assert.equal(made.status, 201, JSON.stringify(made.json));
    const congedo = made.json.absence as AbsenceJson;
    assert.equal(congedo.status, 'APPROVED');
    assert.equal(congedo.origin, 'OFFICE');
    const overlap = await create({ driverId: d2, kind: 'FERIE', fromDate: at(11), toDate: at(13) });
    assert.equal(overlap.status, 409);
    assert.equal(overlap.json.error, 'ABSENCE_OVERLAP');
    const proto = await create({
      driverId: d2,
      kind: 'FERIE',
      fromDate: at(20),
      toDate: at(20),
      protocol: 'ABC123',
    });
    assert.equal(proto.status, 400);
    assert.equal(proto.json.error, 'PROTOCOL_NOT_ALLOWED');
    await h.db.driver.update({ where: { id: d2 }, data: { employment: 'SELF_EMPLOYED' } });
    const notEmployee = await create({
      driverId: d2,
      kind: 'FERIE',
      fromDate: at(20),
      toDate: at(20),
    });
    assert.equal(notEmployee.status, 409);
    assert.equal(notEmployee.json.error, 'NOT_EMPLOYEE');
    await h.db.driver.update({ where: { id: d2 }, data: { employment: 'EMPLOYEE' } });

    // Заявка от телефона → решение на офиса → отмяна.
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          {
            type: 'ABSENCE_REQUEST',
            kind: 'PERMESSO',
            fromDate: at(22),
            toDate: at(22),
            minutes: 90,
          },
        ]),
      ),
      ['APPLIED'],
    );
    const req = absencesOf(await list(admin)).find(
      (a) => a.fromDate === at(22) && a.status === 'REQUESTED',
    );
    assert.ok(req);
    const decide = (id: string, approve: boolean, cookie = admin) =>
      call(h, 'POST', `/api/v1/payroll/absences/${id}/decide`, { cookie, body: { approve } });
    const cancel = (id: string, cookie = admin) =>
      call(h, 'POST', `/api/v1/payroll/absences/${id}/cancel`, { cookie });
    assert.equal((await decide(req.id, true, mgr)).status, 403);
    const ok = await decide(req.id, true);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.absence as AbsenceJson).status, 'APPROVED');
    const again = await decide(req.id, false);
    assert.equal(again.status, 409);
    assert.equal(again.json.error, 'NOT_REQUESTED');
    // Шофьорът не отменя одобрено и не пипа чуждо.
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          { type: 'ABSENCE_CANCEL', absenceId: req.id },
          { type: 'ABSENCE_CANCEL', absenceId: congedo.id },
        ]),
      ),
      ['CONFLICT', 'NOT_FOUND'],
    );
    const gone = await cancel(req.id);
    assert.equal(gone.status, 200);
    assert.equal((gone.json.absence as AbsenceJson).status, 'CANCELLED');
    const twice = await cancel(req.id);
    assert.equal(twice.status, 409);
    assert.equal(twice.json.error, 'NOT_ACTIVE');

    // Чужда фирма → 404.
    const { owner: ownerB, admin: adminB } = await enablePresenze(h, B);
    await enableAbsences(h, B, ownerB);
    assert.equal((await decide(congedo.id, false, adminB)).status, 404);
    assert.equal((await cancel(congedo.id, adminB)).status, 404);
    const foreignDriver = await create({
      driverId: B.drivers[0]!.id,
      kind: 'FERIE',
      fromDate: at(3),
      toDate: at(3),
    });
    assert.equal(foreignDriver.status, 404);

    // Базата пуска само смяната на състоянието по реда.
    await assert.rejects(
      h.db.absence.update({
        where: { id: congedo.id },
        data: { fromDate: new Date(`${at(1)}T00:00:00Z`) },
      }),
    );
    await assert.rejects(
      h.db.absence.update({ where: { id: req.id }, data: { status: 'APPROVED' } }),
      'CANCELLED е крайно',
    );
    const text = await auditText();
    assert.ok(!text.includes('CONGEDO') && !text.includes(at(12)), 'одитът — само идентификатори');
  });

  test('92: изключване — само OWNER; маршрутите → 409, записите остават; изключен Presenze ги изключва', async () => {
    const reauth = {
      password: A.users.OWNER.password,
      totpCode: currentTotp(A.users.OWNER),
    };
    assert.equal(
      (await call(h, 'POST', '/api/v1/payroll/absences/disable', { cookie: admin, body: reauth }))
        .status,
      403,
    );
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const off = await call(h, 'POST', '/api/v1/payroll/absences/disable', {
      cookie: owner,
      body: { password: A.users.OWNER.password, totpCode: currentTotp(A.users.OWNER) },
    });
    assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.equal((await list(admin)).json.error, 'ABSENCES_OFF');
    assert.ok((await h.db.absence.count({ where: { companyId: A.id } })) > 0, 'записите остават');
    assert.equal((await hoursOf(h, dev, next)).json.absences, null);

    await enableAbsences(h, A, owner);
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const presenzeOff = await call(h, 'POST', '/api/v1/payroll/disable', {
      cookie: owner,
      body: { password: A.users.OWNER.password, totpCode: currentTotp(A.users.OWNER) },
    });
    assert.equal(presenzeOff.status, 200);
    const cfg = await h.db.payrollConfig.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(cfg.absencesEnabledAt, null, 'новото включване на Presenze не връща отсъствията');
  });
});
