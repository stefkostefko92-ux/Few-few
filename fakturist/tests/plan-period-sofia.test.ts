import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addPeriod } from '../src/billing/plan-invoice.js';
import { sofiaMonthStart, sofiaToday } from '../src/time.js';

/** Одит 2, №12: месецът и денят на платения период са по софийска дата; 31-во число не се губи. */
const next = (iso: string, anchorDay?: number) =>
  sofiaToday(addPeriod(new Date(iso), 'MONTH', anchorDay));

test('плащане след полунощ в София е в новия месец: 01.03 00:30 → 01.04, 01.04 00:30 → 01.05 → 01.06', () => {
  assert.equal(next('2027-02-28T22:30:00Z'), '2027-04-01');
  const may = addPeriod(new Date('2027-03-31T21:30:00Z'), 'MONTH');
  assert.equal(sofiaToday(may), '2027-05-01');
  assert.equal(sofiaToday(addPeriod(may, 'MONTH')), '2027-06-01');
});

test('лятното часово време не мести деня: 23:30 на 28.02 остава 28-мо', () => {
  assert.equal(next('2027-02-28T21:30:00Z'), '2027-03-28');
  assert.equal(
    addPeriod(new Date('2027-03-10T12:00:00Z'), 'MONTH').toISOString(),
    '2027-04-10T11:00:00.000Z',
    'същият местен час (14:00)',
  );
  // 28.03.2027 03:30 не съществува в София (часовникът скача) — денят пак е 28-ми.
  assert.equal(next('2027-02-28T01:30:00Z'), '2027-03-28');
});

test('котвата: удължен от 28.02 при започнат на 31-во → 31.03, после 30.04', () => {
  assert.equal(next('2027-02-28T10:00:00Z', 31), '2027-03-31');
  assert.equal(next('2027-03-31T09:00:00Z', 31), '2027-04-30');
  assert.equal(
    sofiaToday(addPeriod(new Date('2031-02-28T10:00:00Z'), 'YEAR', 29)),
    '2032-02-29',
    'годишен, започнат на 29.02',
  );
});

test('„този месец“ започва в 00:00 в София — и през зимата, и през лятото', () => {
  const start = (iso: string) => sofiaMonthStart(new Date(iso)).toISOString();
  assert.equal(start('2026-12-23T10:00:00Z'), '2026-11-30T22:00:00.000Z');
  assert.equal(start('2026-07-15T10:00:00Z'), '2026-06-30T21:00:00.000Z');
  assert.equal(start('2026-12-31T22:30:00Z'), '2026-12-31T22:00:00.000Z', '00:30 на 1 януари');
  assert.equal(start('2027-03-31T20:59:00Z'), '2027-02-28T22:00:00.000Z', '23:59 на 31 март');
});
