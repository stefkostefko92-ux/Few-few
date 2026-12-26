import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeTrasferte } from '../src/domain/worktime/trasferta.js';
import { dayLengthMin } from '../src/domain/worktime/time.js';
import { dayOf, input, NO_FIX, stop, work } from './trasferta-fixture.js';

/** Командировките (SPEC инв. 93) — регресиите от прегледа на Кодаджията (05.12.2026). */

test('93: ден навън без нито една известна държава — без сума и със сигнал PLACE_UNKNOWN, не „чужбина“', () => {
  // Многодневен курс без приложението: офисът отбелязва само нощувките.
  const days = computeTrasferte(
    input({
      corrections: [
        { ...NO_FIX, date: '2026-11-09', overnight: true },
        { ...NO_FIX, date: '2026-11-10', overnight: true },
      ],
    }),
  );
  const d = dayOf(days, '2026-11-10');
  assert.deepEqual(d.countries, []);
  assert.equal(d.band, 'B18_24');
  assert.equal(d.abroadMin, null, 'не се знае къде е бил');
  assert.equal(d.amountCents, null);
  assert.ok(d.warnings.includes('PLACE_UNKNOWN'), JSON.stringify(d.warnings));
  // Офисът казва, че денят е в Италия → ставката за Италия.
  const fixed = computeTrasferte(
    input({
      corrections: [
        { ...NO_FIX, date: '2026-11-09', overnight: true },
        { ...NO_FIX, date: '2026-11-10', overnight: true, abroadMin: 0 },
      ],
    }),
  );
  assert.equal(dayOf(fixed, '2026-11-10').amountCents, 4316);
});

test('93: часовете в чужбина от поправката не минават часовете извън седалището', () => {
  const days = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '21:00')],
      stops: [stop('2026-11-10 09:00', 'Lyon', 'FR')],
      corrections: [{ ...NO_FIX, date: '2026-11-10', abroadMin: 1300 }],
    }),
  );
  const d = dayOf(days, '2026-11-10');
  assert.equal(d.awayMin, 900);
  assert.equal(d.abroadMin, 900);
  assert.equal(d.amountCents, 4505, 'целият ден в чужбина, лента 12–18');
});

test('93: дължината на деня в Рим — 1440, 1380 при лятното часово време, 1500 при зимното', () => {
  assert.equal(dayLengthMin('2026-11-12'), 1440);
  assert.equal(dayLengthMin('2026-03-29'), 1380);
  assert.equal(dayLengthMin('2026-10-25'), 1500);
});

test('93: само от деня на включването — по-ранните дни ги въвежда офисът с поправка', () => {
  const days = computeTrasferte(
    input({
      since: '2026-11-11',
      work: [work('2026-11-10', '06:00', '18:00'), work('2026-11-11', '06:00', '18:00')],
      stops: [
        stop('2026-11-10 09:00', 'Bergamo'),
        stop('2026-11-10 23:00', 'Verona', 'IT', { tripId: 't2' }),
        stop('2026-11-11 09:00', 'Brescia', 'IT', { tripId: 't2' }),
      ],
      corrections: [{ ...NO_FIX, date: '2026-11-05', awayMin: 600 }],
    }),
  );
  assert.equal(
    days.find((d) => d.date === '2026-11-10'),
    undefined,
    'преди включването',
  );
  const first = dayOf(days, '2026-11-11');
  assert.equal(first.continues, false, 'спирките преди включването не правят нощувка');
  assert.equal(first.awayMin, 720);
  assert.equal(dayOf(days, '2026-11-05').band, 'B6_12', 'въведеното от офиса остава');
});

test('93: дни преди потвърждението на информацията — сигнал INFO_NOT_ACKED', () => {
  const one = {
    work: [work('2026-11-10', '06:00', '18:00'), work('2026-11-12', '06:00', '18:00')],
    stops: [stop('2026-11-10 09:00', 'Bergamo'), stop('2026-11-12 09:00', 'Lodi')],
  };
  const days = computeTrasferte(input({ ...one, ackedFrom: '2026-11-12' }));
  assert.deepEqual(dayOf(days, '2026-11-10').warnings, ['INFO_NOT_ACKED']);
  assert.deepEqual(dayOf(days, '2026-11-12').warnings, []);
  const never = computeTrasferte(input({ ...one, ackedFrom: null }));
  assert.ok(never.every((d) => d.warnings.includes('INFO_NOT_ACKED')));
});

test('93: денят свършва с връщането в базата; връщане посред деня — сигнал RETURN_MIDDAY', () => {
  const back = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '19:00')],
      stops: [
        stop('2026-11-10 09:00', 'Bergamo'),
        stop('2026-11-10 16:00', 'Milano', 'IT', { kind: 'RETURN' }),
      ],
    }),
  );
  assert.equal(
    dayOf(back, '2026-11-10').awayMin,
    600,
    '06:00–16:00, работата в базата не е командировка',
  );
  const twice = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '19:00')],
      stops: [
        stop('2026-11-10 08:00', 'Monza'),
        stop('2026-11-10 10:00', 'Milano', 'IT', { kind: 'RETURN' }),
        stop('2026-11-10 15:00', 'Lodi', 'IT', { tripId: 't2' }),
      ],
    }),
  );
  const d = dayOf(twice, '2026-11-10');
  assert.ok(d.warnings.includes('RETURN_MIDDAY'), JSON.stringify(d.warnings));
  assert.equal(d.verify, true, 'ал. 9 — сумата на излизанията решава консултантът');
  assert.equal(d.amountCents, null);
});

test('93: спирка в базата след връщането (товарене за утре) не удължава деня', () => {
  const days = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '20:00')],
      stops: [
        stop('2026-11-10 10:00', 'Torino'),
        stop('2026-11-10 13:00', 'Milano', 'IT', { kind: 'RETURN' }),
        stop('2026-11-10 19:00', 'Milano', 'IT', { tripId: 't2', kind: 'PICKUP' }),
      ],
    }),
  );
  const d = dayOf(days, '2026-11-10');
  assert.equal(d.awayMin, 420, '06:00–13:00');
  assert.equal(d.band, 'B6_12');
  assert.equal(d.verify, false);
  assert.deepEqual(d.warnings, []);
});

test('93: час за хранене в базата, G1 и смесен ден — без сума, за проверка от консултанта', () => {
  const one = {
    work: [work('2026-11-10', '06:00', '18:00')],
    stops: [stop('2026-11-10 09:00', 'Bergamo')],
  };
  const meal = dayOf(
    computeTrasferte(
      input({ ...one, corrections: [{ ...NO_FIX, date: '2026-11-10', mealAtBase: true }] }),
    ),
    '2026-11-10',
  );
  assert.equal(meal.amountCents, null);
  assert.equal(meal.verify, true);
  assert.ok(meal.warnings.includes('MEAL_AT_BASE'));
  const g1 = dayOf(computeTrasferte(input({ ...one, g1: true })), '2026-11-10');
  assert.equal(g1.amountCents, null);
  assert.equal(g1.verify, true);
  assert.ok(g1.warnings.includes('G1_AGREEMENT'));
  const clean = dayOf(computeTrasferte(input(one)), '2026-11-10');
  assert.equal(clean.verify, false);
  assert.equal(clean.amountSource, 'CCNL');
});

test('93: източникът на сумата — CCNL или ставката на фирмата', () => {
  const one = {
    work: [work('2026-11-10', '06:00', '18:00')],
    stops: [stop('2026-11-10 09:00', 'Bergamo')],
  };
  const higher = { it: [2500, 3600, 4400] as const, abroad: [3200, 4600, 6300] as const };
  const own = dayOf(computeTrasferte(input({ ...one, companyRates: higher })), '2026-11-10');
  assert.equal(own.amountCents, 2500);
  assert.equal(own.amountSource, 'COMPANY');
  const custom = dayOf(computeTrasferte(input({ ...one, ccnl: 'CUSTOM' })), '2026-11-10');
  assert.equal(custom.amountSource, null);
  assert.equal(custom.verify, false, 'при CUSTOM перото е по лентата, сумата е на консултанта');
});
