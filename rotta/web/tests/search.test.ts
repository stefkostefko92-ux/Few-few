import { expect, test } from 'vitest';
import { matches } from '@/lib/search';

test('every word of the query must appear somewhere in the fields, in any order', () => {
  expect(matches('rossi fx', 'Mario Rossi', 'FX123AB')).toBe(true);
  expect(matches('rossi gg', 'Mario Rossi', 'FX123AB')).toBe(false);
});

test('case and accents do not matter (città = CITTA), plates match without spaces', () => {
  expect(matches('citta', 'Città di Castello')).toBe(true);
  expect(matches('fx 123', 'FX123AB')).toBe(true);
  expect(matches('ПЕТРОВ', 'Иван Петров')).toBe(true);
});

test('an empty or blank query keeps every row; missing fields are skipped', () => {
  expect(matches('', 'x')).toBe(true);
  expect(matches('   ', null, undefined)).toBe(true);
  expect(matches('a', null, undefined)).toBe(false);
});
