import { randomUUID } from 'node:crypto';
import type { Absence, AbsenceOrigin } from '@prisma/client';
import { decryptAbsence, encryptAbsence } from '../auth/crypto.js';
import {
  absenceProblem,
  isAbsenceKind,
  type AbsenceKind,
  type AbsenceProblem,
} from '../domain/worktime/absence.js';
import { shiftMonth } from '../domain/month.js';
import { dbDate, isoDate } from '../domain/worktime/time.js';
import type { Tx } from '../http/deps.js';
import { audit } from '../services/audit.js';
import { loadPayrollSettings, lockPayrollSettings } from './config.js';
import { lockDriver, lockMonth, purgeAtOf } from './data.js';

/**
 * Записите на отсъствията (SPEC инв. 92) — едни и същи правила за телефона и за офиса. Видът и протоколът се
 * шифроват преди записа (AAD = id), одитът пази само идентификаторите. Редът на заключване е като при отметките:
 * шофьорът, после месеците — без взаимно блокиране със затварянето.
 */

export type AbsenceRefusal =
  | AbsenceProblem
  | 'NOT_FOUND'
  | 'NOT_EMPLOYEE'
  | 'ABSENCE_OVERLAP'
  | 'MONTH_CLOSED'
  | 'NOT_REQUESTED'
  | 'NOT_ACTIVE'
  | 'ABSENCES_OFF';

export interface NewAbsence {
  driverId: string;
  kind: AbsenceKind;
  fromDate: string;
  toDate: string;
  minutes: number | null;
  protocol: string | null;
  status: 'REQUESTED' | 'APPROVED';
  origin: AbsenceOrigin;
  deviceId: string | null;
  createdById: string | null;
}

type Outcome = { ok: true; absence: Absence } | { ok: false; error: AbsenceRefusal };
const refuse = (error: AbsenceRefusal): Outcome => ({ ok: false, error });

/** Месеците от `from` до `to` (YYYY-MM-DD) включително. */
function monthsOf(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from.slice(0, 7); m <= to.slice(0, 7); m = shiftMonth(m, 1)) out.push(m);
  return out;
}

/** Всички месеци на периода са отворени; редовете им остават заключени до края на транзакцията. */
async function monthsOpen(
  tx: Tx,
  companyId: string,
  driverId: string,
  from: string,
  to: string,
): Promise<boolean> {
  for (const month of monthsOf(from, to)) {
    if ((await lockMonth(tx, companyId, driverId, month)).status !== 'OPEN') return false;
  }
  return true;
}

export async function insertAbsence(
  tx: Tx,
  companyId: string,
  mediaKey: string,
  a: NewAbsence,
): Promise<Outcome> {
  const problem = absenceProblem(a);
  if (problem) return refuse(problem);
  // Изключването държи същото заключване: записът след него вижда модула изключен (SPEC инв. 92).
  await lockPayrollSettings(tx, companyId);
  if (!(await loadPayrollSettings(tx, companyId)).absences) return refuse('ABSENCES_OFF');
  if (!(await lockDriver(tx, companyId, a.driverId))) return refuse('NOT_FOUND');
  const driver = await tx.driver.findUniqueOrThrow({
    where: { id: a.driverId },
    select: { employment: true },
  });
  if (driver.employment !== 'EMPLOYEE') return refuse('NOT_EMPLOYEE');
  const overlap = await tx.absence.findFirst({
    where: {
      companyId,
      driverId: a.driverId,
      status: { in: ['REQUESTED', 'APPROVED'] },
      fromDate: { lte: dbDate(a.toDate) },
      toDate: { gte: dbDate(a.fromDate) },
    },
    select: { id: true },
  });
  if (overlap) return refuse('ABSENCE_OVERLAP');
  if (!(await monthsOpen(tx, companyId, a.driverId, a.fromDate, a.toDate))) {
    return refuse('MONTH_CLOSED');
  }
  const id = randomUUID();
  const absence = await tx.absence.create({
    data: {
      id,
      companyId,
      driverId: a.driverId,
      kindEnc: encryptAbsence(a.kind, mediaKey, companyId, id),
      protocolEnc: a.protocol ? encryptAbsence(a.protocol, mediaKey, companyId, id) : null,
      fromDate: dbDate(a.fromDate),
      toDate: dbDate(a.toDate),
      minutes: a.minutes,
      status: a.status,
      origin: a.origin,
      deviceId: a.deviceId,
      createdById: a.createdById,
      purgeAt: purgeAtOf(a.toDate.slice(0, 7)),
    },
  });
  // Без вид, дати и състояние: одобрено от телефона без решение би казало „болничен“.
  await audit(tx, {
    companyId,
    action: 'payroll.absence_create',
    entity: 'Absence',
    entityId: id,
    actorUserId: a.createdById,
    actorDeviceId: a.deviceId,
    subjectDriverId: a.driverId,
  });
  return { ok: true, absence };
}

/** Записът на фирмата, след заключване на шофьора му — решенията за един шофьор вървят един след друг. */
async function lockedAbsence(
  tx: Tx,
  companyId: string,
  id: string,
  driverId: string | null,
): Promise<Absence | null> {
  const found = await tx.absence.findFirst({
    where: { id, companyId, ...(driverId ? { driverId } : {}) },
    select: { driverId: true },
  });
  if (!found || !(await lockDriver(tx, companyId, found.driverId))) return null;
  return tx.absence.findUniqueOrThrow({ where: { id } });
}

/** Решението на офиса по заявка: само `REQUESTED`; одобрението иска отворени месеци. */
export async function decideAbsence(
  tx: Tx,
  companyId: string,
  id: string,
  approve: boolean,
  actorUserId: string,
  now: Date,
): Promise<Outcome> {
  const row = await lockedAbsence(tx, companyId, id, null);
  if (!row) return refuse('NOT_FOUND');
  if (row.status !== 'REQUESTED') return refuse('NOT_REQUESTED');
  if (
    approve &&
    !(await monthsOpen(tx, companyId, row.driverId, isoDate(row.fromDate), isoDate(row.toDate)))
  ) {
    return refuse('MONTH_CLOSED');
  }
  const absence = await tx.absence.update({
    where: { id },
    data: { status: approve ? 'APPROVED' : 'REJECTED', decidedAt: now, decidedById: actorUserId },
  });
  await audit(tx, {
    companyId,
    action: 'payroll.absence_decide',
    entity: 'Absence',
    entityId: id,
    actorUserId,
    subjectDriverId: row.driverId,
    meta: { approved: approve },
  });
  return { ok: true, absence };
}

/**
 * Отмяна: офисът — заявка или одобрено; шофьорът — само своя заявка. Одобреното влиза в часовете, затова иска
 * отворени месеци; заявката не влиза и се отменя винаги.
 */
export async function cancelAbsence(
  tx: Tx,
  companyId: string,
  id: string,
  by: { userId: string } | { deviceId: string; driverId: string },
  now: Date,
): Promise<Outcome> {
  const device = 'deviceId' in by;
  const row = await lockedAbsence(tx, companyId, id, device ? by.driverId : null);
  if (!row) return refuse('NOT_FOUND');
  if (device ? row.status !== 'REQUESTED' : !['REQUESTED', 'APPROVED'].includes(row.status)) {
    return refuse(device ? 'NOT_REQUESTED' : 'NOT_ACTIVE');
  }
  if (
    row.status === 'APPROVED' &&
    !(await monthsOpen(tx, companyId, row.driverId, isoDate(row.fromDate), isoDate(row.toDate)))
  ) {
    return refuse('MONTH_CLOSED');
  }
  const absence = await tx.absence.update({
    where: { id },
    data: {
      status: 'CANCELLED',
      cancelledAt: now,
      cancelledById: device ? null : by.userId,
      cancelledDeviceId: device ? by.deviceId : null,
    },
  });
  await audit(tx, {
    companyId,
    action: 'payroll.absence_cancel',
    entity: 'Absence',
    entityId: id,
    actorUserId: device ? null : by.userId,
    actorDeviceId: device ? by.deviceId : null,
    subjectDriverId: row.driverId,
  });
  return { ok: true, absence };
}

/** Разчетеният вид; повреден или чужд шифър → грешка (не се мълчи: видът определя перото в заплатата). */
export function kindOf(row: Absence, mediaKey: string): AbsenceKind {
  const kind = decryptAbsence(row.kindEnc, mediaKey, row.companyId, row.id);
  if (!isAbsenceKind(kind)) throw new Error(`непознат вид на отсъствие ${row.id}`);
  return kind;
}

export const protocolOf = (row: Absence, mediaKey: string): string | null =>
  row.protocolEnc ? decryptAbsence(row.protocolEnc, mediaKey, row.companyId, row.id) : null;

/** Общото за всички, без вида: периодът и частта от деня. */
export const absenceBase = (row: Absence) => ({
  id: row.id,
  driverId: row.driverId,
  fromDate: isoDate(row.fromDate),
  toDate: isoDate(row.toDate),
  minutes: row.minutes,
});

/** За OWNER, ADMIN и PAYROLL: с вида, протокола и решението. */
export const absenceFull = (row: Absence, mediaKey: string) => ({
  ...absenceBase(row),
  kind: kindOf(row, mediaKey),
  protocol: protocolOf(row, mediaKey),
  status: row.status,
  origin: row.origin,
  createdAt: row.createdAt,
  decidedAt: row.decidedAt,
  cancelledAt: row.cancelledAt,
});

/**
 * Видът по id за дните от снимката (износът и месечният лист): снимката не го носи, затова се разчита от записа.
 * Липсващ запис → грешка: без вида кодът на перото е грешен.
 */
export async function kindsById(
  db: Tx,
  companyId: string,
  ids: readonly string[],
  mediaKey: string,
): Promise<Map<string, AbsenceKind>> {
  const unique = [...new Set(ids)];
  if (!unique.length) return new Map();
  const rows = await db.absence.findMany({ where: { companyId, id: { in: unique } } });
  const out = new Map(rows.map((r) => [r.id, kindOf(r, mediaKey)]));
  const missing = unique.find((id) => !out.has(id));
  if (missing) throw new Error(`липсва отсъствие ${missing} от снимката`);
  return out;
}

/** Записите, които засягат периода `from`–`to` (YYYY-MM-DD). */
export const touching = (from: string, to: string) => ({
  fromDate: { lte: dbDate(to) },
  toDate: { gte: dbDate(from) },
});

/** Одобрено отсъствие на шофьора в деня (SPEC инв. 92) — за предупреждението DRIVER_ABSENT в „Piano“. */
export async function absentOn(
  db: Tx,
  companyId: string,
  driverId: string,
  date: string,
): Promise<boolean> {
  const a = await db.absence.findFirst({
    where: { companyId, driverId, status: 'APPROVED', ...touching(date, date) },
    select: { id: true },
  });
  return a !== null;
}
