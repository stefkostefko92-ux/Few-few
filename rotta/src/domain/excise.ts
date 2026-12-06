import type { FuelProduct } from './vehicle-tx-fields.js';
import { isHoliday } from './worktime/holidays.js';
import { lastDayOf } from './worktime/time.js';

/**
 * Ориентировъчната справка за възстановяването на акциза върху дизела (SPEC инв. 103, чл. 24-ter TUA). Чиста
 * логика в цели числа: литрите в милилитри, сумите в центове, половината нагоре. Не е декларация и не е данъчен
 * съвет: казва какво липсва, вместо да гадае.
 */

export const EURO_CLASSES = [
  'EURO0',
  'EURO1',
  'EURO2',
  'EURO3',
  'EURO4',
  'EURO5',
  'EURO6',
] as const;
export type EuroClass = (typeof EURO_CLASSES)[number];

/** Масата при пълно натоварване, от която превозното средство влиза (7,5 t). */
export const EXCISE_MIN_MASS_KG = 7_500;
/** Евро 4 и по-ниските са изключени от 01.01.2021. */
const EXCLUDED_EURO: readonly EuroClass[] = ['EURO0', 'EURO1', 'EURO2', 'EURO3', 'EURO4'];

export type ExciseReason =
  | 'MASS_UNKNOWN'
  | 'MASS_UNDER_7500'
  | 'EURO_UNKNOWN'
  | 'EURO_EXCLUDED'
  | 'KM_UNKNOWN'
  | 'RATE_MISSING';

export interface ExciseRate {
  from: string;
  to: string;
  centsPer1000L: number;
}
export interface ExciseVehicle {
  id: string;
  plate: string;
  massKg: number | null;
  euroClass: EuroClass | null;
}
export interface ExciseTx {
  vehicleId: string;
  day: string;
  ml: number;
  product: FuelProduct;
  country: string | null;
}
/** Показание на таблото от курс (инв. 60): датата на курса и км. */
export interface OdoReading {
  vehicleId: string;
  date: string;
  km: number;
}
export interface ExciseInput {
  year: number;
  quarter: number;
  vehicles: readonly ExciseVehicle[];
  tx: readonly ExciseTx[];
  rates: readonly ExciseRate[];
  readings: readonly OdoReading[];
}

export interface ExcisePeriod {
  from: string;
  to: string;
  centsPer1000L: number | null;
  ml: number;
}
export interface ExciseRow {
  vehicleId: string;
  plate: string;
  massKg: number | null;
  euroClass: EuroClass | null;
  dieselMl: number;
  unknownCountryMl: number;
  hvoMl: number;
  foreignMl: number;
  otherMl: number;
  km: number | null;
  cappedMl: number | null;
  periods: ExcisePeriod[];
  estimateCents: number | null;
  reasons: ExciseReason[];
}

const pad = (n: number) => String(n).padStart(2, '0');

export function quarterRange(year: number, quarter: number): { from: string; to: string } {
  const first = (quarter - 1) * 3 + 1;
  return { from: `${year}-${pad(first)}-01`, to: lastDayOf(`${year}-${pad(first + 2)}`) };
}

/**
 * Ориентировъчният срок: последният ден на месеца след тримесечието; в събота, неделя или национален празник —
 * следващият работен ден. Точната дата е в информационната бележка на ADM за тримесечието.
 */
export function claimDeadline(year: number, quarter: number): string {
  const m = quarter * 3 + 1;
  const d = new Date(
    `${m > 12 ? lastDayOf(`${year + 1}-01`) : lastDayOf(`${year}-${pad(m)}`)}T12:00:00Z`,
  );
  const off = (iso: string, day: number) => day === 0 || day === 6 || isHoliday(iso, null);
  while (off(d.toISOString().slice(0, 10), d.getUTCDay())) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** a / b, половината нагоре, за неотрицателни BigInt. */
const divRound = (a: bigint, b: bigint): bigint => (a * 2n + b) / (2n * b);

/** Км в тримесечието: последното показание в него минус последното преди него (иначе първото в него). */
function kmOf(readings: readonly OdoReading[], from: string, to: string): number | null {
  const before = readings.filter((r) => r.date < from).map((r) => r.km);
  const inside = readings.filter((r) => r.date >= from && r.date <= to).map((r) => r.km);
  if (!inside.length || (!before.length && inside.length < 2)) return null;
  const start = before.length ? Math.max(...before) : Math.min(...inside);
  const end = Math.max(...inside);
  return end >= start ? end - start : null;
}

function rowOf(
  v: ExciseVehicle,
  tx: readonly ExciseTx[],
  rates: readonly ExciseRate[],
  readings: readonly OdoReading[],
  q: { from: string; to: string },
): ExciseRow {
  const reasons: ExciseReason[] = [];
  if (v.massKg === null) reasons.push('MASS_UNKNOWN');
  else if (v.massKg < EXCISE_MIN_MASS_KG) reasons.push('MASS_UNDER_7500');
  if (v.euroClass === null) reasons.push('EURO_UNKNOWN');
  else if (EXCLUDED_EURO.includes(v.euroClass)) reasons.push('EURO_EXCLUDED');

  const sum = (f: (t: ExciseTx) => boolean) => tx.filter(f).reduce((n, t) => n + t.ml, 0);
  const abroad = (t: ExciseTx) => t.country !== null && t.country !== 'IT';
  const italian = (t: ExciseTx) =>
    t.product === 'DIESEL' && (t.country === 'IT' || t.country === null);
  const diesel = tx.filter(italian);
  const periods = new Map<string, ExcisePeriod>();
  let missingRate = false;
  for (const t of diesel) {
    const rate = rates.find((r) => r.from <= t.day && t.day <= r.to);
    if (!rate) missingRate = true;
    const key = rate ? rate.from : `?${t.day.slice(0, 7)}`;
    const p = periods.get(key) ?? {
      from: rate?.from ?? `${t.day.slice(0, 7)}-01`,
      to: rate?.to ?? lastDayOf(t.day.slice(0, 7)),
      centsPer1000L: rate?.centsPer1000L ?? null,
      ml: 0,
    };
    p.ml += t.ml;
    periods.set(key, p);
  }
  const dieselMl = diesel.reduce((n, t) => n + t.ml, 0);
  const km = kmOf(readings, q.from, q.to);
  if (km === null) reasons.push('KM_UNKNOWN');
  if (missingRate) reasons.push('RATE_MISSING');
  const cappedMl = km === null ? null : Math.min(dieselMl, km * 1000);

  let estimateCents: number | null = null;
  if (!reasons.length && cappedMl !== null && dieselMl > 0) {
    // Σ (мл × центове на 1000 л), после таванът пропорционално: всичко в BigInt, едно закръгляне накрая.
    const raw = [...periods.values()].reduce(
      (n, p) => n + BigInt(p.ml) * BigInt(p.centsPer1000L ?? 0),
      0n,
    );
    estimateCents = Number(divRound(raw * BigInt(cappedMl), BigInt(dieselMl) * 1_000_000n));
  } else if (!reasons.length) {
    estimateCents = 0;
  }
  return {
    vehicleId: v.id,
    plate: v.plate,
    massKg: v.massKg,
    euroClass: v.euroClass,
    dieselMl,
    unknownCountryMl: sum((t) => t.product === 'DIESEL' && t.country === null),
    // HVO в Италия: възстановим, но сумата зависи от данните на доставчика — отделно, без сума.
    hvoMl: sum((t) => t.product === 'HVO' && !abroad(t)),
    foreignMl: sum((t) => (t.product === 'DIESEL' || t.product === 'HVO') && abroad(t)),
    otherMl: sum((t) => t.product !== 'DIESEL' && t.product !== 'HVO'),
    km,
    cappedMl,
    periods: [...periods.values()].sort((a, b) => a.from.localeCompare(b.from)),
    estimateCents,
    reasons,
  };
}

export function exciseEstimate(input: ExciseInput) {
  const q = quarterRange(input.year, input.quarter);
  const inQuarter = input.tx.filter((t) => t.day >= q.from && t.day <= q.to);
  const rows = input.vehicles
    .filter((v) => inQuarter.some((t) => t.vehicleId === v.id))
    .map((v) =>
      rowOf(
        v,
        inQuarter.filter((t) => t.vehicleId === v.id),
        input.rates,
        input.readings.filter((r) => r.vehicleId === v.id),
        q,
      ),
    )
    .sort((a, b) => a.plate.localeCompare(b.plate));
  return {
    ...q,
    deadline: claimDeadline(input.year, input.quarter),
    rows,
    totals: {
      vehicles: rows.length,
      estimateCents: rows.reduce((n, r) => n + (r.estimateCents ?? 0), 0),
    },
  };
}
export type ExciseReport = ReturnType<typeof exciseEstimate>;
