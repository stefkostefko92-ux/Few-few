import { test } from 'node:test';
import assert from 'node:assert/strict';
import { marginReport, type MarginTrip } from '../src/domain/margin.js';

/** Внесените карти за гориво и пътни такси в маржа по камион (SPEC инв. 103). */

const trip = (over: Partial<MarginTrip>): MarginTrip => ({
  id: 't1',
  date: '2026-12-01',
  reference: null,
  status: 'COMPLETED',
  customer: null,
  priceCents: 50_000,
  km: 400,
  costs: [],
  vehicle: { id: 'v1', plate: 'AB123CD' },
  ...over,
});

test('103: внесените влизат в маржа по камион; разходът на 100 km е от литрите дизел', () => {
  const r = marginReport(
    [trip({}), trip({ id: 't2', km: 600 })],
    [],
    [
      { vehicleId: 'v1', plate: 'AB123CD', kind: 'FUEL', netCents: 30_000, dieselMl: 280_000 },
      { vehicleId: 'v1', plate: 'AB123CD', kind: 'FUEL', netCents: 2_000, dieselMl: 0 },
      { vehicleId: 'v1', plate: 'AB123CD', kind: 'TOLL', netCents: 4_500, dieselMl: 0 },
      { vehicleId: 'v9', plate: 'ZZ999ZZ', kind: 'TOLL', netCents: 1_000, dieselMl: 0 },
    ],
  );
  const v1 = r.byVehicle.find((v) => v.vehicleId === 'v1')!;
  assert.equal(v1.fuelCardCents, 32_000);
  assert.equal(v1.tollCents, 4_500);
  assert.equal(v1.dieselMl, 280_000);
  assert.equal(v1.km, 1_000);
  assert.equal(v1.dieselMlPer100Km, 28_000, '28 л на 100 km');
  assert.equal(v1.marginCents, 100_000 - 32_000 - 4_500);
  assert.deepEqual(v1.overlap, []);
  const v9 = r.byVehicle.find((v) => v.vehicleId === 'v9')!;
  assert.equal(v9.trips, 0, 'камион само с внесени разходи също е ред');
  assert.equal(v9.marginCents, -1_000);
  assert.equal(v9.dieselMlPer100Km, null, 'без км');
  assert.equal(r.totals.marginCents, 100_000, 'маржът по курс и общият не се пипат');
});

test('103: ръчен разход по курс и внесен от същия вид → overlap, нищо не се трие', () => {
  const r = marginReport(
    [
      trip({
        costs: [
          { kind: 'FUEL', amountCents: 10_000 },
          { kind: 'OTHER', amountCents: 500 },
        ],
      }),
    ],
    [],
    [
      { vehicleId: 'v1', plate: 'AB123CD', kind: 'FUEL', netCents: 9_000, dieselMl: 60_000 },
      { vehicleId: 'v1', plate: 'AB123CD', kind: 'TOLL', netCents: 1_000, dieselMl: 0 },
    ],
  );
  const v1 = r.byVehicle[0]!;
  assert.deepEqual(v1.overlap, ['FUEL']);
  assert.equal(v1.tripCostCents, 10_500);
  assert.equal(v1.marginCents, 50_000 - 10_500 - 9_000 - 1_000);
});
