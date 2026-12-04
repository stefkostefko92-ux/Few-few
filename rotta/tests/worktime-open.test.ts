import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWorktime } from '../src/domain/worktime/compute.js';
import { monthMondays } from '../src/domain/worktime/time.js';
import { base, day, rome } from './worktime-fixture.js';

/** Незатворената смяна (SPEC инв. 91): брои се до сега, но най-много 15 ч от START, и дава OPEN_SHIFT в деня на START. */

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
test('91: забравено „Fine turno“ след пауза — таванът е от START, не от края на паузата', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [
        { kind: 'START', at: rome('2026-12-04 06:00') },
        { kind: 'BREAK_START', at: rome('2026-12-04 12:00') },
        { kind: 'BREAK_END', at: rome('2026-12-04 12:30') },
      ],
      now: rome('2026-12-07 10:00'),
    }),
  );
  // 06:00–21:00 = 15 ч, без паузата от 30 мин.
  assert.equal(day(r, '2026-12-04').workMin, 870);
  assert.equal(day(r, '2026-12-05').workMin, 0);
  assert.ok(day(r, '2026-12-04').warnings.includes('OPEN_SHIFT'));
});

test('91: пауза след полунощ в забравена смяна — OPEN_SHIFT остава в деня на START', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [
        { kind: 'START', at: rome('2026-12-04 20:00') },
        { kind: 'BREAK_START', at: rome('2026-12-05 02:00') },
        { kind: 'BREAK_END', at: rome('2026-12-05 02:30') },
      ],
      now: rome('2026-12-07 10:00'),
    }),
  );
  assert.equal(day(r, '2026-12-04').workMin, 240);
  // 00:00–02:00 и 02:30–11:00 (таванът: 20:00 + 15 ч).
  assert.equal(day(r, '2026-12-05').workMin, 630);
  assert.ok(day(r, '2026-12-04').warnings.includes('OPEN_SHIFT'));
  assert.ok(!day(r, '2026-12-05').warnings.includes('OPEN_SHIFT'));
});

test('91: отметка след тавана не удължава незатворената смяна', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [
        { kind: 'START', at: rome('2026-12-04 06:00') },
        { kind: 'BREAK_START', at: rome('2026-12-04 23:00') },
        { kind: 'BREAK_END', at: rome('2026-12-04 23:30') },
      ],
      now: rome('2026-12-07 10:00'),
    }),
  );
  assert.equal(day(r, '2026-12-04').workMin, 900);
});

test('91: смяна през полунощ в края на месеца — END от следващия месец затваря смяната', () => {
  const r = computeWorktime(
    base({
      month: '2026-11',
      punches: [
        { kind: 'START', at: rome('2026-11-30 08:00') },
        { kind: 'END', at: rome('2026-12-01 00:30') },
      ],
    }),
  );
  assert.equal(day(r, '2026-11-30').workMin, 960);
  assert.ok(!day(r, '2026-11-30').warnings.includes('OPEN_SHIFT'));
  assert.equal(
    r.days.some((d) => d.date === '2026-12-01'),
    false,
  );
});

test('91: часовете при друг работодател влизат в лимитите на седмицата, не в заплатата (D.Lgs. 234/2007, чл. 4)', () => {
  const punches = ['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06'].flatMap(
    (d) => [
      { kind: 'START' as const, at: rome(`${d} 06:00`) },
      { kind: 'END' as const, at: rome(`${d} 16:00`) },
    ],
  );
  const alone = computeWorktime(base({ punches }));
  const week = (r: ReturnType<typeof computeWorktime>) =>
    r.weeks.find((w) => w.monday === '2026-11-02');
  assert.equal(week(alone)?.workMin, 3000);
  assert.equal(week(alone)?.otherMin, 0);
  assert.deepEqual(week(alone)?.warnings, []);

  const withOther = computeWorktime(base({ punches, otherWeeks: { '2026-11-02': 720 } }));
  assert.equal(week(withOther)?.workMin, 3000);
  assert.equal(week(withOther)?.otherMin, 720);
  assert.deepEqual(week(withOther)?.warnings, ['WEEK_OVER_60']);
  // Заплатата не се мени: обикновените и извънредните са само от Rotta.
  assert.deepEqual(withOther.totals, alone.totals);
});

/**
 * Седмицата при друг работодател принадлежи на месеца, в който завършва (неделята): всяка седмица се обявява от
 * един месец и е цяла, когато той се затвори; потвърждението на следващия месец не пипа предишния (SPEC инв. 91).
 */
test('91: седмиците на месеца — тези, които завършват в него; два съседни месеца не се застъпват', () => {
  assert.deepEqual(monthMondays('2026-11'), [
    '2026-10-26',
    '2026-11-02',
    '2026-11-09',
    '2026-11-16',
    '2026-11-23',
  ]);
  assert.deepEqual(monthMondays('2026-12'), [
    '2026-11-30',
    '2026-12-07',
    '2026-12-14',
    '2026-12-21',
  ]);
  // Месец, който завършва в неделя, взима и последната си седмица.
  assert.deepEqual(monthMondays('2027-02').at(-1), '2027-02-22');
});
