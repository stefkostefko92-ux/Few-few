import { expect, test } from 'vitest';
import {
  addDays,
  centsToInput,
  hhmmOf,
  localInstant,
  parseEuroToCents,
  todayIso,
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
  expect(parseEuroToCents('75.000,00', 10_000_000), 'плановете — до 100 000 €').toBe(7_500_000);
  expect(parseEuroToCents('100000,01', 10_000_000)).toBeNull();
  expect(parseEuroToCents('1,2,3'), 'групите за хиляди са по 3 цифри').toBeNull();
  expect(parseEuroToCents('12.5')).toBe(1250);
  expect(parseEuroToCents('1.250'), '„1.250“ в Италия е хиляда двеста и петдесет').toBe(125000);
  expect(parseEuroToCents('1.2345')).toBeNull();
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

test('times are in the company zone (Rome), whatever the browser zone', () => {
  expect(localInstant('2026-12-02', '08:30')).toBe('2026-12-02T07:30:00.000Z');
  expect(localInstant('2026-07-01', '08:30')).toBe('2026-07-01T06:30:00.000Z');
  expect(hhmmOf('2026-12-02T07:30:00.000Z')).toBe('08:30');
  expect(hhmmOf('2026-07-01T06:30:00.000Z')).toBe('08:30');
  expect(todayIso(new Date('2026-12-02T23:30:00Z')), 'в Рим вече е 3 декември').toBe('2026-12-03');
});

test('a local time on a day round-trips through an instant', () => {
  const at = localInstant('2026-12-02', '08:30');
  expect(at).not.toBeNull();
  expect(hhmmOf(at)).toBe('08:30');
  expect(localInstant('2026-12-02', '8:30')).toBeNull();
});
