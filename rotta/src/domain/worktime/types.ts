/** Часовете за заплатите (SPEC инв. 91): общите типове на чистата сметка. */

export const PUNCH_KINDS = ['START', 'BREAK_START', 'BREAK_END', 'END'] as const;
export type PunchKind = (typeof PUNCH_KINDS)[number];

export type TachoKindName = 'DRIVING' | 'WORK' | 'AVAILABLE' | 'REST' | 'UNKNOWN';

export interface Interval {
  start: Date;
  end: Date;
}

export interface WorktimeConfig {
  /** Нормалните минути за седмицата (CCNL Logistica: 39 ч = 2340). */
  weeklyNormalMin: number;
  /** Нощният прозорец по стенния час в Рим, в минути от полунощ (22:00–06:00 = 1320–360). */
  nightFromMin: number;
  nightToMin: number;
  /** Патронният празник „MM-DD“. */
  patronDay: string | null;
  useTacho: boolean;
  useApp: boolean;
  /** Работните дни в седмицата за отсъствията (SPEC инв. 92): 5 (пон.–пет.) или 6 (пон.–съб.). */
  workDaysPerWeek: 5 | 6;
}

export const DEFAULT_WORKTIME: WorktimeConfig = {
  weeklyNormalMin: 2340,
  nightFromMin: 1320,
  nightToMin: 360,
  patronDay: null,
  useTacho: true,
  useApp: true,
  workDaysPerWeek: 5,
};

/** Сигналите — само „indicativo“, без автоматично действие (чл. 1-bis D.Lgs. 152/1997). */
export const WARNINGS = [
  'OPEN_SHIFT',
  // Затворена смяна над 15 ч: броят се всички минути, офисът проверява късно натиснат „Fine turno“.
  'LONG_SHIFT',
  'PUNCH_TACHO_MISMATCH',
  'NEGATIVE_ADJUSTED',
  'NO_BREAK_6H',
  'SHORT_BREAK',
  'NIGHT_OVER_10H',
  'WEEK_OVER_60',
  'AVG_OVER_48',
  'OVERTIME_YEAR_165',
  // Цял ден отсъствие и работа в същия ден (SPEC инв. 92).
  'ABSENCE_WITH_WORK',
] as const;
export type Warning = (typeof WARNINGS)[number];

export const DAY_SOURCES = ['TACHO', 'APP', 'MIXED', 'OFFICE'] as const;
export type DaySource = (typeof DAY_SOURCES)[number];

export const ADJUST_CATEGORIES = ['WORK', 'AVAILABLE'] as const;
export type AdjustCategory = (typeof ADJUST_CATEGORIES)[number];

/** Седмицата (понеделник–неделя в Рим): работата в Rotta и часовете при друг работодател — отделно. */
export interface WeekRow {
  monday: string;
  workMin: number;
  /** Часовете при друг работодател, обявени от шофьора; влизат само в лимитите. */
  otherMin: number;
  warnings: Warning[];
}
