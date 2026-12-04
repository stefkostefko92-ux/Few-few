import { addDays, romeDate } from '../deadlines.js';
import { isHoliday } from './holidays.js';
import {
  AVG_MAX,
  WEEK_MAX,
  OVERTIME_YEAR_MAX,
  dayWarnings,
  gapsOf,
  noBreakDates,
} from './limits.js';
import { punchIntervals } from './punches.js';
import {
  datesBetween,
  lastDayOf,
  minutesOf,
  mondayOf,
  overlapMin,
  romeDayStart,
  romeInstant,
  splitByRomeDay,
  weekdayOf,
  worktimeRange,
} from './time.js';
import type {
  AdjustCategory,
  DaySource,
  Interval,
  PunchKind,
  TachoKindName,
  Warning,
  WorktimeConfig,
} from './types.js';

/** Сметката на работното време по дни в Europe/Rome (SPEC инв. 91). Чиста: без база и без часовник. */

export interface WorktimeInput {
  month: string;
  config: WorktimeConfig;
  tacho: ReadonlyArray<{ start: Date; end: Date; kind: TachoKindName }>;
  punches: ReadonlyArray<{ kind: PunchKind; at: Date }>;
  adjustments: ReadonlyArray<{ date: string; category: AdjustCategory; minutes: number }>;
  now: Date;
  /** Извънредният от затворените месеци на същата година преди този. */
  priorYearOvertimeMin: number;
}

export interface DayRow {
  date: string;
  source: DaySource | null;
  drivingMin: number;
  otherWorkMin: number;
  availableMin: number;
  breakMin: number;
  adjustWorkMin: number;
  adjustAvailableMin: number;
  workMin: number;
  ordinaryMin: number;
  overtimeMin: number;
  nightMin: number;
  holidayMin: number;
  sundayMin: number;
  holiday: boolean;
  warnings: Warning[];
}

export interface WeekRow {
  monday: string;
  workMin: number;
  warnings: Warning[];
}

export const TOTAL_KEYS = [
  'drivingMin',
  'otherWorkMin',
  'availableMin',
  'breakMin',
  'workMin',
  'ordinaryMin',
  'overtimeMin',
  'nightMin',
  'holidayMin',
  'sundayMin',
] as const;
export type Totals = Record<(typeof TOTAL_KEYS)[number], number>;

export interface WorktimeResult {
  month: string;
  days: DayRow[];
  weeks: WeekRow[];
  totals: Totals;
  warnings: Warning[];
}

/**
 * Незатворена смяна се брои до сега, но най-много 15 ч от началото: денонощието минус най-кратката дневна
 * почивка по Рег. 561/2006 (9 ч). Забравеното „Fine turno“ не трупа дни работа.
 */
export const MAX_OPEN_MS = 15 * 3_600_000;

interface Bucket {
  driving: number;
  work: number;
  available: number;
  tachoWork: Interval[];
  appWork: Interval[];
  adjWork: number;
  adjAvailable: number;
  open: boolean;
}

const emptyBucket = (): Bucket => ({
  driving: 0,
  work: 0,
  available: 0,
  tachoWork: [],
  appWork: [],
  adjWork: 0,
  adjAvailable: 0,
  open: false,
});

/** До минута: картата на тахографа е по минути, отметките — със секунди. */
const toMinute = (d: Date): Date => new Date(Math.floor(d.getTime() / 60_000) * 60_000);
const sum = (xs: readonly Interval[]): number => xs.reduce((s, x) => s + minutesOf(x), 0);

function nightMinOf(date: string, work: readonly Interval[], c: WorktimeConfig): number {
  const dayEnd = romeDayStart(addDays(date, 1));
  const windows: Interval[] =
    c.nightFromMin > c.nightToMin
      ? [
          { start: romeInstant(date, 0), end: romeInstant(date, c.nightToMin) },
          { start: romeInstant(date, c.nightFromMin), end: dayEnd },
        ]
      : [{ start: romeInstant(date, c.nightFromMin), end: romeInstant(date, c.nightToMin) }];
  return work.reduce((s, x) => s + windows.reduce((t, w) => t + overlapMin(x, w), 0), 0);
}

function collect(input: WorktimeInput, from: Date, to: Date): Map<string, Bucket> {
  const buckets = new Map<string, Bucket>();
  const at = (date: string): Bucket => {
    let b = buckets.get(date);
    if (!b) buckets.set(date, (b = emptyBucket()));
    return b;
  };
  const clip = (iv: Interval): Interval | null => {
    const start = iv.start < from ? from : iv.start;
    const end = iv.end > to ? to : iv.end;
    return end > start ? { start, end } : null;
  };
  const parts = (iv: Interval) => {
    const c = clip(iv);
    return c ? splitByRomeDay(c) : [];
  };

  for (const t of input.tacho) {
    if (t.kind !== 'DRIVING' && t.kind !== 'WORK' && t.kind !== 'AVAILABLE') continue;
    for (const p of parts({ start: toMinute(t.start), end: toMinute(t.end) })) {
      const b = at(p.date);
      const m = minutesOf(p);
      if (t.kind === 'AVAILABLE') b.available += m;
      else {
        if (t.kind === 'DRIVING') b.driving += m;
        else b.work += m;
        b.tachoWork.push({ start: p.start, end: p.end });
      }
    }
  }

  const punches = input.punches
    .map((p) => ({ kind: p.kind, at: toMinute(p.at) }))
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const now = toMinute(input.now);
  const first = punchIntervals(punches, now);
  const cap = first.openFrom ? new Date(first.openFrom.getTime() + MAX_OPEN_MS) : null;
  const iv = cap && cap < now ? punchIntervals(punches, cap) : first;
  for (const w of iv.work)
    for (const p of parts(w)) at(p.date).appWork.push({ start: p.start, end: p.end });
  if (iv.openFrom) at(romeDate(iv.openFrom)).open = true;

  for (const a of input.adjustments) {
    const b = at(a.date);
    if (a.category === 'WORK') b.adjWork += a.minutes;
    else b.adjAvailable += a.minutes;
  }
  return buckets;
}

function dayRow(date: string, b: Bucket, c: WorktimeConfig, noBreak: Set<string>): DayRow {
  const hasTacho = c.useTacho && b.driving + b.work + b.available > 0;
  const appMin = c.useApp ? sum(b.appWork) : 0;
  const hasApp = appMin > 0;
  const hasAdj = b.adjWork !== 0 || b.adjAvailable !== 0;
  const source: DaySource | null = hasTacho
    ? hasApp
      ? 'MIXED'
      : 'TACHO'
    : hasApp
      ? 'APP'
      : hasAdj
        ? 'OFFICE'
        : null;
  const work = hasTacho ? b.tachoWork : hasApp ? b.appWork : [];
  const drivingMin = hasTacho ? b.driving : 0;
  const otherWorkMin = hasTacho ? b.work : appMin;
  const baseAvailable = hasTacho ? b.available : 0;
  const workRaw = drivingMin + otherWorkMin + b.adjWork;
  const availableRaw = baseAvailable + b.adjAvailable;
  const workMin = Math.max(0, workRaw);
  const holiday = isHoliday(date, c.patronDay);

  const warnings = new Set<Warning>(dayWarnings(date, work));
  if (noBreak.has(date)) warnings.add('NO_BREAK_6H');
  if (b.open && c.useApp) warnings.add('OPEN_SHIFT');
  if (source === 'MIXED' && Math.abs(appMin - (b.driving + b.work + b.available)) > 60) {
    warnings.add('PUNCH_TACHO_MISMATCH');
  }
  if (workRaw < 0 || availableRaw < 0) warnings.add('NEGATIVE_ADJUSTED');

  return {
    date,
    source,
    drivingMin,
    otherWorkMin,
    availableMin: Math.max(0, availableRaw),
    breakMin: gapsOf(work).reduce((s, g) => s + g, 0),
    adjustWorkMin: b.adjWork,
    adjustAvailableMin: b.adjAvailable,
    workMin,
    ordinaryMin: 0,
    overtimeMin: 0,
    nightMin: Math.min(workMin, nightMinOf(date, work, c)),
    holidayMin: holiday ? workMin : 0,
    sundayMin: weekdayOf(date) === 0 ? workMin : 0,
    holiday,
    warnings: [...warnings].sort(),
  };
}

export function computeWorktime(input: WorktimeInput): WorktimeResult {
  const c = input.config;
  const range = worktimeRange(input.month);
  const first = `${input.month}-01`;
  const last = lastDayOf(input.month);
  const buckets = collect(input, range.from, range.to);

  const all = datesBetween(range.fromDate, last).map((d) => {
    const b = buckets.get(d) ?? emptyBucket();
    return { b, d };
  });
  const allWork = all.flatMap(({ b }) => {
    const hasTacho = c.useTacho && b.driving + b.work + b.available > 0;
    return hasTacho ? b.tachoWork : c.useApp ? b.appWork : [];
  });
  const noBreak = noBreakDates(allWork);
  const rows = all.map(({ d, b }) => dayRow(d, b, c, noBreak));

  // 39 ч (или колкото е в настройките) седмично, по реда на дните; остатъкът е извънреден.
  let left = 0;
  for (const r of rows) {
    if (weekdayOf(r.date) === 1) left = c.weeklyNormalMin;
    r.ordinaryMin = Math.min(r.workMin, left);
    r.overtimeMin = r.workMin - r.ordinaryMin;
    left -= r.ordinaryMin;
  }

  const byWeek = new Map<string, number>();
  for (const r of rows)
    byWeek.set(mondayOf(r.date), (byWeek.get(mondayOf(r.date)) ?? 0) + r.workMin);
  const weeks: WeekRow[] = [...byWeek]
    .filter(([monday]) => monday <= last && addDays(monday, 6) >= first)
    .map(([monday, workMin]) => ({
      monday,
      workMin,
      warnings: workMin > WEEK_MAX ? (['WEEK_OVER_60'] as Warning[]) : [],
    }));

  const days = rows.filter((r) => r.date >= first);
  const totals = Object.fromEntries(
    TOTAL_KEYS.map((k) => [k, days.reduce((s, r) => s + r[k], 0)]),
  ) as Totals;

  const warnings: Warning[] = [];
  const allWorkMin = rows.reduce((s, r) => s + r.workMin, 0);
  if (byWeek.size > 0 && allWorkMin / byWeek.size > AVG_MAX) warnings.push('AVG_OVER_48');
  if (input.priorYearOvertimeMin + totals.overtimeMin > OVERTIME_YEAR_MAX)
    warnings.push('OVERTIME_YEAR_165');

  return { month: input.month, days, weeks, totals, warnings };
}
