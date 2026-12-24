import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { call, currentTotp, type Harness } from './harness.js';
import { romeAt, type presenzeCompanies } from './payroll-fixture.js';

/** Общите стъпки на интеграционните тестове на командировките (SPEC инв. 93). */

type Companies = Awaited<ReturnType<typeof presenzeCompanies>>;

export function trasferteSteps(h: Harness, c: Companies, month: string) {
  const date = (d: number) => `${month}-${String(d).padStart(2, '0')}`;
  const url = (id: string) => `/api/v1/payroll/drivers/${id}/months/${month}/trasferte`;
  const read = (cookie: string, id = c.driverId) => call(h, 'GET', url(id), { cookie });
  /** OWNER с повторна парола и TOTP. */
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
  /** Модулът — включен от началото на месеца: по-ранните спирки и часове не се ползват. */
  const backdate = () =>
    h.db.payrollConfig.update({
      where: { companyId: c.A.id },
      data: { trasferteEnabledAt: new Date(romeAt(month, 1, '00:00')) },
    });
  /** Курс с завършени спирки, затворени от телефона на шофьора; „Milano“ е връщането в базата. */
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
  /** Седалището на фирмата А: Milano, IT. */
  const depot = () =>
    h.db.company.update({
      where: { id: c.A.id },
      data: { depotAddress: 'Via Milano 1', depotCity: 'Milano', depotCountry: 'IT' },
    });
  /** Обикновен ден: смяна 06–18 и спирки в Бергамо и Бреша. */
  async function workDay(day: number) {
    for (const [kind, hm] of [
      ['START', '06:00'],
      ['END', '18:00'],
    ] as const) {
      const r = await punch(day, kind, hm);
      if (r.status !== 201) throw new Error(JSON.stringify(r.json));
    }
    await trip(day, [
      ['09:00', 'Bergamo', 'IT'],
      ['15:00', 'Brescia', 'IT'],
    ]);
  }
  return { date, read, reauth, enable, backdate, trip, punch, depot, workDay };
}

export interface TrasfertaDayJson {
  date: string;
  awayMin: number;
  band: string | null;
  amountCents: number | null;
  amountSource: string | null;
  verify: boolean;
  regime: string;
  countries: string[];
  corrected: boolean;
  overnight: boolean;
  warnings: string[];
}

export const daysOf = (r: { json: Record<string, unknown> }) => r.json.days as TrasfertaDayJson[];
