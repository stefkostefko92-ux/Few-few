import type { FuelClass } from '../domain/fuel-class.js';

/**
 * Делът на горивото във фактурата (SPEC инв. 90; чл. 83-bis, ал. 5-bis DL 112/2008, в сила от 24.10.2026). Чиста
 * функция: при неписмен договор делът = основата на реда × минималния процент на MIT за тримесечието на курса и
 * класа. Сумите и ДДС на фактурата не се променят — делът само се показва отделно.
 */

export const FUEL_QUOTA_FROM = '2026-10-24';

export const FUEL_STATUSES = [
  'NOT_REQUIRED',
  'OK',
  'CONTRACT_UNKNOWN',
  'CLASS_UNKNOWN',
  'MIT_MISSING',
] as const;
export type FuelStatus = (typeof FUEL_STATUSES)[number];

/** Статусите, при които делът е нужен, а не е сметнат — фактурата е „da completare“. */
export const FUEL_PENDING: ReadonlySet<FuelStatus> = new Set([
  'CONTRACT_UNKNOWN',
  'CLASS_UNKNOWN',
  'MIT_MISSING',
]);

export const CONTRACT_ELEMENTS = ['a', 'b', 'c', 'c-bis', 'd', 'e', 'e-bis'] as const;

export interface ContractRef {
  validFrom: string;
  written: boolean;
}
export interface IncidenceRef {
  year: number;
  quarter: number;
  fuelClass: FuelClass;
  minBp: number;
}
export interface FuelLine {
  /** Датата на курса (ГГГГ-ММ-ДД); `null` за ред без курс. */
  tripDate: string | null;
  baseCents: number;
  fuelClass: FuelClass | null;
}
export interface FuelResult {
  status: FuelStatus;
  fuelClass: FuelClass | null;
  bp: number | null;
  period: string | null;
  quotaCents: number | null;
}

export function quarterOf(day: string): { year: number; quarter: number } {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  return { year, quarter: Math.floor((month - 1) / 3) + 1 };
}

const periodOf = (day: string): string => {
  const q = quarterOf(day);
  return `${q.year}-Q${q.quarter}`;
};

/** Основата × базисните точки / 10 000 — половината нагоре, цели центове. */
export function quotaOf(baseCents: number, bp: number): number {
  const sign = baseCents < 0 ? -1 : 1;
  return sign * Math.floor((Math.abs(baseCents) * bp + 5_000) / 10_000);
}

/** Договорът с най-късна `validFrom`, която не е след датата. */
export function contractAt<T extends ContractRef>(contracts: readonly T[], day: string): T | null {
  let found: T | null = null;
  for (const c of contracts) {
    if (c.validFrom <= day && (!found || c.validFrom > found.validFrom)) found = c;
  }
  return found;
}

export function fuelOf(
  line: FuelLine,
  contracts: readonly ContractRef[],
  incidences: readonly IncidenceRef[],
): FuelResult {
  const none: FuelResult = {
    status: 'NOT_REQUIRED',
    fuelClass: null,
    bp: null,
    period: null,
    quotaCents: null,
  };
  const day = line.tripDate;
  if (!day || day < FUEL_QUOTA_FROM) return none;
  const contract = contractAt(contracts, day);
  if (contract?.written) return none;
  const period = periodOf(day);
  const known = { ...none, fuelClass: line.fuelClass, period };
  if (!contract) return { ...known, status: 'CONTRACT_UNKNOWN' };
  if (!line.fuelClass) return { ...known, status: 'CLASS_UNKNOWN' };
  const q = quarterOf(day);
  const mit = incidences.find(
    (i) => i.year === q.year && i.quarter === q.quarter && i.fuelClass === line.fuelClass,
  );
  if (!mit) return { ...known, status: 'MIT_MISSING' };
  return { ...known, status: 'OK', bp: mit.minBp, quotaCents: quotaOf(line.baseCents, mit.minBp) };
}

/** Цели центове или базисни точки → „1234,56“ (десетична запетая, без float). */
const itDecimal = (n: number): string => {
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return `${sign}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, '0')}`;
};

export interface FuelQuota {
  quotaCents: number;
  bp: number;
  fuelClass: FuelClass;
  period: string;
}

/** Текстът след описанието на реда (XML и PDF копието). */
export function fuelNote(f: FuelQuota): string {
  const [year, q] = f.period.split('-Q');
  return (
    ` - di cui quota carburante EUR ${itDecimal(f.quotaCents)} (art. 83-bis c. 5-bis DL 112/2008, ` +
    `valore minimo MIT ${itDecimal(f.bp)}% classe ${f.fuelClass}, T${q ?? ''}/${year ?? ''})`
  );
}

/** Записаният ред → делът, ако е сметнат. */
export function fuelQuotaOf(l: {
  fuelStatus: string | null;
  fuelQuotaCents: number | null;
  fuelBp: number | null;
  fuelClass: FuelClass | null;
  fuelPeriod: string | null;
}): FuelQuota | null {
  if (
    l.fuelStatus !== 'OK' ||
    l.fuelQuotaCents === null ||
    l.fuelBp === null ||
    !l.fuelClass ||
    !l.fuelPeriod
  ) {
    return null;
  }
  return {
    quotaCents: l.fuelQuotaCents,
    bp: l.fuelBp,
    fuelClass: l.fuelClass,
    period: l.fuelPeriod,
  };
}
