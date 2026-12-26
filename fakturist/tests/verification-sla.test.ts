import assert from 'node:assert/strict';
import { test } from 'node:test';
import { holidaysOf, isWorkingDay, orthodoxEaster } from '../src/verification/holidays.js';
import { dueDay, overdueSince } from '../src/verification/sla.js';

/**
 * „До 1 работен ден“ (Правният Разбирач, 16.12.2026): без официалните празници по чл. 154, ал. 1 КТ и
 * почивните дни по ал. 2 (празник в събота/неделя, без Великденските → следващият работен ден).
 */
test('православният Великден — известните дати', () => {
  assert.equal(orthodoxEaster(2024), '2024-05-05');
  assert.equal(orthodoxEaster(2025), '2025-04-20');
  assert.equal(orthodoxEaster(2026), '2026-04-12');
  assert.equal(orthodoxEaster(2027), '2027-05-02');
});

test('2026: празниците и почивните дни по ал. 2 (24.05 и 06.09 в неделя, 26.12 в събота)', () => {
  const days = holidaysOf(2026);
  for (const day of [
    '2026-01-01',
    '2026-01-02', // решение на МС — еврото
    '2026-03-03',
    '2026-04-10',
    '2026-04-11',
    '2026-04-12',
    '2026-04-13',
    '2026-05-01',
    '2026-05-06',
    '2026-05-25',
    '2026-09-07',
    '2026-09-22',
    '2026-12-24',
    '2026-12-25',
    '2026-12-28',
  ]) {
    assert.ok(days.has(day), day);
  }
  assert.equal(
    isWorkingDay('2026-11-02'),
    true,
    '1 ноември не е почивен (само учебните заведения)',
  );
  assert.equal(isWorkingDay('2026-12-29'), true);
});

test('два празника в събота и неделя → първите два работни дни след тях (2027: 25 и 26 декември)', () => {
  const days = holidaysOf(2027);
  assert.ok(days.has('2027-12-27') && days.has('2027-12-28'));
  assert.equal(isWorkingDay('2027-12-29'), true);
});

test('срокът прескача празниците: подадено на 23.12.2026 → до края на 29.12; петък → понеделник', () => {
  assert.equal(dueDay(new Date('2026-12-23T10:00:00+02:00')), '2026-12-29');
  assert.equal(dueDay(new Date('2026-12-18T15:00:00+02:00')), '2026-12-21');
  assert.equal(dueDay(new Date('2026-12-31T10:00:00+02:00')), '2027-01-04');
  assert.equal(
    overdueSince(new Date('2026-12-23T10:00:00+02:00'), new Date('2026-12-28T12:00:00+02:00')),
    false,
  );
  assert.equal(
    overdueSince(new Date('2026-12-23T10:00:00+02:00'), new Date('2026-12-30T09:00:00+02:00')),
    true,
  );
});
