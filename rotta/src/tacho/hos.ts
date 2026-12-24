import { merge, type Activity, type TachoKind } from './card.js';

/**
 * Времето за шофиране и почивка по Рег. (ЕО) 561/2006 — ОРИЕНТИРОВЪЧНО (SPEC инв. 69): за планиране в офиса, не
 * официален анализ. Всичко е в минути и UTC (като в тахографа). Почивка = REST или неизвестно (картата не е в
 * тахографа, или няма запис); разполагаемост и друга работа не са почивка.
 * - чл. 7: след 4 ч 30 мин шофиране — почивка 45 мин (или 15 + 30);
 * - чл. 6(1): дневно шофиране до 9 ч, до 10 ч два пъти седмично;
 * - чл. 6(2)–(3): до 56 ч седмично и 90 ч за две последователни седмици;
 * - чл. 8(2): в 24 ч след края на предишната дневна почивка — нова дневна почивка ≥ 9 ч (редовна 11 ч);
 * - чл. 8(6): седмичната почивка (≥ 24 ч) започва най-късно 6 × 24 ч след края на предишната.
 */

export type InfringementKind =
  | 'CONTINUOUS_DRIVING'
  | 'DAILY_DRIVING'
  | 'DAILY_DRIVING_EXTENSIONS'
  | 'WEEKLY_DRIVING'
  | 'FORTNIGHT_DRIVING'
  | 'DAILY_REST'
  | 'WEEKLY_REST';

export interface Infringement {
  kind: InfringementKind;
  at: string;
  /** Колко е било (минути; за удълженията — брой). */
  value: number;
  /** Колко е позволено. */
  limit: number;
}

export interface DayTotals {
  date: string;
  driving: number;
  work: number;
  available: number;
  rest: number;
  unknown: number;
}

const MIN = 60_000;
const DAILY_REST = 9 * 60;
const WEEKLY_REST = 24 * 60;
const iso = (t: number) => new Date(t).toISOString();
const minutes = (a: { start: number; end: number }) => (a.end - a.start) / MIN;
const isRest = (k: TachoKind) => k === 'REST' || k === 'UNKNOWN';

interface Seg {
  start: number;
  end: number;
  kind: TachoKind;
}

/** Понеделник 00:00 UTC на седмицата. */
const weekStart = (t: number): number => {
  const d = new Date(t);
  const day = (d.getUTCDay() + 6) % 7;
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - day * 86_400_000;
};

export function analyze(input: Activity[]): { days: DayTotals[]; infringements: Infringement[] } {
  const acts = merge(input);
  if (acts.length === 0) return { days: [], infringements: [] };
  // Пропуските между записите са неизвестно време (картата не е била в тахографа).
  const segs: Seg[] = [];
  for (const a of acts) {
    const last = segs.at(-1);
    if (last && a.start.getTime() > last.end)
      segs.push({ start: last.end, end: a.start.getTime(), kind: 'UNKNOWN' });
    segs.push({ start: a.start.getTime(), end: a.end.getTime(), kind: a.kind });
  }
  const first = segs[0]!.start;
  const last = segs.at(-1)!.end;
  const out: Infringement[] = [];

  // Суми по ден (UTC); отрязъкът се дели през полунощ.
  const totals = new Map<string, DayTotals>();
  for (const s of segs) {
    let t = s.start;
    while (t < s.end) {
      const dayEnd = Date.UTC(
        new Date(t).getUTCFullYear(),
        new Date(t).getUTCMonth(),
        new Date(t).getUTCDate() + 1,
      );
      const to = Math.min(dayEnd, s.end);
      const key = iso(t).slice(0, 10);
      const d = totals.get(key) ?? {
        date: key,
        driving: 0,
        work: 0,
        available: 0,
        rest: 0,
        unknown: 0,
      };
      const m = (to - t) / MIN;
      if (s.kind === 'DRIVING') d.driving += m;
      else if (s.kind === 'WORK') d.work += m;
      else if (s.kind === 'AVAILABLE') d.available += m;
      else if (s.kind === 'REST') d.rest += m;
      else d.unknown += m;
      totals.set(key, d);
      t = to;
    }
  }

  // Почивките като блокове: съседните REST/неизвестно са едно.
  const rests: { start: number; end: number }[] = [];
  for (const s of segs) {
    if (!isRest(s.kind)) continue;
    const r = rests.at(-1);
    if (r && r.end === s.start) r.end = s.end;
    else rests.push({ start: s.start, end: s.end });
  }

  // чл. 7: непрекъснато шофиране.
  let driving = 0;
  let split15 = false;
  let flagged: Infringement | null = null;
  for (const s of segs) {
    const m = minutes(s);
    if (s.kind === 'DRIVING') {
      driving += m;
      if (driving > 270) {
        if (!flagged) {
          flagged = { kind: 'CONTINUOUS_DRIVING', at: iso(s.end), value: driving, limit: 270 };
          out.push(flagged);
        } else flagged.value = driving;
      }
    } else if (isRest(s.kind)) {
      if (m >= 45 || (split15 && m >= 30)) {
        driving = 0;
        split15 = false;
        flagged = null;
      } else if (m >= 15) split15 = true;
    }
  }

  // чл. 6(1): дневното шофиране между дневни почивки (≥ 9 ч).
  const dailyRests = rests.filter((r) => minutes(r) >= DAILY_REST);
  const bounds = [first, ...dailyRests.flatMap((r) => [r.start, r.end]), last];
  const extensions = new Map<number, number>();
  for (let i = 0; i + 1 < bounds.length; i += 2) {
    const from = bounds[i]!;
    const to = bounds[i + 1]!;
    if (to <= from) continue;
    const d = segs
      .filter((s) => s.kind === 'DRIVING' && s.start >= from && s.end <= to)
      .reduce((n, s) => n + minutes(s), 0);
    if (d > 600) out.push({ kind: 'DAILY_DRIVING', at: iso(to), value: d, limit: 600 });
    if (d > 540) {
      const w = weekStart(from);
      const n = (extensions.get(w) ?? 0) + 1;
      extensions.set(w, n);
      if (n === 3) out.push({ kind: 'DAILY_DRIVING_EXTENSIONS', at: iso(to), value: n, limit: 2 });
      else if (n > 3)
        out.find(
          (x) => x.kind === 'DAILY_DRIVING_EXTENSIONS' && weekStart(Date.parse(x.at)) === w,
        )!.value = n;
    }
  }

  // чл. 6(2)–(3): седмично и за две седмици.
  const weeks = new Map<number, number>();
  for (const s of segs)
    if (s.kind === 'DRIVING')
      weeks.set(weekStart(s.start), (weeks.get(weekStart(s.start)) ?? 0) + minutes(s));
  for (const [w, d] of [...weeks].sort((a, b) => a[0] - b[0])) {
    if (d > 3360) out.push({ kind: 'WEEKLY_DRIVING', at: iso(w), value: d, limit: 3360 });
    const prev = weeks.get(w - 7 * 86_400_000);
    if (prev !== undefined && prev + d > 5400) {
      out.push({ kind: 'FORTNIGHT_DRIVING', at: iso(w), value: prev + d, limit: 5400 });
    }
  }

  // чл. 8(2): в 24 ч след края на дневна почивка — нова почивка ≥ 9 ч в тези 24 ч.
  for (const r of dailyRests) {
    const from = r.end;
    const to = from + 1440 * MIN;
    if (to > last) break;
    const worked = segs.some((s) => !isRest(s.kind) && s.end > from && s.start < to);
    if (!worked) continue;
    const best = rests
      .filter((x) => x.end > from && x.start < to)
      .reduce((m, x) => Math.max(m, (Math.min(x.end, to) - Math.max(x.start, from)) / MIN), 0);
    if (best < DAILY_REST)
      out.push({ kind: 'DAILY_REST', at: iso(to), value: best, limit: DAILY_REST });
  }

  // чл. 8(6): седмичната почивка не по-късно от 6 × 24 ч след края на предишната.
  const weekly = rests.filter((r) => minutes(r) >= WEEKLY_REST);
  for (const [i, r] of weekly.entries()) {
    const nextStart = weekly[i + 1]?.start ?? null;
    const limit = r.end + 6 * 1440 * MIN;
    if (
      nextStart === null
        ? last > limit && segs.some((s) => !isRest(s.kind) && s.start >= limit)
        : nextStart > limit
    ) {
      out.push({
        kind: 'WEEKLY_REST',
        at: iso(limit),
        value: ((nextStart ?? last) - r.end) / MIN,
        limit: 6 * 1440,
      });
    }
  }

  out.sort((a, b) => a.at.localeCompare(b.at));
  return {
    days: [...totals.values()].sort((a, b) => a.date.localeCompare(b.date)),
    infringements: out,
  };
}
