import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { isWorkDay } from '../../src/domain/worktime/absence.js';
import { datesBetween, lastDayOf } from '../../src/domain/worktime/time.js';
import { readTarGz } from '../../src/export/tar.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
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
import { commessaBody } from './commesse-fixtures.js';
import {
  PAYROLL_CONFIG,
  acknowledgeInfo,
  enableAbsences,
  enablePresenze,
  payrollMember,
  statusesOf,
  syncOps,
  type AbsenceJson,
} from './payroll-fixture.js';

/**
 * Отсъствията в месеца (SPEC инв. 92): денят, снимката без вида, износът с кода на вида, затвореният месец,
 * календарът за „Piano“, предупреждението DRIVER_ABSENT, пълният износ и срокът.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('Assenze — месецът, износът и планът (М28)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let owner: string;
  let admin: string;
  let mgr: string;
  let disp: string;
  let paghe: string;
  let dev: DeviceTokens;
  let d1: string;
  let d2: string;
  const prev = shiftMonth(romeMonth(new Date()), -1);
  const workDays = datesBetween(`${prev}-01`, lastDayOf(prev)).filter((d) => isWorkDay(d, 5, null));
  const [w1, w2, w3] = workDays as [string, string, string];
  const create = (body: Record<string, unknown>) =>
    call(h, 'POST', '/api/v1/payroll/absences', { cookie: admin, body });
  const list = async () =>
    (await call(h, 'GET', `/api/v1/payroll/absences?month=${prev}`, { cookie: admin })).json
      .absences as AbsenceJson[];

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'assmese');
    ({ owner, admin } = await enablePresenze(h, A, {
      codes: { ...PAYROLL_CONFIG.codes, FERIE: 'FER', MALATTIA: 'MAL' },
    }));
    await enableAbsences(h, A, owner);
    mgr = await login(h, A.users.MANAGER);
    disp = await login(h, A.users.DISPATCHER);
    paghe = await payrollMember(h, A, 'assmese');
    d1 = A.drivers[0]!.id;
    d2 = A.drivers[1]!.id;
    dev = await activateDevice(h, disp, d1);
  });
  after(async () => {
    await h?.close();
  });

  test('92: одобреното влиза в деня; заявката — не; месецът без вида', async () => {
    assert.equal(
      (await create({ driverId: d1, kind: 'FERIE', fromDate: w1, toDate: w1 })).status,
      201,
    );
    const sick = await create({
      driverId: d1,
      kind: 'MALATTIA',
      fromDate: w2,
      toDate: w2,
      protocol: 'PUC-55501',
    });
    assert.equal(sick.status, 201, JSON.stringify(sick.json));
    await acknowledgeInfo(h, dev, prev);
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          { type: 'ABSENCE_REQUEST', kind: 'PERMESSO', fromDate: w3, toDate: w3, minutes: 60 },
        ]),
      ),
      ['APPLIED'],
    );
    const m = await call(h, 'GET', `/api/v1/payroll/drivers/${d1}/months/${prev}`, {
      cookie: admin,
    });
    assert.equal(m.status, 200);
    const result = m.json.result as {
      days: { date: string; absenceMin: number }[];
      absences: { date: string; minutes: number }[];
    };
    const dayOf = (d: string) => result.days.find((x) => x.date === d)?.absenceMin;
    assert.equal(dayOf(w1), 468);
    assert.equal(dayOf(w2), 468);
    assert.equal(dayOf(w3), 0, 'заявката не влиза, докато не е одобрена');
    assert.deepEqual(
      result.absences.map((a) => [a.date, a.minutes]),
      [
        [w1, 468],
        [w2, 468],
      ],
    );
    const text = JSON.stringify(m.json);
    assert.ok(!text.includes('FERIE') && !text.includes('MALATTIA'), 'денят — без вида');
  });

  test('92: затварянето — снимката без вида; CSV с кода на вида; MANAGER без износ', async () => {
    const closed = await call(h, 'POST', `/api/v1/payroll/months/${prev}/close`, { cookie: admin });
    assert.equal(closed.status, 200, JSON.stringify(closed.json));
    const snap = await h.db.workMonthClose.findFirstOrThrow({
      where: { workMonth: { driverId: d1, month: prev } },
      orderBy: { version: 'desc' },
    });
    assert.ok(snap.json.includes('"absenceMin":468'));
    // Сметката в снимката е без вида; таблицата с кодовете на фирмата (ключовете FERIE…) е в `config`.
    const result = JSON.stringify((JSON.parse(snap.json) as { result: unknown }).result);
    assert.ok(!result.includes('FERIE') && !result.includes('MALATTIA'), 'снимката — без вида');

    const csv = await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.csv`, {
      cookie: admin,
    });
    assert.equal(csv.status, 200);
    const body = csv.body.toString('utf8');
    assert.ok(body.includes(`;${w1};"FER";7,80`), body);
    assert.ok(body.includes(`;${w2};"MAL";7,80`), body);
    assert.ok(!body.includes('PERMESSO'));
    assert.ok(!body.includes('PUC-55501'), 'протоколът не е в износа');
    const read = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: 'payroll.absence_read', subjectDriverId: d1 },
      select: { meta: true },
    });
    assert.ok(
      read.some((r) => {
        const m = r.meta as { month?: string; format?: string } | null;
        return m?.month === prev && m.format === 'csv';
      }),
      'файлът с вида се записва по шофьор',
    );
    for (const f of ['csv', 'xlsx']) {
      const r = await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.${f}`, { cookie: mgr });
      assert.equal(r.status, 403, `MANAGER и ${f}`);
      const p = await call(h, 'GET', `/api/v1/payroll/months/${prev}/export.${f}`, {
        cookie: paghe,
      });
      assert.equal(p.status, 200, `консултантът и ${f}`);
    }
    for (const cookie of [admin, mgr]) {
      const pdf = await call(h, 'GET', `/api/v1/payroll/drivers/${d1}/months/${prev}/pdf`, {
        cookie,
      });
      assert.equal(pdf.status, 200);
      assert.equal(pdf.headers.get('content-type'), 'application/pdf');
    }
    // Листът показва вида само на ADMIN+ — и само тогава четенето се записва (SPEC инв. 92).
    const pdfReads = (
      await h.db.auditLog.findMany({
        where: { companyId: A.id, action: 'payroll.absence_read', subjectDriverId: d1 },
        select: { meta: true, actorUserId: true },
      })
    ).filter((r) => (r.meta as { format?: string } | null)?.format === 'pdf');
    assert.deepEqual(
      pdfReads.map((r) => r.actorUserId),
      [A.users.ADMIN.id],
    );
  });

  test('92: затворен месец — нов запис и отмяна на одобрен → 409; заявката се отказва', async () => {
    const late = await create({ driverId: d2, kind: 'FERIE', fromDate: w1, toDate: w1 });
    assert.equal(late.status, 409);
    assert.equal(late.json.error, 'MONTH_CLOSED');
    const all = await list();
    const ferie = all.find((a) => a.kind === 'FERIE');
    const req = all.find((a) => a.status === 'REQUESTED');
    assert.ok(ferie && req);
    const cancel = await call(h, 'POST', `/api/v1/payroll/absences/${ferie.id}/cancel`, {
      cookie: admin,
    });
    assert.equal(cancel.status, 409);
    assert.equal(cancel.json.error, 'MONTH_CLOSED');
    const reject = await call(h, 'POST', `/api/v1/payroll/absences/${req.id}/decide`, {
      cookie: admin,
      body: { approve: false },
    });
    assert.equal(reject.status, 200, JSON.stringify(reject.json));
    assert.equal((reject.json.absence as AbsenceJson).status, 'REJECTED');
    assert.deepEqual(
      statusesOf(
        await syncOps(h, dev, [
          { type: 'ABSENCE_REQUEST', kind: 'FERIE', fromDate: w3, toDate: w3 },
        ]),
      ),
      ['CONFLICT'],
    );
  });

  test('92: календарът за „Piano“ — само одобрените, без вид и състояние; DRIVER_ABSENT', async () => {
    const cal = await call(
      h,
      'GET',
      `/api/v1/absences/calendar?from=${prev}-01&to=${lastDayOf(prev)}`,
      { cookie: disp },
    );
    assert.equal(cal.status, 200, JSON.stringify(cal.json));
    const rows = cal.json.absences as Record<string, unknown>[];
    assert.deepEqual(
      rows.map((r) => [r.driverId, r.fromDate]),
      [
        [d1, w1],
        [d1, w2],
      ],
    );
    for (const r of rows)
      assert.deepEqual(Object.keys(r).sort(), ['driverId', 'fromDate', 'minutes', 'toDate']);
    const wide = await call(h, 'GET', `/api/v1/absences/calendar?from=${prev}-01&to=2099-01-01`, {
      cookie: disp,
    });
    assert.equal(wide.status, 400);
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'GET', `/api/v1/absences/calendar?from=${w1}&to=${w1}`, { cookie: viewer }))
        .status,
      403,
    );

    const customer = (
      await call(h, 'POST', '/api/v1/customers', {
        cookie: disp,
        body: { name: 'Ceramiche', address: 'x' },
      })
    ).json.customer as { id: string };
    const commessa = async () => {
      const r = await call(h, 'POST', '/api/v1/commesse', {
        cookie: disp,
        body: commessaBody(customer.id),
      });
      assert.equal(r.status, 201, JSON.stringify(r.json));
      return (r.json.commessa as { id: string }).id;
    };
    const plan = async (driverId: string) =>
      call(h, 'POST', '/api/v1/planning/commesse', {
        cookie: disp,
        body: { commessaIds: [await commessa()], date: w1, driverId, startMinute: 480 },
      });
    const absent = await plan(d1);
    assert.equal(absent.status, 201, JSON.stringify(absent.json));
    assert.deepEqual(absent.json.warnings, ['DRIVER_ABSENT']);
    const present = await plan(d2);
    assert.deepEqual(present.json.warnings, []);
  });

  test('92: пълният износ носи отсъствията с вида; срокът ги трие', async () => {
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    assert.equal(ex.status, 202);
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${String(ex.json.id)}`, { cookie: owner });
    const dl = await call(h, 'POST', `/api/v1/exports/${String(ex.json.id)}/download`, {
      cookie: owner,
      body: { token: st.json.downloadToken },
    });
    const data = JSON.parse(
      readTarGz(dl.body)
        .find((f) => f.name === 'data.json')!
        .data.toString('utf8'),
    ) as { absences: Record<string, unknown>[] };
    const ferie = data.absences.find((a) => a.kind === 'FERIE');
    assert.ok(ferie, 'видът е разчетен за администратора');
    assert.equal(ferie.driverId, d1);
    assert.ok(data.absences.some((a) => a.protocol === 'PUC-55501'));
    assert.ok(data.absences.every((a) => !('kindEnc' in a) && !('protocolEnc' in a)));

    const row = await h.db.absence.findFirstOrThrow({ where: { companyId: A.id } });
    const expected = new Date(row.toDate);
    assert.ok(row.purgeAt.getUTCFullYear() >= expected.getUTCFullYear() + 5);
    const out = await purgeExpired(h.db, new Date(Date.UTC(2100, 0, 1)));
    assert.ok((out.absences ?? 0) >= 3);
    assert.equal(await h.db.absence.count({ where: { companyId: A.id } }), 0);
  });
});
