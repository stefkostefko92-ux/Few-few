import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEADLINE_KINDS } from '../src/domain/deadlines.js';
import {
  KM_SOON,
  MAINTENANCE_KINDS,
  MAX_PHOTOS,
  needsKmReminder,
  nextDueKm,
} from '../src/domain/maintenance.js';
import { marginReport, type MarginTrip } from '../src/domain/margin.js';

/** Сервизът (SPEC инв. 94): видовете, напомнянето по километри и маржът по камион. */

test('94: видовете на записа и TAGLIANDO в сроковете на камиона и ремаркето, не на шофьора', () => {
  assert.deepEqual(
    [...MAINTENANCE_KINDS],
    ['TAGLIANDO', 'GOMME', 'FRENI', 'REVISIONE', 'TACHIGRAFO', 'RIPARAZIONE', 'SINISTRO', 'ALTRO'],
  );
  assert.equal(MAX_PHOTOS, 5);
  assert.ok((DEADLINE_KINDS.VEHICLE as readonly string[]).includes('TAGLIANDO'));
  assert.ok((DEADLINE_KINDS.TRAILER as readonly string[]).includes('TAGLIANDO'));
  assert.ok(!(DEADLINE_KINDS.DRIVER as readonly string[]).includes('TAGLIANDO'));
});

test('94: напомнянето по километри — при 1000 км преди и при достигането, всеки праг веднъж', () => {
  assert.equal(KM_SOON, 1000);
  assert.equal(needsKmReminder(1500, null), null);
  assert.equal(needsKmReminder(1000, null), 1000);
  assert.equal(needsKmReminder(400, 1000), null, '1000 вече е пратен');
  assert.equal(needsKmReminder(0, 1000), 0);
  assert.equal(needsKmReminder(-300, null), 0, 'вече минат — веднага последният праг');
  assert.equal(needsKmReminder(-300, 0), null, 'минатият — веднъж');
});

test('94: „Fatto“ по километри — последното показание + repeatKm; без показание или без повторение → null', () => {
  assert.equal(nextDueKm(182_400, 30_000), 212_400);
  assert.equal(nextDueKm(null, 30_000), null);
  assert.equal(nextDueKm(182_400, null), null);
});

const trip = (over: Partial<MarginTrip>): MarginTrip => ({
  id: 't1',
  date: '2026-12-01',
  reference: null,
  status: 'COMPLETED',
  customer: null,
  priceCents: 50_000,
  km: 100,
  costs: [{ kind: 'FUEL', amountCents: 10_000 }],
  vehicle: { id: 'v1', plate: 'AB123CD' },
  ...over,
});

test('94: маржът по камион — курсовете, разходите им и сервизът в периода; без курсове — само сервизът', () => {
  const r = marginReport(
    [
      trip({}),
      trip({ id: 't2', priceCents: null, costs: [{ kind: 'TOLL', amountCents: 2_000 }] }),
      trip({ id: 't3', vehicle: null, priceCents: 7_000, costs: [] }),
    ],
    [
      { subject: 'VEHICLE', id: 'v1', plate: 'AB123CD', costCents: 15_000 },
      { subject: 'VEHICLE', id: 'v1', plate: 'AB123CD', costCents: 1_000 },
      { subject: 'VEHICLE', id: 'v2', plate: 'EF456GH', costCents: 4_000 },
      { subject: 'TRAILER', id: 'r1', plate: 'XA111BB', costCents: 2_500 },
    ],
  );
  assert.deepEqual(
    r.byVehicle.map((v) => [
      v.plate,
      v.trips,
      v.revenueCents,
      v.tripCostCents,
      v.maintenanceCents,
      v.marginCents,
    ]),
    [
      ['AB123CD', 2, 50_000, 12_000, 16_000, 22_000],
      ['—', 1, 7_000, 0, 0, 7_000],
      ['EF456GH', 0, 0, 0, 4_000, -4_000],
    ],
    'подредени по марж, най-големият първи',
  );
  assert.equal(r.byVehicle[1]!.vehicleId, null, 'курсовете без камион — отделен ред');
  assert.deepEqual(r.trailers, [{ trailerId: 'r1', plate: 'XA111BB', maintenanceCents: 2_500 }]);
  assert.equal(r.totals.marginCents, 45_000, 'маржът по курс и общият не се пипат');
  assert.equal(r.byCustomer.length, 1);
});

test('94: без сервиз маржът по камион е маржът на курсовете му', () => {
  const r = marginReport([trip({})]);
  assert.deepEqual(r.byVehicle, [
    {
      vehicleId: 'v1',
      plate: 'AB123CD',
      trips: 1,
      revenueCents: 50_000,
      tripCostCents: 10_000,
      maintenanceCents: 0,
      fuelCardCents: 0,
      tollCents: 0,
      dieselMl: 0,
      km: 100,
      dieselMlPer100Km: null,
      overlap: [],
      marginCents: 40_000,
    },
  ]);
  assert.deepEqual(r.trailers, []);
});
