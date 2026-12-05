import { addDays } from '../deadlines.js';
import { datesBetween, lastDayOf, romeDayStart } from './time.js';
import type { Interval } from './types.js';

/**
 * Командировките (SPEC инв. 93): предложение по ден в Рим за консултанта, само от завършените спирки и часовете
 * на смяната — никога от GPS позициите. Чиста: без база и без часовник. Данъкът не се смята.
 *
 * Основата (CCNL Logistica, testo unico 25.09.2025): чл. 62, ал. 3 — лентите и сумите от 1.1.2025; ал. 5 — часовете в
 * чужбина по ставките за чужбина; ал. 8 — до 6 непрекъснати часа няма право; ал. 9 — кратките излизания се сумират;
 * чл. 11, ал. 7 — нощувката навън дава само обезщетението, без отделна сума.
 */

export const TRASFERTA_BANDS = ['B6_12', 'B12_18', 'B18_24'] as const;
export type TrasfertaBand = (typeof TRASFERTA_BANDS)[number];

/** Сигналите — само за проверка от офиса и консултанта, без автоматично действие. */
export const TRASFERTA_WARNINGS = ['PLACE_UNKNOWN', 'NO_SHIFT', 'MIXED_COUNTRIES'] as const;
export type TrasfertaWarning = (typeof TRASFERTA_WARNINGS)[number];

export interface TrasfertaPlace {
  city: string | null;
  postalCode: string | null;
  country: string;
}

export interface TrasfertaStop extends TrasfertaPlace {
  tripId: string;
  /** Кога шофьорът я е затворил. */
  at: Date;
  kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
}

/** Последната валидна поправка на офиса за деня — важи изцяло. */
export interface TrasfertaCorrectionInput {
  date: string;
  awayMin: number | null;
  abroadMin: number | null;
  /** Нощта след деня. */
  overnight: boolean | null;
  excluded: boolean;
  mealProvided: boolean;
  lodgingProvided: boolean;
  mealAtBase: boolean;
}

/** Ставките в евроцентове по лента: 6–12, 12–18, 18–24 ч. */
export interface TrasfertaRates {
  it: readonly [number, number, number];
  abroad: readonly [number, number, number];
}

export interface TrasfertaInput {
  month: string;
  base: TrasfertaPlace;
  /** Работните интервали на шофьора (отметки и тахограф), поне от деня преди месеца до деня след него. */
  work: ReadonlyArray<Interval>;
  /** Завършените спирки на шофьора, поне 7 дни преди и след месеца. */
  stops: ReadonlyArray<TrasfertaStop>;
  /** Поправките на месеца и на последния ден преди него. */
  corrections: ReadonlyArray<TrasfertaCorrectionInput>;
  ccnl: 'LOGISTICA_TRASPORTO_MERCI' | 'CUSTOM';
  companyRates: TrasfertaRates | null;
  trasfertista: boolean;
}

export interface TrasfertaDay {
  date: string;
  awayMin: number;
  /** Минутите в чужбина; null — смесен ден без минутите от офиса. */
  abroadMin: number | null;
  countries: string[];
  /** Нощта след деня е навън. */
  overnight: boolean;
  /** Нощта преди деня е била навън: продължение на по-дълга командировка. */
  continues: boolean;
  band: TrasfertaBand | null;
  /** „Proposta“ по лентата; null — без лента, смесен ден или без ставка. */
  amountCents: number | null;
  regime: string;
  mealProvided: boolean;
  lodgingProvided: boolean;
  mealAtBase: boolean;
  corrected: boolean;
  warnings: TrasfertaWarning[];
}

/** CCNL Logistica, чл. 62, ал. 3, т. 1–2 (с. 123 от testo unico 25.09.2025). По-нови суми — само с подновяване. */
const CCNL_LOGISTICA_RATES: ReadonlyArray<{ validFrom: string; rates: TrasfertaRates }> = [
  { validFrom: '2025-01-01', rates: { it: [2380, 3502, 4316], abroad: [3194, 4505, 6249] } },
];

/** Ал. 8: до 6 часа включително няма право („non superi … le sei ore continuative“). */
export function bandOf(awayMin: number): TrasfertaBand | null {
  if (awayMin <= 360) return null;
  if (awayMin <= 720) return 'B6_12';
  if (awayMin <= 1080) return 'B12_18';
  return 'B18_24';
}

/** Етикетът на данъчния режим — само текст; D.Lgs. 117/2026 важи от 1.1.2027 (чл. 377). */
export function regimeOf(date: string, trasfertista: boolean): string {
  if (date < '2027-01-01') return trasfertista ? 'art. 51 c. 6 TUIR' : 'art. 51 c. 5 TUIR';
  return trasfertista
    ? 'art. 53 c. 8 TUIR (D.Lgs. 117/2026)'
    : 'art. 53 c. 7 TUIR (D.Lgs. 117/2026)';
}

/** Името на града без главни букви, ударения, апострофи, тирета и интервали. */
const placeKey = (s: string | null): string =>
  (s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Извън седалището: друга държава или друг град (без град — CAP); null — не може да се каже. */
export function outsideBase(p: TrasfertaPlace, base: TrasfertaPlace): boolean | null {
  if (p.country !== base.country) return true;
  const city = placeKey(p.city);
  const baseCity = placeKey(base.city);
  if (city && baseCity) return city !== baseCity;
  const cap = (p.postalCode ?? '').trim();
  const baseCap = (base.postalCode ?? '').trim();
  if (cap && baseCap) return cap !== baseCap;
  return null;
}

const isOutside = (s: TrasfertaStop, base: TrasfertaPlace): boolean | null =>
  s.kind === 'RETURN' ? false : outsideBase(s, base);

function ccnlRates(date: string): TrasfertaRates | null {
  let found: TrasfertaRates | null = null;
  for (const r of CCNL_LOGISTICA_RATES) if (r.validFrom <= date) found = r.rates;
  return found;
}

const BAND_INDEX: Record<TrasfertaBand, 0 | 1 | 2> = { B6_12: 0, B12_18: 1, B18_24: 2 };

function amountOf(
  input: TrasfertaInput,
  date: string,
  band: TrasfertaBand | null,
  abroad: boolean,
): number | null {
  if (!band) return null;
  const i = BAND_INDEX[band];
  const pick = (r: TrasfertaRates | null): number | null =>
    r ? (abroad ? r.abroad : r.it)[i] : null;
  const own = pick(input.companyRates);
  if (input.ccnl === 'CUSTOM') return own;
  const ccnl = pick(ccnlRates(date));
  if (ccnl === null) return own;
  return Math.max(ccnl, own ?? 0);
}

/**
 * Нощта след деня `date` е навън: завършените спирки на един курс са и преди, и след полунощ, а последната преди
 * нея е извън седалището и не е Rientro.
 */
function awayOvernight(input: TrasfertaInput, date: string): boolean {
  const midnight = romeDayStart(addDays(date, 1)).getTime();
  const byTrip = new Map<string, { last: TrasfertaStop | null; after: boolean }>();
  for (const s of input.stops) {
    const t = byTrip.get(s.tripId) ?? { last: null, after: false };
    if (s.at.getTime() < midnight) {
      if (!t.last || s.at > t.last.at) t.last = s;
    } else t.after = true;
    byTrip.set(s.tripId, t);
  }
  for (const t of byTrip.values()) {
    if (t.last && t.after && isOutside(t.last, input.base) === true) return true;
  }
  return false;
}

/** Последната спирка преди мига — мястото на нощувката. */
function placeBefore(stops: ReadonlyArray<TrasfertaStop>, at: Date): TrasfertaStop | null {
  let found: TrasfertaStop | null = null;
  for (const s of stops) if (s.at < at && (!found || s.at > found.at)) found = s;
  return found;
}

const clip = (iv: Interval, from: Date, to: Date): Interval | null => {
  const start = iv.start < from ? from : iv.start;
  const end = iv.end > to ? to : iv.end;
  return end > start ? { start, end } : null;
};

const minTime = (xs: Date[]): Date | null =>
  xs.length ? new Date(Math.min(...xs.map((x) => x.getTime()))) : null;
const maxTime = (xs: Date[]): Date | null =>
  xs.length ? new Date(Math.max(...xs.map((x) => x.getTime()))) : null;

export function computeTrasferte(input: TrasfertaInput): TrasfertaDay[] {
  const first = `${input.month}-01`;
  const last = lastDayOf(input.month);
  const correction = new Map(input.corrections.map((c) => [c.date, c]));
  const nightAfter = (date: string): boolean =>
    correction.get(date)?.overnight ?? awayOvernight(input, date);
  const out: TrasfertaDay[] = [];
  for (const date of datesBetween(first, last)) {
    const from = romeDayStart(date);
    const to = romeDayStart(addDays(date, 1));
    const fix = correction.get(date);
    if (fix?.excluded) continue;
    const stops = input.stops.filter((s) => s.at >= from && s.at < to);
    const before = nightAfter(addDays(date, -1));
    const after = nightAfter(date);
    const outside = stops.map((s) => isOutside(s, input.base));
    const unknown = outside.includes(null);
    const trasferta = outside.includes(true) || before || after || (fix?.awayMin ?? null) !== null;
    if (!trasferta && !unknown && !fix) continue;

    const work = input.work.flatMap((w) => clip(w, from, to) ?? []);
    const start = before ? from : minTime([...work.map((w) => w.start), ...stops.map((s) => s.at)]);
    const end = after ? to : maxTime([...work.map((w) => w.end), ...stops.map((s) => s.at)]);
    const derivedMin =
      trasferta && start && end ? Math.round((end.getTime() - start.getTime()) / 60_000) : 0;
    const awayMin = fix?.awayMin ?? derivedMin;

    const countries = new Set(stops.map((s) => s.country));
    if (before) {
      const slept = placeBefore(input.stops, from);
      if (slept) countries.add(slept.country);
    }
    if (!before || !after) countries.add(input.base.country);
    const list = [...countries].sort();
    const abroadAll = list.every((c) => c !== input.base.country);
    const mixed = !abroadAll && list.some((c) => c !== input.base.country);
    const abroadMin = fix?.abroadMin ?? (abroadAll ? awayMin : mixed ? null : 0);

    const band = trasferta ? bandOf(awayMin) : null;
    const wholly = abroadMin === 0 || abroadMin === awayMin;
    const warnings: TrasfertaWarning[] = [];
    if (unknown) warnings.push('PLACE_UNKNOWN');
    if (trasferta && !work.length && !(before && after) && fix?.awayMin == null) {
      warnings.push('NO_SHIFT');
    }
    if (mixed) warnings.push('MIXED_COUNTRIES');
    out.push({
      date,
      awayMin,
      abroadMin,
      countries: list,
      overnight: after,
      continues: before,
      band,
      amountCents: wholly ? amountOf(input, date, band, (abroadMin ?? 0) > 0) : null,
      regime: regimeOf(date, input.trasfertista),
      mealProvided: fix?.mealProvided ?? false,
      lodgingProvided: fix?.lodgingProvided ?? false,
      mealAtBase: fix?.mealAtBase ?? false,
      corrected: fix !== undefined,
      warnings,
    });
  }
  return out;
}
