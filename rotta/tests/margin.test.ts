import { test } from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, marginCsv, marginReport, type MarginTrip } from '../src/domain/margin.js';

/** Разходи и марж по курс (SPEC инв. 72): цели центове, без float. */

const trip = (over: Partial<MarginTrip>): MarginTrip => ({
  id: 't1',
  date: '2026-12-01',
  reference: 'BO-1',
  status: 'COMPLETED',
  customer: { id: 'c1', name: 'Ceramiche Sassuolo' },
  priceCents: 45_000,
  km: 120,
  costs: [
    { kind: 'FUEL', amountCents: 9_000 },
    { kind: 'TOLL', amountCents: 2_350 },
    { kind: 'FUEL', amountCents: 1_000 },
  ],
  vehicle: null,
  ...over,
});

test('72: маржът на курса — приход минус разходите по вид; процент в промили; на км', () => {
  const r = marginReport([trip({})]);
  const row = r.rows[0]!;
  assert.deepEqual(row.costsCents, {
    FUEL: 10_000,
    TOLL: 2_350,
    SUBCONTRACT: 0,
    DRIVER: 0,
    OTHER: 0,
  });
  assert.equal(row.totalCostCents, 12_350);
  assert.equal(row.marginCents, 32_650);
  assert.equal(row.marginPermille, 726, '32 650 / 45 000 = 72,6 %');
  assert.equal(row.revenuePerKmCents, 375);
  assert.equal(row.costPerKmCents, 103, '12 350 / 120 = 102,9 → 103');
});

test('72: без цена — маржът е неизвестен, разходите влизат в сбора; отменен без нищо се маха', () => {
  const r = marginReport([
    trip({}),
    trip({ id: 't2', priceCents: null, costs: [{ kind: 'SUBCONTRACT', amountCents: 30_000 }] }),
    trip({ id: 't3', status: 'CANCELLED', priceCents: null, costs: [] }),
    trip({
      id: 't4',
      customer: { id: 'c2', name: 'Altro' },
      priceCents: 10_000,
      costs: [{ kind: 'SUBCONTRACT', amountCents: 12_000 }],
      km: null,
    }),
  ]);
  assert.deepEqual(
    r.rows.map((x) => x.id),
    ['t1', 't2', 't4'],
  );
  assert.equal(r.rows[1]!.marginCents, null);
  assert.equal(r.rows[2]!.marginCents, -2_000, 'на загуба');
  assert.equal(r.rows[2]!.revenuePerKmCents, null);
  assert.deepEqual(r.totals, {
    trips: 3,
    unpriced: 1,
    revenueCents: 55_000,
    costCents: 54_350,
    marginCents: 650,
  });
  assert.deepEqual(
    r.byCustomer.map((c) => [c.name, c.trips, c.marginCents]),
    [
      ['Ceramiche Sassuolo', 2, 2_650],
      ['Altro', 1, -2_000],
    ],
  );
});

test('72: CSV за Excel — „;“, десетична запетая, без формули (CSV injection)', () => {
  assert.equal(csvCell('=SUM(A1)'), '"\'=SUM(A1)"');
  assert.equal(csvCell('Rossi; "Bianchi"'), '"Rossi; ""Bianchi"""');
  assert.equal(csvCell(-2000), '-20,00');
  const csv = marginCsv(marginReport([trip({})]));
  const [head, line] = csv.split('\r\n');
  assert.match(
    head!,
    /^Data;Riferimento;Cliente;Ricavo;Carburante;Pedaggi;Subvezione;Autista;Altro;Costi;Margine;Margine %;Km$/,
  );
  assert.equal(
    line,
    '2026-12-01;"BO-1";"Ceramiche Sassuolo";450,00;100,00;23,50;0,00;0,00;0,00;123,50;326,50;72,6;120',
  );
  assert.ok(!csv.startsWith(String.fromCharCode(0xfeff)), 'BOM-ът е в отговора, не тук');
  const loss = marginCsv(
    marginReport([trip({ priceCents: 1_000, costs: [{ kind: 'OTHER', amountCents: 1_005 }] })]),
  );
  assert.match(loss, /;-0,05;-0,5;120$/, 'знакът остава и под 1 %');
});
