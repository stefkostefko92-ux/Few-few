import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { shiftMonth, romeMonth } from '../../src/domain/month.js';
import { regimeOf } from '../../src/domain/worktime/trasferta.js';
import { enabled, startHarness, call, currentTotp, type Harness } from './harness.js';
import { hoursOf, payrollMember, presenzeCompanies, romeAt } from './payroll-fixture.js';

/**
 * Командировките (SPEC инв. 93): включване, денят от спирките и смяната, роли, поправка, затваряне, износ.
 * Нищо не се чете от GPS — входът са само спирките и отметките.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

interface DayJson {
  date: string;
  awayMin: number;
  band: string | null;
  amountCents: number | null;
  regime: string;
  countries: string[];
  corrected: boolean;
  overnight: boolean;
}

describe('Trasferte — командировките (М29)', { skip }, () => {
  let h: Harness;
  let c: Awaited<ReturnType<typeof presenzeCompanies>>;
  let paghe: string;
  const month = shiftMonth(romeMonth(new Date()), -1);
  const date = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
  const url = (id: string) => `/api/v1/payroll/drivers/${id}/months/${month}/trasferte`;
  const read = (cookie: string, id = c.driverId) => call(h, 'GET', url(id), { cookie });
  const daysOf = (r: { json: Record<string, unknown> }) => r.json.days as DayJson[];
  const reauth = async (path: string, extra: Record<string, unknown> = {}) => {
    await h.db.user.update({ where: { id: c.A.users.OWNER.id }, data: { totpLastStep: null } });
    return call(h, 'POST', path, {
      cookie: c.owner,
      body: {
        password: c.A.users.OWNER.password,
        totpCode: currentTotp(c.A.users.OWNER),
        ...extra,
      },
    });
  };
  const enable = () =>
    reauth('/api/v1/payroll/trasferte/enable', { acceptContractVersion: CONTRACT_VERSION });

  /** Курс с завършени спирки, затворени от телефона на шофьора. */
  async function trip(day: number, stops: Array<[string, string, string]>) {
    const t = await h.db.trip.create({
      data: { companyId: c.A.id, date: new Date(`${date(day)}T00:00:00Z`), driverId: c.driverId },
    });
    let seq = 0;
    for (const [hm, city, country] of stops) {
      await h.db.stop.create({
        data: {
          companyId: c.A.id,
          tripId: t.id,
          seq: seq++,
          kind: city === 'Milano' ? 'RETURN' : 'DELIVERY',
          name: 'Cliente',
          address: 'Via Roma 1',
          city,
          country,
          status: 'DONE',
          completedAt: new Date(romeAt(month, day, hm)),
          completedByDeviceId: c.dev.deviceId,
        },
      });
    }
  }

  const punch = (day: number, kind: string, hm: string) =>
    call(h, 'POST', '/api/v1/payroll/punches', {
      cookie: c.mgr,
      body: { driverId: c.driverId, kind, at: romeAt(month, day, hm), reason: 'Telefono scarico' },
    });

  before(async () => {
    h = await startHarness();
    c = await presenzeCompanies(h, 'trasfa', 'trasfb');
    paghe = await payrollMember(h, c.A, 'trasf');
    for (const [kind, hm] of [
      ['START', '06:00'],
      ['END', '18:00'],
    ] as const) {
      assert.equal((await punch(10, kind, hm)).status, 201);
    }
    await trip(10, [
      ['09:00', 'Bergamo', 'IT'],
      ['15:00', 'Brescia', 'IT'],
    ]);
  });
  after(async () => {
    await h?.close();
  });

  test('93: включване — само OWNER, при включен Presenze, с базата и договора', async () => {
    assert.equal((await read(c.mgr)).json.error, 'TRASFERTE_OFF');
    const asAdmin = await call(h, 'POST', '/api/v1/payroll/trasferte/enable', {
      cookie: c.admin,
      body: { acceptContractVersion: CONTRACT_VERSION, password: 'x', totpCode: '000000' },
    });
    assert.equal(asAdmin.status, 403);
    const noDepot = await enable();
    assert.equal(noDepot.status, 422);
    assert.equal(noDepot.json.error, 'DEPOT_MISSING');
    await h.db.company.update({
      where: { id: c.A.id },
      data: { depotAddress: 'Via Milano 1', depotCity: 'Milano', depotCountry: 'IT' },
    });
    const old = await reauth('/api/v1/payroll/trasferte/enable', {
      acceptContractVersion: '2000-01',
    });
    assert.equal(old.json.error, 'CONTRACT_VERSION');
    const before = ((await hoursOf(h, c.dev, month)).json.info as { version: string }).version;
    const on = await enable();
    assert.equal(on.status, 200, JSON.stringify(on.json));
    const info = (await hoursOf(h, c.dev, month)).json.info as {
      version: string;
      trasferte: boolean;
    };
    assert.equal(info.trasferte, true);
    assert.notEqual(info.version, before, 'шофьорът потвърждава отново');
    assert.equal(
      await h.db.auditLog.count({
        where: { companyId: c.A.id, action: 'payroll.trasferte_enable' },
      }),
      1,
    );
  });

  test('93: денят в друг град — лента, сума на CCNL, етикет; роли и чужда фирма', async () => {
    const r = await read(c.mgr);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    const d = daysOf(r).find((x) => x.date === date(10));
    assert.ok(d);
    assert.equal(d.awayMin, 720);
    assert.equal(d.band, 'B6_12');
    assert.equal(d.amountCents, 2380);
    assert.equal(d.regime, regimeOf(date(10), false));
    assert.deepEqual(d.countries, ['IT']);
    assert.equal((await read(paghe)).status, 200, 'консултантът чете');
    assert.equal((await read(c.disp)).status, 403);
    assert.equal((await read(c.mgrB)).status, 409, 'фирма Б е без Presenze');
    assert.equal((await read(c.mgr, c.A.drivers[1]!.id)).status, 404, 'само служителите');
    const audits = await h.db.auditLog.findMany({
      where: { companyId: c.A.id, action: 'payroll.read', subjectDriverId: c.driverId },
      select: { meta: true },
    });
    assert.ok(audits.some((a) => (a.meta as { view?: string }).view === 'trasferte'));
  });

  test('93: трасфертист — само ADMIN+, етикетът се сменя', async () => {
    const put = (cookie: string) =>
      call(h, 'PUT', `/api/v1/payroll/drivers/${c.driverId}`, {
        cookie,
        body: { payrollCode: '0042', employment: 'EMPLOYEE', trasfertista: true },
      });
    assert.equal((await put(c.mgr)).status, 403);
    assert.equal((await put(c.admin)).status, 200);
    const d = daysOf(await read(c.mgr)).find((x) => x.date === date(10));
    assert.equal(d?.regime, regimeOf(date(10), true));
  });

  test('93: поправка с причина — важи изцяло; анулиране; одит без стойностите', async () => {
    const post = (body: Record<string, unknown>, cookie = c.mgr) =>
      call(h, 'POST', '/api/v1/payroll/trasferte/corrections', {
        cookie,
        body: { driverId: c.driverId, date: date(12), ...body },
      });
    assert.equal((await post({ awayMin: 600 })).status, 400, 'без причина');
    assert.equal((await post({ awayMin: 600, abroadMin: 700, reason: 'x' })).status, 400);
    assert.equal((await post({ awayMin: 600, reason: 'Viaggio a Verona' }, c.disp)).status, 403);
    assert.equal((await post({ awayMin: 600, reason: 'Viaggio a Verona' }, paghe)).status, 403);
    const ok = await post({ awayMin: 600, mealProvided: true, reason: 'Viaggio a Verona' });
    assert.equal(ok.status, 201, JSON.stringify(ok.json));
    const day = daysOf(await read(c.mgr)).find((x) => x.date === date(12));
    assert.equal(day?.band, 'B6_12');
    assert.equal(day?.corrected, true);
    const list = (await read(c.mgr)).json.corrections as Array<{ id: string; reason: string }>;
    assert.equal(list.length, 1);
    assert.equal(list[0]?.reason, 'Viaggio a Verona');
    const voided = await call(
      h,
      'POST',
      `/api/v1/payroll/trasferte/corrections/${list[0]!.id}/void`,
      {
        cookie: c.mgr,
        body: { reason: 'Errore' },
      },
    );
    assert.equal(voided.status, 200);
    assert.equal(
      daysOf(await read(c.mgr)).find((x) => x.date === date(12)),
      undefined,
    );
    const audits = JSON.stringify(
      await h.db.auditLog.findMany({
        where: { companyId: c.A.id, action: { startsWith: 'payroll.trasferta' } },
        select: { meta: true },
      }),
    );
    assert.ok(!audits.includes('Verona') && !audits.includes('600'), audits);
  });

  test('93: затваряне — снимката с командировките; CSV, XLSX и PDF; затворен месец не се поправя', async () => {
    const close = await call(h, 'POST', `/api/v1/payroll/months/${month}/close`, {
      cookie: c.admin,
      body: {},
    });
    assert.equal(close.status, 200, JSON.stringify(close.json));
    const snap = await h.db.workMonthClose.findFirst({
      where: { workMonth: { driverId: c.driverId, month } },
      orderBy: { version: 'desc' },
    });
    assert.ok(snap?.json.includes('"trasferte"'));
    const closed = await call(h, 'POST', '/api/v1/payroll/trasferte/corrections', {
      cookie: c.mgr,
      body: { driverId: c.driverId, date: date(11), awayMin: 500, reason: 'Tardi' },
    });
    assert.equal(closed.status, 409);
    assert.equal(closed.json.error, 'MONTH_CLOSED');
    assert.equal(daysOf(await read(c.mgr)).find((x) => x.date === date(10))?.band, 'B6_12');
    const csv = await call(h, 'GET', `/api/v1/payroll/months/${month}/export.csv`, {
      cookie: paghe,
    });
    assert.equal(csv.status, 200);
    assert.match(csv.body.toString('utf8'), new RegExp(`"0042";.*;${date(10)};"TRF_IT_1";12,00`));
    const xlsx = await call(h, 'GET', `/api/v1/payroll/months/${month}/export.xlsx`, {
      cookie: paghe,
    });
    assert.equal(xlsx.status, 200);
    // Имената на частите в ZIP не са компресирани: третият лист е „Trasferte“.
    assert.ok(xlsx.body.includes(Buffer.from('xl/worksheets/sheet3.xml')), 'листът „Trasferte“');
    const pdf = await call(h, 'GET', `/api/v1/payroll/drivers/${c.driverId}/months/${month}/pdf`, {
      cookie: paghe,
    });
    assert.equal(pdf.status, 200);
  });

  test('93: изключване — маршрутите 409, поправките остават', async () => {
    const off = await reauth('/api/v1/payroll/trasferte/disable');
    assert.equal(off.status, 200, JSON.stringify(off.json));
    assert.equal((await read(c.mgr)).json.error, 'TRASFERTE_OFF');
    assert.equal(await h.db.trasfertaCorrection.count({ where: { companyId: c.A.id } }), 1);
  });
});
