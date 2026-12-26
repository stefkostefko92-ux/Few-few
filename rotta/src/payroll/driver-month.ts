import { romeDate } from '../domain/deadlines.js';
import { monthRange } from '../domain/month.js';
import { dbDate, dbDatesUntilMonthEnd, isoDate, monthMondays } from '../domain/worktime/time.js';
import type { AdjustCategory, PunchKind } from '../domain/worktime/types.js';
import type { Tx } from '../http/deps.js';

/**
 * Какво е пипал офисът в месеца на шофьора и какво е обявил той за друг работодател (SPEC инв. 91). Шофьорът го
 * вижда в приложението и в PDF-а, преди да потвърди: поправка без следа не потвърждава никой.
 */

const CORRECTION_TYPES = [
  'PUNCH_ADDED',
  'PUNCH_VOIDED',
  'ADJUSTMENT',
  'ADJUSTMENT_VOIDED',
] as const;
type CorrectionType = (typeof CORRECTION_TYPES)[number];

export interface Correction {
  type: CorrectionType;
  /** Денят в Рим, за който е поправката. */
  date: string;
  /** Часът на отметката; при поправка на минути — null. */
  at: Date | null;
  punchKind: PunchKind | null;
  category: AdjustCategory | null;
  minutes: number | null;
  reason: string;
}

export interface OtherWeek {
  monday: string;
  minutes: number;
}

const byDateThenAt = (a: Correction, b: Correction): number =>
  a.date.localeCompare(b.date) || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0);

export async function monthCorrections(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
): Promise<Correction[]> {
  const { from, to } = monthRange(month);
  const [punches, adjustments] = await Promise.all([
    db.shiftPunch.findMany({
      where: {
        companyId,
        driverId,
        at: { gte: from, lt: to },
        OR: [{ source: 'OFFICE' }, { voidedAt: { not: null } }],
      },
      select: {
        kind: true,
        at: true,
        source: true,
        reason: true,
        voidedAt: true,
        voidReason: true,
      },
      orderBy: { at: 'asc' },
    }),
    db.workAdjustment.findMany({
      where: {
        companyId,
        driverId,
        date: dbDatesUntilMonthEnd(month),
      },
      select: {
        date: true,
        category: true,
        minutes: true,
        reason: true,
        voidedAt: true,
        voidReason: true,
      },
      orderBy: { date: 'asc' },
    }),
  ]);
  const out: Correction[] = [];
  for (const p of punches) {
    const base = {
      date: romeDate(p.at),
      at: p.at,
      punchKind: p.kind,
      category: null,
      minutes: null,
    };
    if (p.source === 'OFFICE') out.push({ type: 'PUNCH_ADDED', ...base, reason: p.reason ?? '' });
    if (p.voidedAt) out.push({ type: 'PUNCH_VOIDED', ...base, reason: p.voidReason ?? '' });
  }
  for (const a of adjustments) {
    const base = {
      date: isoDate(a.date),
      at: null,
      punchKind: null,
      category: a.category,
      minutes: a.minutes,
    };
    out.push({ type: 'ADJUSTMENT', ...base, reason: a.reason });
    if (a.voidedAt) out.push({ type: 'ADJUSTMENT_VOIDED', ...base, reason: a.voidReason ?? '' });
  }
  return out.sort(byDateThenAt);
}

export async function monthOtherWeeks(
  db: Tx,
  companyId: string,
  driverId: string,
  month: string,
): Promise<OtherWeek[]> {
  const mondays = monthMondays(month);
  const rows = await db.otherEmployerWeek.findMany({
    where: { companyId, driverId, monday: { in: mondays.map(dbDate) } },
    select: { monday: true, minutes: true },
    orderBy: { monday: 'asc' },
  });
  return rows.map((r) => ({ monday: isoDate(r.monday), minutes: r.minutes }));
}
