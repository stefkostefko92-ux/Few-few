import type { PunchKind } from '@prisma/client';
import type { Tx } from '../http/deps.js';
import { romeMonth } from '../domain/month.js';
import { validSequence } from '../domain/worktime/punches.js';
import { sha256Hex } from '../auth/crypto.js';
import { canonicalJson } from '../domain/worktime/snapshot.js';
import { audit } from '../services/audit.js';
import { configJson, type PayrollSettings } from './config.js';
import { computeWorktime } from '../domain/worktime/compute.js';
import { lockMonth, worktimeInputs } from './data.js';
import { currentClose, parseSnapshot, type Snapshot } from './snapshot.js';
import { liveTrasferte } from './trasferte.js';
import { HttpError } from '../http/errors.js';

/** Затварянето на месеца и редът на отметките (SPEC инв. 91). */

const DAY_MS = 86_400_000;

interface DriverRef {
  id: string;
  firstName: string;
  lastName: string;
  payrollCode: string | null;
}

/**
 * Затваря месеца на един шофьор в транзакцията: заключва реда, смята наново и пише снимката с SHA-256.
 * Затвореният, потвърденият и оспореният се пропускат (false).
 */
export async function closeDriverMonth(
  tx: Tx,
  companyId: string,
  driver: DriverRef,
  month: string,
  settings: PayrollSettings,
  actorUserId: string,
  now: Date,
): Promise<boolean> {
  const m = await lockMonth(tx, companyId, driver.id, month);
  if (m.status !== 'OPEN') return false;
  const input = (await worktimeInputs(tx, companyId, [driver.id], month, settings, now)).get(
    driver.id,
  );
  if (!input) return false;
  // Командировките (SPEC инв. 93) — при включен модул. Без седалище месецът не се подпечатва без тях: снимката би
  // изглеждала като „модулът е бил изключен“.
  const trasferte = settings.trasferte
    ? await liveTrasferte(tx, companyId, driver.id, month, settings, now)
    : null;
  if (settings.trasferte && !trasferte) throw new HttpError(422, 'DEPOT_MISSING');
  const version = m.version + 1;
  const snapshot: Snapshot = {
    schema: 1,
    month,
    version,
    closedAt: now.toISOString(),
    driver: {
      id: driver.id,
      firstName: driver.firstName,
      lastName: driver.lastName,
      payrollCode: driver.payrollCode,
    },
    config: configJson(settings),
    ...(trasferte ? { trasferte } : {}),
    result: computeWorktime(input),
  };
  const json = canonicalJson(snapshot);
  const sha256 = sha256Hex(json);
  await tx.workMonthClose.create({
    data: { workMonthId: m.id, version, json, sha256, closedAt: now, closedById: actorUserId },
  });
  await tx.workMonth.update({
    where: { id: m.id },
    data: {
      status: 'CLOSED',
      version,
      closedAt: now,
      closedById: actorUserId,
      confirmedAt: null,
      confirmedDeviceId: null,
      otherEmployer: null,
      disputedAt: null,
      disputeNote: null,
    },
  });
  await audit(tx, {
    companyId,
    action: 'payroll.close',
    entity: 'WorkMonth',
    entityId: m.id,
    actorUserId,
    subjectDriverId: driver.id,
    meta: { month, version, sha256 },
  });
  return true;
}

/** Последната снимка на затворен месец или null. */
export async function latestSnapshot(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
): Promise<{ snapshot: Snapshot; sha256: string; closedAt: Date } | null> {
  const m = await db.workMonth.findFirst({
    where: { companyId, driverId, month, status: { not: 'OPEN' } },
    select: {
      version: true,
      closes: { select: { version: true, json: true, sha256: true, closedAt: true } },
    },
  });
  const c = m ? currentClose(m) : undefined;
  return c ? { snapshot: parseSnapshot(c.json), sha256: c.sha256, closedAt: c.closedAt } : null;
}

/**
 * Редът на отметките на шофьора след промяната: прозорец от 7 дни около засегнатите часове, започнат от
 * състоянието след последната отметка преди него и затворен с първата след него. `without` — анулираните;
 * `add` — новата.
 */
export async function punchOrderValid(
  tx: Tx,
  driverId: string,
  times: readonly Date[],
  without: readonly string[],
  add: { kind: PunchKind; at: Date } | null,
): Promise<boolean> {
  const min = Math.min(...times.map((t) => t.getTime())) - 7 * DAY_MS;
  const max = Math.max(...times.map((t) => t.getTime())) + 7 * DAY_MS;
  const before = await tx.shiftPunch.findFirst({
    where: { driverId, voidedAt: null, at: { lt: new Date(min) }, id: { notIn: [...without] } },
    orderBy: [{ at: 'desc' }, { receivedAt: 'desc' }],
    select: { kind: true },
  });
  const window = await tx.shiftPunch.findMany({
    where: {
      driverId,
      voidedAt: null,
      at: { gte: new Date(min), lte: new Date(max) },
      id: { notIn: [...without] },
    },
    orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
    select: { kind: true, at: true },
  });
  // Първата след прозореца: състоянието след нея зависи само от вида ѝ, затова е достатъчно тя да пасва —
  // иначе START без END преди отпуск би „отворил“ смяна до следващата отметка седмици по-късно.
  const next = await tx.shiftPunch.findFirst({
    where: { driverId, voidedAt: null, at: { gt: new Date(max) }, id: { notIn: [...without] } },
    orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
    select: { kind: true, at: true },
  });
  // При равен час новата отива след съществуващите — както ако е дошла от телефона по-късно.
  const all = add ? [...window, add].sort((a, b) => a.at.getTime() - b.at.getTime()) : window;
  return validSequence(
    [...all, ...(next ? [next] : [])].map((p) => p.kind),
    before?.kind ?? null,
  );
}

/** Месеците, които променя записът: всички трябва да са отворени. */
export async function lockOpenMonths(
  tx: Tx,
  companyId: string,
  driverId: string,
  times: readonly Date[],
): Promise<boolean> {
  for (const month of [...new Set(times.map(romeMonth))].sort()) {
    if ((await lockMonth(tx, companyId, driverId, month)).status !== 'OPEN') return false;
  }
  return true;
}
