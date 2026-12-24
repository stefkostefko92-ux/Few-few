import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addDays, romeDate } from '../src/domain/deadlines.js';
import { monthRange } from '../src/domain/month.js';
import { addMonths, defaultDueDate } from '../src/domain/payments.js';
import { computeWorktime } from '../src/domain/worktime/compute.js';
import { lastDayOf, minutesOf, splitByRomeDay } from '../src/domain/worktime/time.js';
import { DEFAULT_WORKTIME } from '../src/domain/worktime/types.js';
import { pickEncoding } from '../src/http/precompressed.js';
import { lineTotal, summarize, vatOf, type InvoiceLineDoc } from '../src/invoicing/fatturapa.js';
import { quotaOf } from '../src/invoicing/fuel-quota.js';

/**
 * Свойства на чистата логика със случайни входове (SPEC инв. 71, 90, 91, 95): стотици случая вместо няколко
 * примера. Генераторът е сийднат (mulberry32), за да се повтаря провалът: семето е в съобщението, а
 * `PROPERTY_SEED=<число>` пуска същата поредица.
 */

const SEED = Number(process.env.PROPERTY_SEED ?? 20261205) >>> 0;

function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Gen {
  int: (min: number, max: number) => number;
  pick: <T>(xs: readonly T[]) => T;
  bool: () => boolean;
}

function forAll(name: string, runs: number, check: (g: Gen, i: number) => void): void {
  const rnd = mulberry32(SEED ^ hash(name));
  const int = (min: number, max: number): number => min + Math.floor(rnd() * (max - min + 1));
  const g: Gen = {
    int,
    pick: (xs) => {
      const x = xs[int(0, xs.length - 1)];
      if (x === undefined) throw new Error('празен списък');
      return x;
    },
    bool: () => rnd() < 0.5,
  };
  for (let i = 0; i < runs; i++) {
    try {
      check(g, i);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      throw new Error(`${name}: случай ${i}, PROPERTY_SEED=${SEED}\n${msg}`, { cause: e });
    }
  }
}

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const MIN = 60_000;
/** Момент на цяла минута между 2025 и 2029 (покрива няколко смени на часа и високосна година). */
const instant = (g: Gen): Date =>
  new Date(Date.UTC(2025, 0, 1) + g.int(0, 4 * 365 * 24 * 60) * MIN);
const dateOf = (g: Gen): string => romeDate(instant(g));

test('91: рязането по полунощ в Рим покрива интервала точно, на парчета по едно денонощие', () => {
  forAll('splitByRomeDay', 600, (g) => {
    const start = instant(g);
    const end = new Date(start.getTime() + g.int(1, 5 * 24 * 60) * MIN);
    const parts = splitByRomeDay({ start, end });
    assert.ok(parts.length >= 1);
    assert.equal(parts[0]?.start.getTime(), start.getTime());
    assert.equal(parts.at(-1)?.end.getTime(), end.getTime());
    let total = 0;
    parts.forEach((p, k) => {
      assert.ok(p.end > p.start, 'празно парче');
      assert.equal(romeDate(p.start), p.date);
      assert.equal(romeDate(new Date(p.end.getTime() - 1)), p.date, 'парчето прескача полунощ');
      if (k > 0) {
        assert.equal(p.start.getTime(), parts[k - 1]?.end.getTime(), 'дупка или застъпване');
        assert.equal(p.date, addDays(parts[k - 1]?.date ?? '', 1));
      }
      total += minutesOf(p);
    });
    assert.equal(total, (end.getTime() - start.getTime()) / MIN);
  });
});

test('95: DFFM е винаги последният ден на месец, не преди датата; без DFFM — датата + дните', () => {
  forAll('defaultDueDate', 800, (g) => {
    const issue = dateOf(g);
    const days = g.pick([0, 15, 30, 45, 60, 75, 90, 120, g.int(0, 180)]);
    const plain = defaultDueDate(issue, { paymentDays: days, paymentEndOfMonth: false });
    assert.equal(plain, addDays(issue, days));
    const eom = defaultDueDate(issue, { paymentDays: days, paymentEndOfMonth: true });
    assert.ok(eom !== null);
    assert.equal(eom, lastDayOf(eom.slice(0, 7)), `${issue} +${days} → ${eom}`);
    assert.ok(eom >= issue);
    if (days % 30 === 0) {
      assert.equal(eom.slice(0, 7), addMonths(`${issue.slice(0, 7)}-01`, days / 30).slice(0, 7));
    } else {
      assert.ok(eom >= addDays(issue, days));
      assert.equal(eom.slice(0, 7), addDays(issue, days).slice(0, 7));
    }
    assert.equal(defaultDueDate(issue, { paymentDays: null, paymentEndOfMonth: g.bool() }), null);
  });
});

test('95: addMonths не прескача месец и денят не расте', () => {
  forAll('addMonths', 600, (g) => {
    const date = dateOf(g);
    const n = g.int(0, 30);
    const out = addMonths(date, n);
    const [y, m] = date.split('-').map(Number) as [number, number];
    const total = y * 12 + (m - 1) + n;
    assert.equal(
      out.slice(0, 7),
      `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`,
    );
    assert.ok(Number(out.slice(8)) <= Number(date.slice(8)));
    assert.ok(out <= lastDayOf(out.slice(0, 7)));
  });
});

test('71/90: ДДС и делът на горивото — половината нагоре, симетрично по знака, растящи, не над основата', () => {
  forAll('vatOf/quotaOf', 1000, (g) => {
    const base = g.int(0, 5_000_000);
    const bp = g.int(0, 10_000);
    for (const f of [vatOf, quotaOf]) {
      const q = f(base, bp);
      assert.ok(Number.isInteger(q));
      assert.ok(Math.abs(q * 10_000 - base * bp) <= 5_000, `${base}×${bp} → ${q}`);
      assert.ok(q <= base);
      assert.equal(f(-base, bp), base === 0 ? 0 : -q);
      assert.ok(f(base + g.int(0, 10_000), bp) >= q, 'по-голяма основа — не по-малка сума');
    }
  });
});

const RATES = [
  { vatRate: 2200, natura: null, legalRef: null },
  { vatRate: 1000, natura: null, legalRef: null },
  { vatRate: 0, natura: 'N3.1', legalRef: 'Art. 8 c.1 lett. a DPR 633/72' },
  { vatRate: 0, natura: 'N2.2', legalRef: null },
] as const;

test('71: обобщението на фактурата — сборът на редовете, ДДС по групи, не зависи от реда', () => {
  forAll('summarize', 400, (g) => {
    const lines: InvoiceLineDoc[] = Array.from({ length: g.int(1, 12) }, (_, k) => ({
      description: `Trasporto ${k}`,
      quantity: g.int(1, 20),
      unitPriceCents: g.int(-50_000, 500_000),
      ...g.pick(RATES),
    }));
    const s = summarize(lines);
    assert.equal(
      s.taxableCents,
      lines.reduce((n, l) => n + lineTotal(l), 0),
    );
    assert.equal(s.totalCents, s.taxableCents + s.vatCents);
    assert.equal(
      s.vatCents,
      s.groups.reduce((n, x) => n + x.vatCents, 0),
    );
    for (const x of s.groups) assert.equal(x.vatCents, vatOf(x.taxableCents, x.vatRate));
    assert.equal(
      s.noVatCents,
      s.groups.filter((x) => x.vatRate === 0).reduce((n, x) => n + x.taxableCents, 0),
    );
    const shuffled = [...lines].sort(() => (g.bool() ? 1 : -1));
    const t = summarize(shuffled);
    assert.deepEqual(
      [t.taxableCents, t.vatCents, t.totalCents, t.noVatCents],
      [s.taxableCents, s.vatCents, s.totalCents, s.noVatCents],
    );
  });
});

/** Смени до 14 ч (под тавана от 15 ч), понякога с пауза, една след друга около месеца. */
function shiftsAround(g: Gen, month: string) {
  const { from, to } = monthRange(month);
  let t = from.getTime() - g.int(0, 3 * 24 * 60) * MIN;
  const punches: { kind: 'START' | 'BREAK_START' | 'BREAK_END' | 'END'; at: Date }[] = [];
  const work: { start: number; end: number }[] = [];
  while (t < to.getTime() + 2 * 24 * 60 * MIN) {
    t += g.int(8 * 60, 40 * 60) * MIN;
    const len = g.int(30, 14 * 60);
    const start = t;
    const end = t + len * MIN;
    punches.push({ kind: 'START', at: new Date(start) });
    if (len > 120 && g.bool()) {
      const bs = start + g.int(30, len - 60) * MIN;
      const be = Math.min(bs + g.int(15, 45) * MIN, end - MIN);
      punches.push({ kind: 'BREAK_START', at: new Date(bs) });
      punches.push({ kind: 'BREAK_END', at: new Date(be) });
      work.push({ start, end: bs }, { start: be, end });
    } else work.push({ start, end });
    punches.push({ kind: 'END', at: new Date(end) });
    t = end;
  }
  const inMonth = work.reduce((s, w) => {
    const a = Math.max(w.start, from.getTime());
    const b = Math.min(w.end, to.getTime());
    return s + (b > a ? (b - a) / MIN : 0);
  }, 0);
  return { punches, inMonth };
}

test('91: часовете от отметките — нищо не се губи, обикновени + извънредни = работа, седмицата до 39 ч', () => {
  forAll('computeWorktime', 120, (g) => {
    const month = `${g.int(2025, 2028)}-${String(g.int(1, 12)).padStart(2, '0')}`;
    const { punches, inMonth } = shiftsAround(g, month);
    const r = computeWorktime({
      month,
      config: { ...DEFAULT_WORKTIME },
      tacho: [],
      punches,
      adjustments: [],
      now: new Date(Date.UTC(2030, 0, 1)),
      priorYearOvertimeMin: 0,
    });
    assert.equal(r.days.length, Number(lastDayOf(month).slice(8)));
    assert.equal(r.totals.workMin, inMonth, `${month}: минутите на месеца`);
    const week = new Map<string, number>();
    for (const d of r.days) {
      assert.equal(d.ordinaryMin + d.overtimeMin, d.workMin, d.date);
      for (const k of ['workMin', 'ordinaryMin', 'overtimeMin', 'nightMin', 'breakMin'] as const)
        assert.ok(d[k] >= 0, `${d.date} ${k}`);
      assert.ok(d.nightMin <= d.workMin);
      assert.ok(d.sundayMin === 0 || d.sundayMin === d.workMin);
      assert.ok(!d.warnings.includes('LONG_SHIFT') && !d.warnings.includes('OPEN_SHIFT'));
      const monday = addDays(d.date, -((new Date(`${d.date}T12:00:00Z`).getUTCDay() + 6) % 7));
      week.set(monday, (week.get(monday) ?? 0) + d.ordinaryMin);
    }
    for (const [m, ord] of week)
      assert.ok(ord <= DEFAULT_WORKTIME.weeklyNormalMin, `седмица ${m}: ${ord}`);
    assert.equal(r.totals.ordinaryMin + r.totals.overtimeMin, r.totals.workMin);
  });
});

test('49: изборът на компресия — само кодиране с q > 0, никога грешка при случаен хедър', () => {
  const tokens = ['br', 'gzip', '*', 'deflate', 'zstd', 'identity', 'BR', ' gzip ', 'x;y', ''];
  const qs = ['', ';q=0', ';q=0.5', ';q=1', ';q=abc', ';q=0.001', ' ; q=0.9'];
  forAll('pickEncoding', 800, (g) => {
    const parts = Array.from({ length: g.int(0, 5) }, () => g.pick(tokens) + g.pick(qs));
    const header = parts.join(g.pick([',', ', ', ' ,']));
    const enc = pickEncoding(header);
    if (enc === null) return;
    const q = new Map<string, number>();
    for (const p of header.split(',')) {
      const [name = '', ...params] = p.trim().split(';');
      const v = params.map((x) => x.trim()).find((x) => x.startsWith('q='));
      const n = v ? Number(v.slice(2)) : 1;
      q.set(name.trim().toLowerCase(), Number.isFinite(n) ? n : 0);
    }
    const of = (e: string): number => q.get(e) ?? q.get('*') ?? 0;
    assert.ok(of(enc) > 0, `${JSON.stringify(header)} → ${enc}`);
    assert.ok(of(enc) >= of(enc === 'br' ? 'gzip' : 'br'));
  });
});
