import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isNearDay, pushPriority, urgentFor, type TripChange } from '../src/domain/push.js';

/** Кога сигналът е спешен (SPEC инв. 87): само когато телефонът ще покаже известие (android/SPEC инв. 34). */

const day = (iso: string): Date => new Date(`${iso}T00:00:00.000Z`);
// 4 декември 2026, 23:30 в Рим — още е 4-ти там, а в UTC е 22:30.
const lateEvening = new Date('2026-12-04T22:30:00.000Z');
// 5 декември, 00:30 в Рим — в UTC е още 4-ти.
const pastMidnight = new Date('2026-12-04T23:30:00.000Z');

test('днес и утре са по часа на Рим, не по UTC', () => {
  assert.equal(isNearDay(day('2026-12-04'), lateEvening), true);
  assert.equal(isNearDay(day('2026-12-05'), lateEvening), true);
  assert.equal(isNearDay(day('2026-12-06'), lateEvening), false);
  assert.equal(isNearDay(day('2026-12-03'), lateEvening), false);
  // След полунощ в Рим „днес“ е 5-ти, а 4-ти вече е минал.
  assert.equal(isNearDay(day('2026-12-04'), pastMidnight), false);
  assert.equal(isNearDay(day('2026-12-06'), pastMidnight), true);
});

test('утре прескача месеца и годината', () => {
  assert.equal(isNearDay(day('2027-01-01'), new Date('2026-12-31T10:00:00.000Z')), true);
  assert.equal(isNearDay(day('2026-03-01'), new Date('2026-02-28T10:00:00.000Z')), true);
});

const base: TripChange = {
  created: false,
  beforeDriverId: 'd1',
  afterDriverId: 'd1',
  date: day('2026-12-20'),
  status: 'PLANNED',
};
const now = new Date('2026-12-04T10:00:00.000Z');

test('нов курс е спешен за всяка дата — телефонът го известява винаги', () => {
  assert.equal(urgentFor('d1', { ...base, created: true, beforeDriverId: null }, now), true);
  // Преместен към друг шофьор: за новия е нов.
  assert.equal(urgentFor('d2', { ...base, afterDriverId: 'd2' }, now), true);
});

test('курсът, взет от шофьора, не е спешен за него', () => {
  assert.equal(urgentFor('d1', { ...base, afterDriverId: 'd2' }, now), false);
  assert.equal(
    urgentFor('d1', { ...base, afterDriverId: null, date: day('2026-12-04') }, now),
    false,
  );
});

test('нов, но вече приключен или отказан курс не е спешен', () => {
  assert.equal(
    urgentFor('d1', { ...base, created: true, beforeDriverId: null, status: 'COMPLETED' }, now),
    false,
  );
  assert.equal(
    urgentFor('d1', { ...base, created: true, beforeDriverId: null, status: 'CANCELLED' }, now),
    false,
  );
});

test('промяна е спешна само за днес и утре и не за приключен курс', () => {
  assert.equal(urgentFor('d1', base, now), false, 'след утре');
  assert.equal(urgentFor('d1', { ...base, date: day('2026-12-04') }, now), true, 'днес');
  assert.equal(urgentFor('d1', { ...base, date: day('2026-12-05') }, now), true, 'утре');
  assert.equal(
    urgentFor('d1', { ...base, date: day('2026-12-04'), status: 'COMPLETED' }, now),
    false,
  );
  // Отказан курс за днес — телефонът казва „курсът е променен“.
  assert.equal(
    urgentFor('d1', { ...base, date: day('2026-12-04'), status: 'CANCELLED' }, now),
    true,
  );
});

test('отворено приложение получава NORMAL дори за спешен сигнал', () => {
  assert.equal(pushPriority(true, false), 'HIGH');
  assert.equal(pushPriority(true, true), 'NORMAL');
  assert.equal(pushPriority(false, false), 'NORMAL');
  assert.equal(pushPriority(false, true), 'NORMAL');
});
