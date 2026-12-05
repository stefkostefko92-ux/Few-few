import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bandOf,
  computeTrasferte,
  outsideBase,
  regimeOf,
  type TrasfertaInput,
  type TrasfertaStop,
} from '../src/domain/worktime/trasferta.js';
import { rome } from './worktime-fixture.js';

/** Командировките (SPEC инв. 93): чистата сметка по ден в Рим, само от спирките и смяната. */

const BASE = { city: 'Milano', postalCode: '20100', country: 'IT' };

const stop = (
  at: string,
  city: string | null,
  country = 'IT',
  over: Partial<TrasfertaStop> = {},
): TrasfertaStop => ({
  tripId: 't1',
  at: rome(at),
  city,
  postalCode: null,
  country,
  kind: 'DELIVERY',
  ...over,
});

const work = (date: string, from: string, to: string) => ({
  start: rome(`${date} ${from}`),
  end: rome(`${date} ${to}`),
});

const input = (over: Partial<TrasfertaInput> = {}): TrasfertaInput => ({
  month: '2026-11',
  base: BASE,
  work: [],
  stops: [],
  corrections: [],
  ccnl: 'LOGISTICA_TRASPORTO_MERCI',
  companyRates: null,
  trasfertista: false,
  ...over,
});

const dayOf = (days: ReturnType<typeof computeTrasferte>, date: string) => {
  const d = days.find((x) => x.date === date);
  assert.ok(d, `ден ${date}`);
  return d;
};

test('93: лентите — до 6 ч включително няма, после 6–12, 12–18, 18–24 (чл. 62, ал. 3 и 8)', () => {
  assert.equal(bandOf(0), null);
  assert.equal(bandOf(360), null);
  assert.equal(bandOf(361), 'B6_12');
  assert.equal(bandOf(720), 'B6_12');
  assert.equal(bandOf(721), 'B12_18');
  assert.equal(bandOf(1080), 'B12_18');
  assert.equal(bandOf(1081), 'B18_24');
  assert.equal(bandOf(1500), 'B18_24');
});

test('93: извън седалището — градът без главни букви, ударения и апострофи; CAP без град; RETURN никога', () => {
  const base = { city: "Reggio nell'Emilia", postalCode: '42121', country: 'IT' };
  const s = (city: string | null, postalCode: string | null, country = 'IT') => ({
    city,
    postalCode,
    country,
  });
  assert.equal(outsideBase(s('REGGIO NELL’EMILIA', null), base), false);
  assert.equal(outsideBase(s('Reggio-nell Emilia', null), base), false);
  assert.equal(outsideBase(s('Parma', '42121'), base), true, 'градът е по-силен от CAP');
  assert.equal(outsideBase(s(null, '42121'), base), false);
  assert.equal(outsideBase(s(null, '43121'), base), true);
  assert.equal(outsideBase(s(null, null), base), null, 'без град и CAP — неизвестно');
  assert.equal(outsideBase(s("Reggio nell'Emilia", null, 'FR'), base), true, 'друга държава');
});

test('93: ден в друг град — от първия работен миг до последния, лента, сума на CCNL, етикет', () => {
  const days = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '12:00'), work('2026-11-10', '13:00', '18:00')],
      stops: [stop('2026-11-10 09:00', 'Bergamo'), stop('2026-11-10 15:00', 'Brescia')],
    }),
  );
  assert.equal(days.length, 1);
  const d = dayOf(days, '2026-11-10');
  assert.equal(d.awayMin, 720, 'почивката остава в командировката');
  assert.equal(d.band, 'B6_12');
  assert.equal(d.abroadMin, 0);
  assert.deepEqual(d.countries, ['IT']);
  assert.equal(d.amountCents, 2380);
  assert.equal(d.regime, 'art. 51 c. 5 TUIR');
  assert.equal(d.overnight, false);
  assert.equal(d.continues, false);
  assert.deepEqual(d.warnings, []);
});

test('93: спирки само в седалището (и RETURN) — няма командировка', () => {
  const days = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '18:00')],
      stops: [
        stop('2026-11-10 09:00', 'MILANO'),
        stop('2026-11-10 17:00', 'Sesto', 'IT', { kind: 'RETURN' }),
      ],
    }),
  );
  assert.deepEqual(days, []);
});

test('93: курс през нощта — нощувка, ден в чужбина, продължение, смесени дни без сума', () => {
  const days = computeTrasferte(
    input({
      work: [
        work('2026-11-10', '06:00', '21:00'),
        work('2026-11-11', '07:00', '16:00'),
        work('2026-11-12', '06:00', '18:30'),
      ],
      stops: [
        stop('2026-11-10 20:00', 'Lyon', 'FR'),
        stop('2026-11-11 15:00', 'Paris', 'FR'),
        stop('2026-11-12 18:00', 'Milano', 'IT', { kind: 'RETURN' }),
      ],
    }),
  );
  const d1 = dayOf(days, '2026-11-10');
  assert.equal(d1.overnight, true);
  assert.equal(d1.awayMin, 1080, '06:00–24:00');
  assert.equal(d1.band, 'B12_18');
  assert.deepEqual(d1.countries, ['FR', 'IT'], 'тръгва от базата в Италия');
  assert.equal(d1.abroadMin, null);
  assert.equal(d1.amountCents, null);
  assert.deepEqual(d1.warnings, ['MIXED_COUNTRIES']);

  const d2 = dayOf(days, '2026-11-11');
  assert.equal(d2.continues, true);
  assert.equal(d2.overnight, true);
  assert.equal(d2.awayMin, 1440);
  assert.equal(d2.band, 'B18_24');
  assert.deepEqual(d2.countries, ['FR']);
  assert.equal(d2.abroadMin, 1440);
  assert.equal(d2.amountCents, 6249);

  const d3 = dayOf(days, '2026-11-12');
  assert.equal(d3.continues, true);
  assert.equal(d3.overnight, false);
  assert.equal(d3.awayMin, 1110, '00:00–18:30: краят на работата след RETURN');
  assert.deepEqual(d3.countries, ['FR', 'IT']);
  assert.deepEqual(d3.warnings, ['MIXED_COUNTRIES']);
});

test('93: нощувка само в един курс — друг курс след полунощ не я прави', () => {
  const days = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '20:00'), work('2026-11-11', '06:00', '12:00')],
      stops: [
        stop('2026-11-10 15:00', 'Torino'),
        stop('2026-11-11 09:00', 'Genova', 'IT', { tripId: 't2' }),
      ],
    }),
  );
  assert.equal(dayOf(days, '2026-11-10').overnight, false);
  assert.equal(dayOf(days, '2026-11-11').continues, false);
});

test('93: нощта преди първия ден на месеца — от спирките на предишния месец', () => {
  const days = computeTrasferte(
    input({
      work: [work('2026-11-01', '05:00', '10:00')],
      stops: [
        stop('2026-10-31 22:00', 'Verona'),
        stop('2026-11-01 09:30', 'Milano', 'IT', { kind: 'RETURN' }),
      ],
    }),
  );
  assert.equal(days.length, 1, 'октомврийският ден не е в месеца');
  const d = dayOf(days, '2026-11-01');
  assert.equal(d.continues, true);
  assert.equal(d.awayMin, 600, '00:00–10:00');
});

test('93: без смяна — само между спирките и сигнал NO_SHIFT; без град и CAP — PLACE_UNKNOWN', () => {
  const a = computeTrasferte(
    input({ stops: [stop('2026-11-10 09:00', 'Bergamo'), stop('2026-11-10 15:00', 'Brescia')] }),
  );
  assert.equal(dayOf(a, '2026-11-10').awayMin, 360);
  assert.equal(dayOf(a, '2026-11-10').band, null);
  assert.deepEqual(dayOf(a, '2026-11-10').warnings, ['NO_SHIFT']);

  const b = computeTrasferte(
    input({
      work: [work('2026-11-10', '06:00', '18:00')],
      stops: [stop('2026-11-10 09:00', null)],
    }),
  );
  const d = dayOf(b, '2026-11-10');
  assert.equal(d.band, null, 'неизвестното не е командировка');
  assert.deepEqual(d.warnings, ['PLACE_UNKNOWN']);
});

test('93: поправката важи изцяло — часове, чужбина, нощувка, изключване, отметките', () => {
  const stops = [stop('2026-11-10 20:00', 'Lyon', 'FR'), stop('2026-11-11 15:00', 'Paris', 'FR')];
  const workDays = [work('2026-11-10', '06:00', '21:00'), work('2026-11-11', '07:00', '16:00')];
  const none = {
    awayMin: null,
    abroadMin: null,
    overnight: null,
    excluded: false,
    mealProvided: false,
    lodgingProvided: false,
    mealAtBase: false,
  };
  // Смесеният ден с минутите в чужбина от офиса: пак без сума, но с часовете.
  const mixed = computeTrasferte(
    input({
      work: workDays,
      stops,
      corrections: [{ ...none, date: '2026-11-10', abroadMin: 300, mealProvided: true }],
    }),
  );
  const m = dayOf(mixed, '2026-11-10');
  assert.equal(m.abroadMin, 300);
  assert.equal(m.amountCents, null);
  assert.equal(m.corrected, true);
  assert.equal(m.mealProvided, true);
  // Целият ден в чужбина по офиса → ставката за чужбина.
  const abroad = computeTrasferte(
    input({
      work: workDays,
      stops,
      corrections: [{ ...none, date: '2026-11-10', abroadMin: 1080 }],
    }),
  );
  assert.equal(dayOf(abroad, '2026-11-10').amountCents, 4505);
  // Без нощувка: денят свършва с работата, следващият не е продължение.
  const home = computeTrasferte(
    input({
      work: workDays,
      stops,
      corrections: [{ ...none, date: '2026-11-10', overnight: false }],
    }),
  );
  assert.equal(dayOf(home, '2026-11-10').awayMin, 900);
  assert.equal(dayOf(home, '2026-11-11').continues, false);
  assert.equal(dayOf(home, '2026-11-11').awayMin, 540, '07:00–16:00');
  // Изключен ден — няма го; ден без спирки с часове от офиса — има го.
  const edited = computeTrasferte(
    input({
      work: workDays,
      stops,
      corrections: [
        { ...none, date: '2026-11-11', excluded: true },
        { ...none, date: '2026-11-20', awayMin: 480, mealAtBase: true },
      ],
    }),
  );
  assert.equal(
    edited.find((d) => d.date === '2026-11-11'),
    undefined,
  );
  const added = dayOf(edited, '2026-11-20');
  assert.equal(added.band, 'B6_12');
  assert.equal(added.amountCents, 2380);
  assert.equal(added.mealAtBase, true);
});

test('93: ставките — CUSTOM без свои няма сума, Logistica взима по-голямата', () => {
  const one = {
    work: [work('2026-11-10', '06:00', '18:00')],
    stops: [stop('2026-11-10 09:00', 'Bergamo')],
  };
  const rates = { it: [2000, 3000, 4000] as const, abroad: [3000, 4000, 7000] as const };
  assert.equal(computeTrasferte(input({ ...one, ccnl: 'CUSTOM' }))[0]?.amountCents, null);
  assert.equal(
    computeTrasferte(input({ ...one, ccnl: 'CUSTOM', companyRates: rates }))[0]?.amountCents,
    2000,
  );
  assert.equal(computeTrasferte(input({ ...one, companyRates: rates }))[0]?.amountCents, 2380);
  const higher = { it: [2500, 3600, 4400] as const, abroad: [3200, 4600, 6300] as const };
  assert.equal(computeTrasferte(input({ ...one, companyRates: higher }))[0]?.amountCents, 2500);
});

test('93: етикетът на режима по датата и флага трасфертист (D.Lgs. 117/2026 от 1.1.2027)', () => {
  assert.equal(regimeOf('2026-12-31', false), 'art. 51 c. 5 TUIR');
  assert.equal(regimeOf('2026-12-31', true), 'art. 51 c. 6 TUIR');
  assert.equal(regimeOf('2027-01-01', false), 'art. 53 c. 7 TUIR (D.Lgs. 117/2026)');
  assert.equal(regimeOf('2027-01-01', true), 'art. 53 c. 8 TUIR (D.Lgs. 117/2026)');
});
