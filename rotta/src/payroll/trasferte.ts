import type { Tx } from '../http/deps.js';
import { addDays, romeDate } from '../domain/deadlines.js';
import { MAX_OPEN_MS } from '../domain/worktime/compute.js';
import { punchIntervals } from '../domain/worktime/punches.js';
import { dbDate, isoDate, lastDayOf, romeDayStart } from '../domain/worktime/time.js';
import {
  computeTrasferte,
  type TrasfertaCorrectionInput,
  type TrasfertaDay,
  type TrasfertaPlace,
} from '../domain/worktime/trasferta.js';
import type { Interval } from '../domain/worktime/types.js';
import type { PayrollSettings } from './config.js';
import type { TrasfertaFix } from './export/pdf-trasferte.js';

/**
 * Входът на командировките (SPEC инв. 93) от базата: спирките, затворени от шофьора, работните интервали от
 * отметките и тахографа, поправките на офиса и седалището на фирмата. Никога GPS позициите.
 */

const DAY_MS = 86_400_000;
/** Спирките около месеца: нощувката в началото и края му се вижда от съседните дни. */
const STOP_WINDOW_MS = 7 * DAY_MS;

/** Седалището на фирмата: адресът на базата (SPEC инв. 89). */
export async function basePlace(db: Tx, companyId: string): Promise<TrasfertaPlace | null> {
  const c = await db.company.findUnique({
    where: { id: companyId },
    select: { depotCity: true, depotPostalCode: true, depotCountry: true },
  });
  if (!c || (!c.depotCity?.trim() && !c.depotPostalCode?.trim())) return null;
  return { city: c.depotCity, postalCode: c.depotPostalCode, country: c.depotCountry };
}

/** Валидните поправки от деня преди месеца до края му; по-късната за деня важи изцяло. */
export function monthTrasfertaCorrections(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
  /** Към този миг (затварянето на месеца): създадените до него и неанулираните до него; без него — сега. */
  asOf?: Date,
) {
  return db.trasfertaCorrection.findMany({
    where: {
      companyId,
      driverId,
      ...(asOf
        ? { createdAt: { lte: asOf }, OR: [{ voidedAt: null }, { voidedAt: { gt: asOf } }] }
        : { voidedAt: null }),
      date: { gte: dbDate(addDays(`${month}-01`, -1)), lte: dbDate(lastDayOf(month)) },
    },
    select: {
      id: true,
      date: true,
      awayMin: true,
      abroadMin: true,
      overnight: true,
      excluded: true,
      mealProvided: true,
      lodgingProvided: true,
      mealAtBase: true,
      reason: true,
      createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });
}

/** Поправката, която важи за всеки ден на месеца (по-късната за деня) — за листа на шофьора, с причината. */
export async function effectiveTrasfertaFixes(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
  asOf: Date,
): Promise<TrasfertaFix[]> {
  const byDate = new Map<string, TrasfertaFix>();
  for (const c of await monthTrasfertaCorrections(db, companyId, driverId, month, asOf)) {
    const date = isoDate(c.date);
    if (date.startsWith(month)) byDate.set(date, { date, excluded: c.excluded, reason: c.reason });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Работните интервали: тахографът (шофиране, работа, разположение) и смените от отметките с паузите им. */
async function workIntervals(
  db: Tx,
  companyId: string,
  driverId: string,
  from: Date,
  to: Date,
  settings: PayrollSettings,
  now: Date,
): Promise<Interval[]> {
  const [tacho, punches] = await Promise.all([
    settings.useTacho
      ? db.tachoActivity.findMany({
          where: {
            companyId,
            driverId,
            kind: { in: ['DRIVING', 'WORK', 'AVAILABLE'] },
            start: { lt: to },
            end: { gt: from },
          },
          select: { start: true, end: true },
        })
      : [],
    settings.useApp
      ? db.shiftPunch.findMany({
          where: {
            companyId,
            driverId,
            voidedAt: null,
            at: {
              gte: new Date(from.getTime() - DAY_MS),
              lte: new Date(to.getTime() + MAX_OPEN_MS),
            },
          },
          select: { kind: true, at: true },
          orderBy: [{ at: 'asc' }, { receivedAt: 'asc' }],
        })
      : [],
  ]);
  // Незатворената смяна свършва най-късно след тавана — както в сметката на часовете.
  const until = now < to ? now : to;
  const first = punchIntervals(punches, until);
  const cap = first.shiftStart ? new Date(first.shiftStart.getTime() + MAX_OPEN_MS) : null;
  const iv = cap && cap < until ? punchIntervals(punches, cap) : first;
  return [...tacho, ...iv.work, ...iv.breaks];
}

/** Командировъчните дни на шофьора за месеца, на живо; null — без седалище (офисът го попълва). */
export async function liveTrasferte(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
  settings: PayrollSettings,
  now: Date,
): Promise<TrasfertaDay[] | null> {
  const base = await basePlace(db, companyId);
  if (!base || !settings.trasferteSince) return null;
  const from = romeDayStart(addDays(`${month}-01`, -1));
  const to = romeDayStart(addDays(lastDayOf(month), 2));
  const [driver, devices, corrections, work] = await Promise.all([
    db.driver.findFirst({
      where: { id: driverId, companyId },
      select: { trasfertista: true, payrollG1: true, trasferteInfoAt: true },
    }),
    db.device.findMany({ where: { companyId, driverId }, select: { id: true } }),
    monthTrasfertaCorrections(db, companyId, driverId, month),
    workIntervals(db, companyId, driverId, from, to, settings, now),
  ]);
  if (!driver) return null;
  // Спирката е на този, чийто телефон я е затворил; затворената от офиса — на шофьора на курса.
  const stops = await db.stop.findMany({
    where: {
      companyId,
      status: 'DONE',
      completedAt: {
        gte: new Date(from.getTime() - STOP_WINDOW_MS),
        lt: new Date(to.getTime() + STOP_WINDOW_MS),
      },
      OR: [
        { completedByDeviceId: { in: devices.map((d) => d.id) } },
        { completedByDeviceId: null, trip: { driverId } },
      ],
    },
    select: {
      tripId: true,
      completedAt: true,
      kind: true,
      city: true,
      postalCode: true,
      country: true,
    },
  });
  const fixes = new Map<string, TrasfertaCorrectionInput>();
  for (const c of corrections) {
    const date = isoDate(c.date);
    fixes.set(date, { ...c, date });
  }
  return computeTrasferte({
    month,
    base,
    work,
    stops: stops.flatMap((s) => (s.completedAt ? [{ ...s, at: s.completedAt }] : [])),
    corrections: [...fixes.values()],
    ccnl: settings.ccnl,
    companyRates: settings.trasfertaRates,
    trasfertista: driver.trasfertista,
    g1: driver.payrollG1,
    since: romeDate(settings.trasferteSince),
    // Потвърждението от преди последното включване е за друга информация.
    ackedFrom:
      driver.trasferteInfoAt && driver.trasferteInfoAt >= settings.trasferteSince
        ? romeDate(driver.trasferteInfoAt)
        : null,
  });
}
