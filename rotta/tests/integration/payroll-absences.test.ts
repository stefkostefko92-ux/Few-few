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
});
