import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeWorktime } from '../src/domain/worktime/compute.js';
import { punchIntervals } from '../src/domain/worktime/punches.js';
import { base, day, rome } from './worktime-fixture.js';

/**
 * Затворена смяна над 15 ч (SPEC инв. 91): минутите се броят както са отметнати — данните не се режат, — но в деня
 * на START излиза сигнал `LONG_SHIFT` („indicativo“): офисът проверява дали „Fine turno“ не е натиснат късно.
 */

const closed = (start: string, end: string) =>
  computeWorktime(
    base({
      month: '2026-12',
      punches: [
        { kind: 'START', at: rome(start) },
        { kind: 'END', at: rome(end) },
      ],
      now: rome('2026-12-20 12:00'),
    }),
  );

test('91: затворена смяна 05:00–21:30 (16 ч 30 мин) — броят се всички минути и излиза LONG_SHIFT', () => {
  const d = day(closed('2026-12-04 05:00', '2026-12-04 21:30'), '2026-12-04');
  assert.equal(d.workMin, 990);
  assert.ok(d.warnings.includes('LONG_SHIFT'));
  assert.ok(!d.warnings.includes('OPEN_SHIFT'));
});

test('91: точно 15 ч не е сигнал; 15 ч и 1 мин е', () => {
  assert.ok(
    !day(closed('2026-12-04 05:00', '2026-12-04 20:00'), '2026-12-04').warnings.includes(
      'LONG_SHIFT',
    ),
  );
  assert.ok(
    day(closed('2026-12-04 05:00', '2026-12-04 20:01'), '2026-12-04').warnings.includes(
      'LONG_SHIFT',
    ),
  );
});

test('91: смяна през полунощ над 15 ч — сигналът е само в деня на START', () => {
  const r = closed('2026-12-04 18:00', '2026-12-05 10:00');
  assert.equal(day(r, '2026-12-04').workMin, 360);
  assert.equal(day(r, '2026-12-05').workMin, 600);
  assert.ok(day(r, '2026-12-04').warnings.includes('LONG_SHIFT'));
  assert.ok(!day(r, '2026-12-05').warnings.includes('LONG_SHIFT'));
});

test('91: паузите не скъсяват смяната — мери се от START до END', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [
        { kind: 'START', at: rome('2026-12-04 05:00') },
        { kind: 'BREAK_START', at: rome('2026-12-04 12:00') },
        { kind: 'BREAK_END', at: rome('2026-12-04 14:00') },
        { kind: 'END', at: rome('2026-12-04 20:30') },
      ],
      now: rome('2026-12-20 12:00'),
    }),
  );
  const d = day(r, '2026-12-04');
  assert.equal(d.workMin, 810);
  assert.ok(d.warnings.includes('LONG_SHIFT'));
});

test('91: незатворена смяна е OPEN_SHIFT, не LONG_SHIFT (таванът я спира на 15 ч)', () => {
  const r = computeWorktime(
    base({
      month: '2026-12',
      punches: [{ kind: 'START', at: rome('2026-12-04 05:00') }],
      now: rome('2026-12-06 10:00'),
    }),
  );
  const d = day(r, '2026-12-04');
  assert.ok(d.warnings.includes('OPEN_SHIFT'));
  assert.ok(!d.warnings.includes('LONG_SHIFT'));
});

test('91: punchIntervals дава началата на затворените смени над тавана', () => {
  const at = (s: string) => rome(s);
  const iv = punchIntervals(
    [
      { kind: 'START', at: at('2026-12-04 05:00') },
      { kind: 'END', at: at('2026-12-04 21:00') },
      { kind: 'START', at: at('2026-12-05 06:00') },
      { kind: 'END', at: at('2026-12-05 14:00') },
    ],
    at('2026-12-20 12:00'),
  );
  assert.deepEqual(
    iv.longShiftStarts.map((d) => d.toISOString()),
    [at('2026-12-04 05:00').toISOString()],
  );
});
