import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { romeInstant } from '../../src/domain/month.js';
import {
  call,
  createUser,
  currentTotp,
  login,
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

/** Консултантът (PAYROLL) с TOTP, направо в базата — поканата се проверява в payroll.test.ts. */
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
    statusesOf(await syncOps(h, d, [{ type: 'HOURS_INFO_ACK', version: info.version }])),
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
