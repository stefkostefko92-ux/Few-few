import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  EURO_CLASSES,
  claimDeadline,
  exciseEstimate,
  quarterRange,
  type ExciseInput,
  type ExciseTx,
  type ExciseVehicle,
} from '../src/domain/excise.js';

/** Ориентировъчната справка за възстановяването на акциза върху дизела (SPEC инв. 103). Не е данъчен съвет. */

const truck = (o: Partial<ExciseVehicle> = {}): ExciseVehicle => ({
  id: 'v1',
  plate: 'AB123CD',
  massKg: 18_000,
  euroClass: 'EURO6',
  ...o,
});
const diesel = (day: string, ml: number, o: Partial<ExciseTx> = {}): ExciseTx => ({
  vehicleId: 'v1',
  day,
  ml,
  product: 'DIESEL',
  country: 'IT',
  ...o,
});
// Два подпериода в тримесечието с различна сума на 1000 литра.
const rates = [
  { from: '2026-10-01', to: '2026-11-15', centsPer1000L: 21_418 },
  { from: '2026-11-16', to: '2026-12-31', centsPer1000L: 20_000 },
];
const base = (o: Partial<ExciseInput> = {}): ExciseInput => ({
  year: 2026,
  quarter: 4,
  vehicles: [truck()],
  tx: [diesel('2026-10-10', 1_000_000), diesel('2026-12-01', 500_000)],
  rates,
  readings: [
    { vehicleId: 'v1', date: '2026-09-30', km: 100_000 },
    { vehicleId: 'v1', date: '2026-12-20', km: 105_000 },
  ],
  ...o,
});

test('103: тримесечието и срокът — последният ден на месеца след него, в събота, неделя или празник — следващият работен', () => {
  assert.deepEqual(quarterRange(2026, 4), { from: '2026-10-01', to: '2026-12-31' });
  assert.deepEqual(quarterRange(2027, 1), { from: '2027-01-01', to: '2027-03-31' });
  assert.equal(claimDeadline(2026, 3), '2026-11-02', '31.10 събота, 1.11 неделя и празник');
  assert.equal(claimDeadline(2026, 4), '2027-02-01', '31.01.2027 неделя');
  assert.equal(claimDeadline(2027, 1), '2027-04-30', 'петък');
  assert.equal(claimDeadline(2027, 2), '2027-08-02', '31.07 събота');
  assert.equal(claimDeadline(2027, 3), '2027-11-02', '31.10 неделя, 1.11 празник');
});

test('103: литрите по подпериод × сумата на 1000 л, половината нагоре; км от таблото', () => {
  const r = exciseEstimate(base());
  assert.equal(r.deadline, '2027-02-01');
  const [row] = r.rows;
  assert.ok(row);
  assert.equal(row.dieselMl, 1_500_000);
  assert.equal(row.km, 5_000);
  assert.equal(row.cappedMl, 1_500_000, 'под тавана: 1500 л < 5000 км');
  assert.deepEqual(
    row.periods.map((p) => [p.from, p.centsPer1000L, p.ml]),
    [
      ['2026-10-01', 21_418, 1_000_000],
      ['2026-11-16', 20_000, 500_000],
    ],
  );
  // 1000 л × 214,18 €/1000 л + 500 л × 200,00 €/1000 л = 214,18 + 100,00 = 314,18 €.
  assert.equal(row.estimateCents, 31_418);
  assert.deepEqual(row.reasons, []);
  assert.equal(r.totals.estimateCents, 31_418);
});

test('103: таванът 1 л на km маха литрите пропорционално от всички подпериоди', () => {
  const r = exciseEstimate(
    base({
      readings: [
        { vehicleId: 'v1', date: '2026-10-02', km: 200_000 },
        { vehicleId: 'v1', date: '2026-12-30', km: 200_750 },
      ],
    }),
  );
  const row = r.rows[0]!;
  assert.equal(row.km, 750, 'без показание преди — първото в тримесечието');
  assert.equal(row.cappedMl, 750_000);
  // 314,18 € × 750/1500 = 157,09 €.
  assert.equal(row.estimateCents, 15_709);
});

test('103: под 2 показания → KM_UNKNOWN; сумата не се смята, литрите остават', () => {
  const r = exciseEstimate(base({ readings: [{ vehicleId: 'v1', date: '2026-11-01', km: 1 }] }));
  const row = r.rows[0]!;
  assert.equal(row.km, null);
  assert.equal(row.cappedMl, null);
  assert.equal(row.estimateCents, null);
  assert.deepEqual(row.reasons, ['KM_UNKNOWN']);
  assert.equal(row.dieselMl, 1_500_000);
  assert.equal(r.totals.estimateCents, 0);
});

test('103: масата и класът Евро — под 7,5 t, Евро 4 и по-ниски, неизвестни', () => {
  const reasons = (v: Partial<ExciseVehicle>) =>
    exciseEstimate(base({ vehicles: [truck(v)] })).rows[0]!.reasons;
  assert.deepEqual(reasons({ massKg: 7_499 }), ['MASS_UNDER_7500']);
  assert.deepEqual(reasons({ massKg: 7_500 }), [], 'от 7,5 t нагоре');
  assert.deepEqual(reasons({ massKg: null }), ['MASS_UNKNOWN']);
  assert.deepEqual(reasons({ euroClass: 'EURO4' }), ['EURO_EXCLUDED']);
  assert.deepEqual(reasons({ euroClass: 'EURO5' }), []);
  assert.deepEqual(reasons({ euroClass: null, massKg: null }), ['MASS_UNKNOWN', 'EURO_UNKNOWN']);
  assert.equal(
    exciseEstimate(base({ vehicles: [truck({ euroClass: 'EURO3' })] })).rows[0]!.estimateCents,
    null,
  );
});

test('103: ден без ставка → RATE_MISSING; HVO, чужбина и другите — отделно, без сума', () => {
  const r = exciseEstimate(
    base({
      rates: [rates[0]!],
      tx: [
        diesel('2026-10-10', 1_000_000),
        diesel('2026-12-01', 500_000),
        diesel('2026-10-11', 300_000, { product: 'HVO' }),
        diesel('2026-10-12', 200_000, { country: 'DE' }),
        diesel('2026-10-13', 50_000, { product: 'ADBLUE' }),
        diesel('2026-10-14', 70_000, { country: null }),
        diesel('2026-10-15', 40_000, { product: 'HVO', country: 'FR' }),
      ],
    }),
  );
  const row = r.rows[0]!;
  assert.deepEqual(row.reasons, ['RATE_MISSING']);
  assert.equal(row.estimateCents, null);
  assert.equal(row.dieselMl, 1_570_000, 'без държава — броят се като Италия, но се показват');
  assert.equal(row.unknownCountryMl, 70_000);
  assert.equal(row.hvoMl, 300_000, 'HVO в Италия (и без държава)');
  assert.equal(row.foreignMl, 240_000, 'дизелът и HVO в чужбина');
  assert.equal(row.otherMl, 50_000);
  assert.equal(row.periods.at(-1)!.centsPer1000L, null);
});

test('103: само транзакциите от тримесечието; редове само за камионите с гориво, по номер', () => {
  const r = exciseEstimate(
    base({
      vehicles: [truck(), truck({ id: 'v2', plate: 'AA000AA' }), truck({ id: 'v3', plate: 'ZZ' })],
      tx: [
        diesel('2026-09-30', 9_000_000),
        diesel('2026-10-10', 1_000_000),
        diesel('2026-10-10', 100_000, { vehicleId: 'v2' }),
        diesel('2027-01-01', 9_000_000),
      ],
    }),
  );
  assert.deepEqual(
    r.rows.map((x) => [x.plate, x.dieselMl]),
    [
      ['AA000AA', 100_000],
      ['AB123CD', 1_000_000],
    ],
  );
  assert.deepEqual(r.rows[0]!.reasons, ['KM_UNKNOWN'], 'v2 няма показания');
});

test('103: класовете Euro в уеба са същите като в сървъра', async () => {
  const { readFile } = await import('node:fs/promises');
  const web = await readFile(new URL('../web/src/api/schemas.ts', import.meta.url), 'utf8');
  const m = /EURO_CLASSES = \[([^\]]*)\]/.exec(web);
  assert.ok(m, 'EURO_CLASSES липсва в уеба');
  assert.deepEqual(
    [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1]),
    [...EURO_CLASSES],
  );
});

test('103: предупреждението на справката е същото в сървъра (CSV) и в уеба (it)', async () => {
  const { readFile } = await import('node:fs/promises');
  const { EXCISE_NOTICE } = await import('../src/http/routes/excise.js');
  const web = await readFile(new URL('../web/src/i18n/fueltoll.it.ts', import.meta.url), 'utf8');
  const m = /'ftx\.ex\.notice':\s*'([^']*)'/.exec(web);
  assert.equal(m?.[1], EXCISE_NOTICE);
});
