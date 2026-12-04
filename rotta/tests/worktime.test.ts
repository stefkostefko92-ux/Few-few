import { test } from 'node:test';
import assert from 'node:assert/strict';
import { easterSunday, isHoliday } from '../src/domain/worktime/holidays.js';
import { splitByRomeDay, romeDayStart, worktimeRange } from '../src/domain/worktime/time.js';
import { punchIntervals, validSequence, nextAllowed } from '../src/domain/worktime/punches.js';
import { computeWorktime, type WorktimeInput } from '../src/domain/worktime/compute.js';
import { canonicalJson, sha256Hex } from '../src/domain/worktime/snapshot.js';
import { DEFAULT_WORKTIME } from '../src/domain/worktime/types.js';
import { addDays } from '../src/domain/deadlines.js';

/** Часовете за заплатите (SPEC инв. 91): чистата сметка по дни в Europe/Rome. */

/** Момент по римско време: „2026-11-10 06:00“ (CET +1 през зимата, CEST +2 през лятото). */
function rome(s: string): Date {
  const [d, t] = s.split(' ') as [string, string];
  const start = romeDayStart(d);
  const [h, m] = t.split(':').map(Number) as [number, number];
  return new Date(start.getTime() + (h * 60 + m) * 60_000);
}

const base = (over: Partial<WorktimeInput> = {}): WorktimeInput => ({
  month: '2026-11',
  config: { ...DEFAULT_WORKTIME },
  tacho: [],
  punches: [],
  adjustments: [],
  now: new Date('2027-01-15T12:00:00Z'),
  priorYearOvertimeMin: 0,
  ...over,
});
const day = (r: ReturnType<typeof computeWorktime>, date: string) => {
  const d = r.days.find((x) => x.date === date);
  assert.ok(d, `ден ${date}`);
  return d;
};
const shift = (date: string, from: string, to: string, breakAt?: [string, string]) => [
  { kind: 'START' as const, at: rome(`${date} ${from}`) },
  ...(breakAt
    ? [
        { kind: 'BREAK_START' as const, at: rome(`${date} ${breakAt[0]}`) },
        { kind: 'BREAK_END' as const, at: rome(`${date} ${breakAt[1]}`) },
      ]
    : []),
  { kind: 'END' as const, at: rome(`${date} ${to}`) },
];

test('91: празниците — Великденски понеделник, 4 октомври от 2026, патронният празник', () => {
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(isHoliday('2026-04-06', null), true);
  assert.equal(isHoliday('2027-03-29', null), true);
  assert.equal(isHoliday('2026-04-07', null), false);
  assert.equal(isHoliday('2026-10-04', null), true);
  assert.equal(isHoliday('2025-10-04', null), false);
  for (const d of [
    '01-01',
    '01-06',
    '04-25',
    '05-01',
    '06-02',
    '08-15',
    '11-01',
    '12-08',
    '12-25',
    '12-26',
  ]) {
    assert.equal(isHoliday(`2026-${d}`, null), true, d);
  }
  assert.equal(isHoliday('2026-06-24', '06-24'), true);
  assert.equal(isHoliday('2026-06-24', null), false);
});

test('91: интервалът се реже в полунощ по Рим, и в деня със смяната на часа', () => {
  const parts = splitByRomeDay({
    start: new Date('2026-11-10T22:30:00Z'),
    end: new Date('2026-11-11T01:00:00Z'),
  });
  assert.deepEqual(
    parts.map((p) => [p.date, (p.end.getTime() - p.start.getTime()) / 60_000]),
    [
      ['2026-11-10', 30],
      ['2026-11-11', 120],
    ],
  );
  // 29.03.2026 има 23 часа.
  const dst = splitByRomeDay({
    start: romeDayStart('2026-03-29'),
    end: romeDayStart('2026-03-30'),
  });
  assert.deepEqual(
    dst.map((p) => [p.date, (p.end.getTime() - p.start.getTime()) / 60_000]),
    [['2026-03-29', 1380]],
  );
});

test('91: обхватът за сметката започва в понеделника преди 1-во число три месеца назад', () => {
  const r = worktimeRange('2026-12');
  // 1.9.2026 е вторник → понеделник 31.8.
  assert.equal(r.from.getTime(), romeDayStart('2026-08-31').getTime());
  assert.equal(r.to.getTime(), romeDayStart('2027-01-01').getTime());
});

test('91: редът на отметките и интервалите на смяната', () => {
  assert.equal(validSequence(['START', 'BREAK_START', 'BREAK_END', 'END', 'START']), true);
  assert.equal(validSequence(['START', 'BREAK_START', 'END']), false);
  assert.equal(validSequence(['BREAK_END']), false);
  assert.equal(validSequence(['START', 'START']), false);
  assert.deepEqual(nextAllowed(null), ['START']);
  assert.deepEqual(nextAllowed('START'), ['BREAK_START', 'END']);
  assert.deepEqual(nextAllowed('BREAK_START'), ['BREAK_END']);
  const iv = punchIntervals(
    shift('2026-11-10', '06:00', '15:00', ['10:00', '10:30']),
    rome('2026-11-10 20:00'),
  );
  const min = (xs: { start: Date; end: Date }[]) =>
    xs.reduce((s, x) => s + (x.end.getTime() - x.start.getTime()) / 60_000, 0);
  assert.equal(min(iv.work), 510);
  assert.equal(min(iv.breaks), 30);
  assert.equal(iv.open, false);
});

test('91: денят с тахограф — шофиране и друга работа са работно време, разположението отделно', () => {
  const r = computeWorktime(
    base({
      tacho: [
        { start: rome('2026-11-10 06:00'), end: rome('2026-11-10 10:00'), kind: 'DRIVING' },
        { start: rome('2026-11-10 10:00'), end: rome('2026-11-10 11:00'), kind: 'WORK' },
        { start: rome('2026-11-10 11:00'), end: rome('2026-11-10 13:00'), kind: 'AVAILABLE' },
        { start: rome('2026-11-10 13:00'), end: rome('2026-11-10 14:00'), kind: 'REST' },
      ],
    }),
  );
  const d = day(r, '2026-11-10');
  assert.equal(d.source, 'TACHO');
  assert.equal(d.drivingMin, 240);
  assert.equal(d.otherWorkMin, 60);
  assert.equal(d.availableMin, 120);
  assert.equal(d.workMin, 300);
  assert.equal(r.days.length, 30);
});

test('91: тахограф и отметки — MIXED; разлика над 60 мин е сигнал; без useTacho важат отметките', () => {
  const tacho = [
    { start: rome('2026-11-10 06:00'), end: rome('2026-11-10 10:00'), kind: 'DRIVING' as const },
  ];
  const punches = shift('2026-11-10', '06:00', '14:00');
  const mixed = day(computeWorktime(base({ tacho, punches })), '2026-11-10');
  assert.equal(mixed.source, 'MIXED');
  assert.equal(mixed.workMin, 240);
  assert.ok(mixed.warnings.includes('PUNCH_TACHO_MISMATCH'));
  const app = day(
    computeWorktime(base({ tacho, punches, config: { ...DEFAULT_WORKTIME, useTacho: false } })),
    '2026-11-10',
  );
  assert.equal(app.source, 'APP');
  assert.equal(app.otherWorkMin, 480);
  assert.equal(app.drivingMin, 0);
});

test('91: 39 ч седмично — остатъкът е извънреден по реда на дните', () => {
  const punches = ['09', '10', '11', '12', '13'].flatMap((d) =>
    shift(`2026-11-${d}`, '06:00', '15:00'),
  );
  const r = computeWorktime(base({ punches }));
  assert.equal(day(r, '2026-11-12').ordinaryMin, 540);
  assert.equal(day(r, '2026-11-13').ordinaryMin, 180);
  assert.equal(day(r, '2026-11-13').overtimeMin, 360);
  assert.equal(r.totals.workMin, 2700);
  assert.equal(r.totals.overtimeMin, 360);
});

test('91: седмицата, започнала в предния месец, се брои цялата', () => {
  const punches = [
    ...shift('2026-11-30', '06:00', '16:00'),
    ...['01', '02', '03', '04'].flatMap((d) => shift(`2026-12-${d}`, '06:00', '15:00')),
  ];
  const r = computeWorktime(base({ month: '2026-12', punches }));
  assert.equal(r.days[0]?.date, '2026-12-01');
  const fri = day(r, '2026-12-04');
  assert.equal(fri.ordinaryMin, 120);
  assert.equal(fri.overtimeMin, 420);
});

test('91: празнични, неделни и нощни минути', () => {
  const punches = [
    ...shift('2026-12-08', '08:00', '12:00'),
    ...shift('2026-12-13', '08:00', '11:00'),
    ...shift('2026-12-15', '21:00', '23:30'),
  ];
  const r = computeWorktime(base({ month: '2026-12', punches }));
  assert.equal(day(r, '2026-12-08').holidayMin, 240);
  assert.equal(day(r, '2026-12-08').holiday, true);
  assert.equal(day(r, '2026-12-13').sundayMin, 180);
  assert.equal(day(r, '2026-12-15').nightMin, 90);
  assert.equal(day(r, '2026-12-15').holidayMin, 0);
});

test('91: сигналите по D.Lgs. 234/2007 — само indicativo', () => {
  const r = computeWorktime(
    base({
      punches: [
        // 6 ч 30 без прекъсване и само 15 мин пауза за 7 ч работа.
        ...shift('2026-11-02', '06:00', '13:45', ['12:30', '12:45']),
        // Работа от 04:00 до 15:00 с 30 мин пауза: 10 ч 30 в ден с нощен труд.
        ...shift('2026-11-03', '04:00', '15:00', ['09:00', '09:30']),
        // Почивка от 15 мин на всеки 6 ч: без NO_BREAK_6H.
        ...shift('2026-11-04', '06:00', '11:00'),
      ],
    }),
  );
  const mon = day(r, '2026-11-02');
  assert.ok(mon.warnings.includes('NO_BREAK_6H'));
  assert.ok(mon.warnings.includes('SHORT_BREAK'));
  assert.ok(day(r, '2026-11-03').warnings.includes('NIGHT_OVER_10H'));
  assert.deepEqual(day(r, '2026-11-04').warnings, []);
});

test('91: над 60 ч в седмицата, средно над 48 ч, над 165 ч извънреден за годината', () => {
  const week = ['16', '17', '18', '19', '20', '21'].flatMap((d) =>
    shift(`2026-11-${d}`, '05:00', '16:00'),
  );
  const r = computeWorktime(base({ punches: week, priorYearOvertimeMin: 165 * 60 - 10 }));
  const w = r.weeks.find((x) => x.monday === '2026-11-16');
  assert.ok(w?.warnings.includes('WEEK_OVER_60'));
  assert.ok(r.warnings.includes('OVERTIME_YEAR_165'));

  // 55 ч всяка седмица от 27.7 (понеделникът преди 1.8) до 30.11 → средно над 48.
  const many: { kind: 'START' | 'BREAK_START' | 'BREAK_END' | 'END'; at: Date }[] = [];
  for (let d = '2026-07-27'; d <= '2026-11-30'; d = addDays(d, 1)) {
    const wd = new Date(`${d}T12:00:00Z`).getUTCDay();
    if (wd >= 1 && wd <= 5) many.push(...shift(d, '06:00', '17:00'));
  }
  assert.ok(computeWorktime(base({ punches: many })).warnings.includes('AVG_OVER_48'));
  assert.ok(!computeWorktime(base({ punches: week })).warnings.includes('AVG_OVER_48'));
});

test('91: незатворена смяна се брои до сега и дава OPEN_SHIFT', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [{ kind: 'START', at: rome('2026-12-04 06:00') }],
      now: rome('2026-12-04 10:00'),
    }),
  );
  const d = day(r, '2026-12-04');
  assert.equal(d.workMin, 240);
  assert.ok(d.warnings.includes('OPEN_SHIFT'));
});

test('91: забравено „Fine turno“ — най-много 15 ч от началото, и през полунощ', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [{ kind: 'START', at: rome('2026-12-04 18:00') }],
      now: rome('2026-12-07 10:00'),
    }),
  );
  assert.equal(day(r, '2026-12-04').workMin, 360);
  assert.equal(day(r, '2026-12-05').workMin, 540);
  assert.equal(day(r, '2026-12-06').workMin, 0);
  assert.ok(day(r, '2026-12-04').warnings.includes('OPEN_SHIFT'));
});

test('91: поправките на офиса — ден само с поправка е OFFICE; под нула → 0 и сигнал', () => {
  const r = computeWorktime(
    base({
      punches: shift('2026-11-10', '06:00', '11:00'),
      adjustments: [
        { date: '2026-11-11', category: 'WORK', minutes: 60 },
        { date: '2026-11-11', category: 'AVAILABLE', minutes: 30 },
        { date: '2026-11-10', category: 'WORK', minutes: -600 },
      ],
    }),
  );
  const only = day(r, '2026-11-11');
  assert.equal(only.source, 'OFFICE');
  assert.equal(only.workMin, 60);
  assert.equal(only.availableMin, 30);
  const neg = day(r, '2026-11-10');
  assert.equal(neg.workMin, 0);
  assert.ok(neg.warnings.includes('NEGATIVE_ADJUSTED'));
});

test('91: снимката — детерминиран JSON и стабилен SHA-256', () => {
  assert.equal(canonicalJson({ b: 1, a: [{ d: 2, c: 1 }] }), '{"a":[{"c":1,"d":2}],"b":1}');
  const one = computeWorktime(base({ punches: shift('2026-11-10', '06:00', '15:00') }));
  const two = computeWorktime(base({ punches: shift('2026-11-10', '06:00', '15:00') }));
  assert.equal(sha256Hex(canonicalJson(one)), sha256Hex(canonicalJson(two)));
  assert.match(sha256Hex(canonicalJson(one)), /^[0-9a-f]{64}$/);
});
