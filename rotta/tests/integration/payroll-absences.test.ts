import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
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
  payrollMember,
  statusesOf,
  syncOps,
  type AbsenceJson,
} from './payroll-fixture.js';

/**
 * Отсъствията (SPEC инв. 92): отделно включване, операциите на телефона, видът — шифрован и само за OWNER, ADMIN,
 * PAYROLL и шофьора; одитът — без вида, датите и протокола; базата пуска само смяна на състоянието.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const PUC = 'PUC-7781234';

describe('Assenze — включване, телефон и офис (М28)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let disp: string;
  let paghe: string;
  let dev: DeviceTokens;
  let d1: string;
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
    A = await seedCompany(h, 'assenze');
    B = await seedCompany(h, 'assenzeb');
    ({ owner, admin } = await enablePresenze(h, A));
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    paghe = await payrollMember(h, A, 'assenze');
    d1 = A.drivers[0]!.id;
    d2 = A.drivers[1]!.id;
    dev = await activateDevice(h, disp, d1);
  });
  after(async () => {
    await h?.close();
  });

  test('92: изключени — 409 ABSENCES_OFF, телефонът CONFLICT и absences: null; включва само OWNER', async () => {
    const off = await list(admin);
    assert.equal(off.status, 409);
    assert.equal(off.json.error, 'ABSENCES_OFF');
    const before = (await hoursOf(h, dev, next)).json;
    assert.equal(before.absences, null);
    await acknowledgeInfo(h, dev, next);
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          { type: 'ABSENCE_REQUEST', kind: 'FERIE', fromDate: at(5), toDate: at(6) },
        ]),
      ),
      ['CONFLICT'],
    );

    const body = (u: SeedCompany['users']['OWNER'], version = CONTRACT_VERSION) => ({
      acceptContractVersion: version,
      password: u.password,
      totpCode: currentTotp(u),
    });
    const byAdmin = await call(h, 'POST', '/api/v1/payroll/absences/enable', {
      cookie: admin,
      body: body(A.users.ADMIN),
    });
    assert.equal(byAdmin.status, 403);
    const wrong = await call(h, 'POST', '/api/v1/payroll/absences/enable', {
      cookie: owner,
      body: body(A.users.OWNER, '2000-01.1'),
    });
    assert.equal(wrong.status, 409);
    assert.equal(wrong.json.error, 'CONTRACT_VERSION');
    const badPw = await call(h, 'POST', '/api/v1/payroll/absences/enable', {
      cookie: owner,
      body: { ...body(A.users.OWNER), password: 'sbagliata-lunga' },
    });
    assert.equal(badPw.status, 401);
    // Без включен Presenze отсъствията не тръгват.
    const ownerB = await login(h, B.users.OWNER);
    const noPresenze = await call(h, 'POST', '/api/v1/payroll/absences/enable', {
      cookie: ownerB,
      body: body(B.users.OWNER),
    });
    assert.equal(noPresenze.status, 409);
    assert.equal(noPresenze.json.error, 'PRESENZE_OFF');

    await enableAbsences(h, A, owner);
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: A.id, action: 'payroll.absences_enable' } }),
      1,
    );
    const cfg = await call(h, 'GET', '/api/v1/payroll/config', { cookie: mgr });
    assert.deepEqual(cfg.json.absences, { enabled: true, contractVersion: CONTRACT_VERSION });
    // Информацията за шофьора се сменя: казва, че се записват отсъствия → ново „Ho letto“.
    const after = (await hoursOf(h, dev, next)).json;
    const info = after.info as { version: string; absences: boolean; acknowledged: boolean };
    assert.equal(info.absences, true);
    assert.notEqual(info.version, (before.info as { version: string }).version);
    assert.equal(info.acknowledged, false);
    assert.deepEqual(after.absences, []);
  });

  test('92: телефонът — заявка за отпуск, болничен с протокол, отмяна на своята заявка', async () => {
    // Без потвърдена нова информация — нищо.
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          { type: 'ABSENCE_REQUEST', kind: 'FERIE', fromDate: at(5), toDate: at(6) },
        ]),
      ),
      ['CONFLICT'],
    );
    await acknowledgeInfo(h, dev, next);
    const r = await syncOps(h, dev, [
      { type: 'ABSENCE_REQUEST', kind: 'FERIE', fromDate: at(5), toDate: at(6) },
      {
        type: 'MALATTIA_NOTICE',
        kind: 'MALATTIA',
        fromDate: at(10),
        toDate: at(11),
        protocol: PUC,
      },
      // Застъпва отпуска; минути при няколко дни; протокол извън болничния — по правилата.
      { type: 'ABSENCE_REQUEST', kind: 'PERMESSO', fromDate: at(6), toDate: at(6), minutes: 120 },
      { type: 'ABSENCE_REQUEST', kind: 'PERMESSO', fromDate: at(20), toDate: at(21), minutes: 60 },
    ]);
    assert.deepEqual(statusesOf(r), ['APPLIED', 'APPLIED', 'CONFLICT', 'CONFLICT']);
    // Болничният не е заявка за отпуск: видът му не минава през ABSENCE_REQUEST (400 за целия пакет).
    const wrongKind = await syncOps(h, dev, [
      { type: 'ABSENCE_REQUEST', kind: 'MALATTIA', fromDate: at(25), toDate: at(25) },
    ]);
    assert.equal(wrongKind.status, 400);
    const noDiagnosis = await syncOps(h, dev, [
      { type: 'MALATTIA_NOTICE', kind: 'MALATTIA', fromDate: at(25), toDate: at(25), note: 'x' },
    ]);
    assert.equal(noDiagnosis.status, 400, 'поле за бележка няма');

    const mine = (await hoursOf(h, dev, next)).json.absences as AbsenceJson[];
    const ferie = mine.find((a) => a.kind === 'FERIE');
    const sick = mine.find((a) => a.kind === 'MALATTIA');
    assert.equal(ferie?.status, 'REQUESTED');
    assert.equal(ferie?.origin, 'DRIVER');
    assert.equal(sick?.status, 'APPROVED', 'болничният се съобщава, не се одобрява');
    assert.equal(sick?.protocol, true);
    assert.ok(!JSON.stringify(mine).includes(PUC), 'номерът на протокола не се връща към телефона');
    // Текущият месец показва и следващите: заявката за следващия месец се вижда и се отменя още сега.
    const now = (await hoursOf(h, dev, romeMonth(new Date()))).json.absences as AbsenceJson[];
    assert.deepEqual(now.map((a) => a.id).sort(), mine.map((a) => a.id).sort());
    // Минал месец — само своите записи в него.
    const past = (await hoursOf(h, dev, shiftMonth(romeMonth(new Date()), -1))).json
      .absences as AbsenceJson[];
    assert.deepEqual(past, []);

    // В покой видът и протоколът са шифровани.
    const rows = await h.db.absence.findMany({ where: { driverId: d1 } });
    assert.equal(rows.length, 2);
    for (const row of rows) {
      assert.ok(!row.kindEnc.includes('MALATTIA') && !row.kindEnc.includes('FERIE'));
      assert.ok(!(row.protocolEnc ?? '').includes(PUC));
    }

    const done = await syncOps(h, dev, [
      { type: 'ABSENCE_CANCEL', absenceId: ferie!.id },
      { type: 'ABSENCE_CANCEL', absenceId: sick!.id },
      { type: 'ABSENCE_CANCEL', absenceId: randomUUID() },
    ]);
    assert.deepEqual(statusesOf(done), ['APPLIED', 'CONFLICT', 'NOT_FOUND']);
    const text = await auditText();
    for (const secret of ['MALATTIA', 'FERIE', PUC, at(10)]) {
      assert.ok(!text.includes(secret), `одитът без ${secret}`);
    }
  });

  test('92: видът — само OWNER, ADMIN и PAYROLL; MANAGER без него; DISPATCHER 403; четенето е в одита', async () => {
    const byAdmin = absencesOf(await list(admin));
    const sick = byAdmin.find((a) => a.kind === 'MALATTIA');
    assert.equal(sick?.protocol, PUC);
    assert.equal(sick?.driverId, d1);

    const reads = () =>
      h.db.auditLog.count({
        where: { companyId: A.id, action: 'payroll.absence_read', subjectDriverId: d1 },
      });
    const before = await reads();
    const byPaghe = await list(paghe);
    assert.equal(byPaghe.status, 200);
    assert.ok(absencesOf(byPaghe).some((a) => a.kind === 'MALATTIA'));
    assert.equal(await reads(), before + 1);

    const byMgr = await list(mgr);
    assert.equal(byMgr.status, 200);
    assert.ok(absencesOf(byMgr).length >= 1);
    // Само одобрените и само периодът: видът, състоянието и произходът биха издали болничния.
    for (const a of absencesOf(byMgr)) {
      assert.deepEqual(
        Object.keys(a).sort(),
        ['driverId', 'fromDate', 'id', 'minutes', 'toDate'],
        'MANAGER вижда само „Assente“',
      );
    }
    assert.ok(!JSON.stringify(byMgr.json).includes('MALATTIA'));
    assert.equal((await list(disp)).status, 403);
    // Консултантът само чете.
    const pagheWrite = await create(
      { driverId: d2, kind: 'FERIE', fromDate: at(3), toDate: at(3) },
      paghe,
    );
    assert.equal(pagheWrite.status, 403);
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
