import assert from 'node:assert/strict';
import { HOURS_INFO_TEXT_REV } from '../../src/payroll/info.js';
import { randomUUID } from 'node:crypto';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { romeInstant } from '../../src/domain/month.js';
import {
  activateDevice,
  call,
  createUser,
  currentTotp,
  login,
  seedCompany,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Общото за интеграционните тестове на Presenze (SPEC инв. 91): включване, настройки, синхронизация, време. */

export const PAYROLL_CONFIG = {
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  weeklyNormalMin: 2340,
  nightFromMin: 1320,
  nightToMin: 360,
  patronDay: null,
  useTacho: true,
  useApp: true,
  csvSeparator: ';',
  decimalComma: true,
  codes: {
    ORDINARY: 'ORD',
    OVERTIME: 'STR',
    NIGHT: 'NOT',
    HOLIDAY: 'FES',
    SUNDAY: 'DOM',
    AVAILABLE: 'DISP',
  },
};

/** OWNER включва модула (с повторен вход), ADMIN записва настройките. */
export async function enablePresenze(
  h: Harness,
  c: SeedCompany,
  config: Record<string, unknown> = {},
): Promise<{ owner: string; admin: string }> {
  const owner = await login(h, c.users.OWNER);
  const admin = await login(h, c.users.ADMIN);
  // Без контакт на администратора модулът не се включва (чл. 13, пар. 1, б. a GDPR) — фирмата има имейл.
  await h.db.company.update({ where: { id: c.id }, data: { email: `ufficio@${c.id}.test` } });
  await h.db.user.update({ where: { id: c.users.OWNER.id }, data: { totpLastStep: null } });
  const on = await call(h, 'POST', '/api/v1/payroll/enable', {
    cookie: owner,
    body: {
      acceptContractVersion: CONTRACT_VERSION,
      password: c.users.OWNER.password,
      totpCode: currentTotp(c.users.OWNER),
    },
  });
  assert.equal(on.status, 200, JSON.stringify(on.json));
  const put = await putConfig(h, admin, config);
  assert.equal(put.status, 200, JSON.stringify(put.json));
  return { owner, admin };
}

export const putConfig = (h: Harness, admin: string, over: Record<string, unknown> = {}) =>
  call(h, 'PUT', '/api/v1/payroll/config', { cookie: admin, body: { ...PAYROLL_CONFIG, ...over } });

/**
 * Състоянието след включването (payroll.test.ts): фирма А с Presenze и патронен празник 24.06, шофьор 0 със
 * matricola „0042“ (EMPLOYEE) и телефон, шофьор 1 — SELF_EMPLOYED; фирма Б — без модула.
 */
export async function presenzeCompanies(h: Harness, tagA: string, tagB: string) {
  const A = await seedCompany(h, tagA);
  const B = await seedCompany(h, tagB);
  const { owner, admin } = await enablePresenze(h, A, { patronDay: '06-24' });
  const driverId = A.drivers[0]!.id;
  const setDriver = (id: string, body: unknown) =>
    call(h, 'PUT', `/api/v1/payroll/drivers/${id}`, { cookie: admin, body });
  const main = await setDriver(driverId, { payrollCode: '0042', employment: 'EMPLOYEE' });
  assert.equal(main.status, 200, JSON.stringify(main.json));
  const other = await setDriver(A.drivers[1]!.id, {
    payrollCode: null,
    employment: 'SELF_EMPLOYED',
  });
  assert.equal(other.status, 200, JSON.stringify(other.json));
  const mgr = await login(h, A.users.MANAGER);
  const disp = await login(h, A.users.DISPATCHER);
  const mgrB = await login(h, B.users.MANAGER);
  const dev = await activateDevice(h, disp, driverId);
  return { A, B, owner, admin, mgr, disp, mgrB, dev, driverId };
}

/** Консултантът (PAYROLL) с TOTP, направо в базата — поканата се проверява в payroll-close.test.ts. */
export async function payrollMember(h: Harness, c: SeedCompany, tag: string): Promise<string> {
  const u = await createUser(h, `paghe-${tag}@studio.test`, { totp: true });
  await h.db.membership.create({ data: { userId: u.id, companyId: c.id, role: 'PAYROLL' } });
  return login(h, u);
}

export interface OpResult {
  opId: string;
  status: string;
}

export const syncOps = (h: Harness, d: DeviceTokens, ops: Record<string, unknown>[]) =>
  call(h, 'POST', '/api/driver/v1/sync', {
    bearer: d.accessToken,
    origin: null,
    body: { ops: ops.map((o) => ({ opId: randomUUID(), ...o })) },
  });

export const statusesOf = (r: { json: Record<string, unknown> }): string[] =>
  ((r.json.results ?? []) as OpResult[]).map((x) => x.status);

export const hoursOf = (h: Harness, d: DeviceTokens, month: string) =>
  call(h, 'GET', `/api/driver/v1/hours/${month}`, { bearer: d.accessToken, origin: null });

/** Моментът в даден ден от месеца по римско време. */
export const romeAt = (month: string, day: number, hm: string): string => {
  const [hh, mm] = hm.split(':').map(Number) as [number, number];
  return romeInstant(`${month}-${String(day).padStart(2, '0')}`, hh * 60 + mm).toISOString();
};

/** Шофьорът потвърждава текущата информация (версията е от отговора на сървъра). */
export async function acknowledgeInfo(h: Harness, d: DeviceTokens, month: string): Promise<string> {
  const info = (await hoursOf(h, d, month)).json.info as { version: string };
  assert.deepEqual(
    statusesOf(
      await syncOps(h, d, [
        { type: 'HOURS_INFO_ACK', version: info.version, textRev: HOURS_INFO_TEXT_REV },
      ]),
    ),
    ['APPLIED'],
  );
  return info.version;
}

/** OWNER включва отсъствията (SPEC инв. 92): отделно от Presenze, с договора и повторен вход. */
export async function enableAbsences(h: Harness, c: SeedCompany, owner: string): Promise<void> {
  await h.db.user.update({ where: { id: c.users.OWNER.id }, data: { totpLastStep: null } });
  const r = await call(h, 'POST', '/api/v1/payroll/absences/enable', {
    cookie: owner,
    body: {
      acceptContractVersion: CONTRACT_VERSION,
      password: c.users.OWNER.password,
      totpCode: currentTotp(c.users.OWNER),
    },
  });
  assert.equal(r.status, 200, JSON.stringify(r.json));
}

export interface AbsenceJson {
  id: string;
  driverId: string;
  fromDate: string;
  toDate: string;
  minutes: number | null;
  status: string;
  origin: string;
  kind?: string;
  protocol?: string | boolean | null;
}
