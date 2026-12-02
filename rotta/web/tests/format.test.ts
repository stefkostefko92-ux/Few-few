import { expect, test } from 'vitest';
import {
  addDays,
  centsToInput,
  hhmmOf,
  localInstant,
  parseEuroToCents,
  weekStart,
} from '@/lib/format';

test('euro amounts become integer cents, whatever the separators', () => {
  expect(parseEuroToCents('1.250,00')).toBe(125000);
  expect(parseEuroToCents('1250,5')).toBe(125050);
  expect(parseEuroToCents('1 250.00 €')).toBe(125000);
  expect(parseEuroToCents('1,250.00')).toBe(125000);
  expect(parseEuroToCents('0,01')).toBe(1);
  expect(parseEuroToCents('80')).toBe(8000);
  expect(parseEuroToCents('')).toBeNull();
  expect(parseEuroToCents('abc')).toBeNull();
  expect(parseEuroToCents('-5')).toBeNull();
  expect(parseEuroToCents('50000,01'), 'над 50 000 € (SPEC инв. 25)').toBeNull();
  expect(parseEuroToCents('50.000,00')).toBe(5_000_000);
  expect(centsToInput(125050)).toBe('1250,50');
  expect(parseEuroToCents(centsToInput(7)!)).toBe(7);
});

test('dates step in calendar days and weeks start on Monday', () => {
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  expect(weekStart('2026-12-02')).toBe('2026-11-30');
  expect(weekStart('2026-12-06')).toBe('2026-11-30');
  expect(weekStart('2026-11-30')).toBe('2026-11-30');
});

test('a local time on a day round-trips through an instant', () => {
  const at = localInstant('2026-12-02', '08:30');
  expect(at).not.toBeNull();
  expect(hhmmOf(at)).toBe('08:30');
  expect(localInstant('2026-12-02', '8:30')).toBeNull();
});
