import { addDays } from '../deadlines.js';
import { datesBetween, lastDayOf, romeDayStart } from './time.js';
import {
  amountOf,
  bandOf,
  outsideBase,
  regimeOf,
  type AmountSource,
  type TrasfertaBand,
  type TrasfertaPlace,
  type TrasfertaRates,
} from './trasferta-rules.js';
import type { Interval } from './types.js';

export {
  amountOf,
  bandOf,
  outsideBase,
  regimeOf,
  TRASFERTA_BANDS,
  type AmountSource,
  type TrasfertaBand,
  type TrasfertaPlace,
  type TrasfertaRates,
} from './trasferta-rules.js';

/**
 * Командировките (SPEC инв. 93): предложение по ден в Рим за консултанта, само от завършените спирки (мястото и
 * часът на затваряне) и часовете на смяната — никога от GPS позициите. Чиста: без база и без часовник. Данъкът не
 * се смята. Правилата на CCNL са в `trasferta-rules.ts`.
 */

/** Сигналите — само за проверка от офиса и консултанта, без автоматично действие. */
export const TRASFERTA_WARNINGS = [
  'PLACE_UNKNOWN',
  'NO_SHIFT',
  'MIXED_COUNTRIES',
  'RETURN_MIDDAY',
  'MEAL_AT_BASE',
  'G1_AGREEMENT',
  'INFO_NOT_ACKED',
] as const;
export type TrasfertaWarning = (typeof TRASFERTA_WARNINGS)[number];

export interface TrasfertaStop extends TrasfertaPlace {
  tripId: string;
  /** Кога спирката е затворена. */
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
  /** Параметър G1 (чл. 62, ал. 3 → чл. 11 quinquies, ал. 7): обезщетението е по фирмено споразумение. */
  g1: boolean;
  /** Денят в Рим, от който модулът е включен: по-ранните спирки и часове не се ползват (чл. 13 GDPR). */
  since: string;
  /** Денят в Рим, от който шофьорът е потвърдил информацията с командировките; null — не е. */
  ackedFrom: string | null;
}

export interface TrasfertaDay {
  date: string;
  awayMin: number;
  /** Минутите в чужбина; null — смесен ден или неизвестно място, без минутите от офиса. */
  abroadMin: number | null;
  countries: string[];
  /** Нощта след деня е навън. */
  overnight: boolean;
  /** Нощта преди деня е била навън: продължение на по-дълга командировка. */
  continues: boolean;
  band: TrasfertaBand | null;
  /** Бруто „proposta“ по лентата; null — без лента, за проверка или без ставка. */
  amountCents: number | null;
  amountSource: AmountSource | null;
  /** Лентата не стига за перото: смесен ден, неизвестно място, връщане посред деня, хранене в базата, G1. */
  verify: boolean;
  regime: string;
  mealProvided: boolean;
  lodgingProvided: boolean;
  mealAtBase: boolean;
  corrected: boolean;
  warnings: TrasfertaWarning[];
}

const isOutside = (s: TrasfertaStop, base: TrasfertaPlace): boolean | null =>
  s.kind === 'RETURN' ? false : outsideBase(s, base);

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

/** Връщане в базата, след което денят продължава извън седалището (ал. 9 — сумата на излизанията). */
const returnMidday = (stops: TrasfertaStop[], base: TrasfertaPlace): boolean =>
  stops.some(
    (r) => r.kind === 'RETURN' && stops.some((s) => s.at > r.at && isOutside(s, base) === true),
  );

export function computeTrasferte(raw: TrasfertaInput): TrasfertaDay[] {
  // Преди включването нищо от спирките и часовете не се ползва; тези дни офисът въвежда с поправка.
  const sinceAt = romeDayStart(raw.since);
  const input: TrasfertaInput = {
    ...raw,
    stops: raw.stops.filter((s) => s.at >= sinceAt),
    work: raw.work.flatMap((w) => clip(w, sinceAt, w.end) ?? []),
  };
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
    if (date < input.since && fix?.awayMin == null) continue;
    const stops = input.stops
      .filter((s) => s.at >= from && s.at < to)
      .sort((a, b) => +a.at - +b.at);
    const before = nightAfter(addDays(date, -1));
    const after = nightAfter(date);
    const outside = stops.map((s) => isOutside(s, input.base));
    const unknown = outside.includes(null);
    const trasferta = outside.includes(true) || before || after || (fix?.awayMin ?? null) !== null;
    if (!trasferta && !unknown && !fix) continue;

    const work = input.work.flatMap((w) => clip(w, from, to) ?? []);
    const start = before ? from : minTime([...work.map((w) => w.start), ...stops.map((s) => s.at)]);
    // Денят свършва с последното връщане в базата, след което няма спирка извън седалището: работата и спирките в
    // базата след него (напр. товарене за утре) не са командировка.
    const back = stops.findLast((s) => s.kind === 'RETURN');
    const backFinal =
      back && !stops.some((s) => s.at > back.at && isOutside(s, input.base) === true) ? back : null;
    const end = after
      ? to
      : backFinal
        ? backFinal.at
        : maxTime([...work.map((w) => w.end), ...stops.map((s) => s.at)]);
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
    // Без нито една известна държава (няма спирки, нито място на нощувката) денят не е „в чужбина“ — не се знае.
    const known = list.length > 0;
    const abroadAll = known && list.every((c) => c !== input.base.country);
    const mixed = !abroadAll && list.some((c) => c !== input.base.country);
    // Часовете в чужбина от поправката не минават часовете извън седалището.
    const abroadMin =
      fix?.abroadMin != null
        ? Math.min(fix.abroadMin, awayMin)
        : abroadAll
          ? awayMin
          : mixed || !known
            ? null
            : 0;

    const band = trasferta ? bandOf(awayMin) : null;
    const midday = returnMidday(stops, input.base);
    const mealAtBase = fix?.mealAtBase ?? false;
    const partial = abroadMin === null || (abroadMin > 0 && abroadMin < awayMin);
    const verify = band !== null && (partial || midday || mealAtBase || input.g1);
    const amount = band && !verify ? amountOf(input, date, band, (abroadMin ?? 0) > 0) : null;
    const warnings: TrasfertaWarning[] = [];
    if (unknown || !known) warnings.push('PLACE_UNKNOWN');
    if (trasferta && !work.length && !(before && after) && fix?.awayMin == null) {
      warnings.push('NO_SHIFT');
    }
    if (mixed) warnings.push('MIXED_COUNTRIES');
    if (midday) warnings.push('RETURN_MIDDAY');
    if (band && mealAtBase) warnings.push('MEAL_AT_BASE');
    if (band && input.g1) warnings.push('G1_AGREEMENT');
    if (input.ackedFrom === null || date < input.ackedFrom) warnings.push('INFO_NOT_ACKED');
    out.push({
      date,
      awayMin,
      abroadMin,
      countries: list,
      overnight: after,
      continues: before,
      band,
      amountCents: amount?.cents ?? null,
      amountSource: amount?.source ?? null,
      verify,
      regime: regimeOf(date, input.trasfertista),
      mealProvided: fix?.mealProvided ?? false,
      lodgingProvided: fix?.lodgingProvided ?? false,
      mealAtBase,
      corrected: fix !== undefined,
      warnings,
    });
  }
  return out;
}
