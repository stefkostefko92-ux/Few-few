import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConsignment,
  formatAddress,
  type CarrierData,
  type TripData,
  type StopData,
} from '../src/documents/consignment.js';

/** Товарителницата (SPEC инв. 70): CMR чл. 6 — какво се попълва от курса и какво остава за ръката. */

const carrier: CarrierData = {
  name: 'Trasporti Alfa',
  legalName: 'Trasporti Alfa S.r.l.',
  vatNumber: 'IT01234567890',
  taxCode: null,
  address: 'Via Emilia 10',
  postalCode: '40100',
  city: 'Bologna',
  province: 'BO',
  country: 'IT',
  alboNumber: 'BO/1234567/A',
};

const stop = (over: Partial<StopData>): StopData => ({
  id: '00000000-0000-4000-8000-000000000001',
  seq: 1,
  kind: 'DELIVERY',
  name: 'Magazzino Rossi',
  address: 'Via Roma 1',
  city: 'Modena',
  postalCode: '41121',
  province: 'MO',
  country: 'IT',
  consignorName: null,
  consignorAddress: null,
  consigneeName: null,
  goodsDescription: 'Piastrelle in ceramica',
  packaging: 'Pallet',
  marks: null,
  dangerousGoods: null,
  palletType: null,
  palletTypeName: null,
  palletCount: null,
  palletTerms: null,
  packageCount: 12,
  grossWeightGrams: 8_450_500,
  expectedCents: null,
  requiredAt: null,
  completedAt: null,
  parcels: [],
  ...over,
});

const trip = (stops: StopData[]): TripData => ({
  id: '00000000-0000-4000-8000-0000000000aa',
  reference: 'BO-77',
  date: new Date('2026-12-02T00:00:00Z'),
  vehicle: { plate: 'FX123AB' },
  trailer: null,
  stops,
});

const pickup = stop({
  id: '00000000-0000-4000-8000-000000000002',
  seq: 1,
  kind: 'PICKUP',
  name: 'Ceramiche Sassuolo',
  address: 'Via Radici 5',
  city: 'Sassuolo',
  postalCode: '41049',
  completedAt: new Date('2026-12-02T07:40:00Z'),
});

test('70: адресът — улица, пощенски код, град (провинция), държава', () => {
  assert.equal(formatAddress(pickup), 'Via Radici 5, 41049 Sassuolo (MO), IT');
  assert.equal(
    formatAddress({
      address: 'Rue X',
      postalCode: null,
      city: null,
      province: null,
      country: 'FR',
    }),
    'Rue X, FR',
  );
});

test('70: национален превоз → LV (чл. 1684 c.c.); изпращачът е предишното натоварване', () => {
  const d = stop({ seq: 2 });
  const c = buildConsignment(trip([pickup, d]), carrier, d.id);
  assert.ok(c);
  assert.equal(c.form, 'LV');
  assert.deepEqual(c.sender, {
    name: 'Ceramiche Sassuolo',
    address: 'Via Radici 5, 41049 Sassuolo (MO), IT',
  });
  assert.deepEqual(c.takingOver, {
    place: 'Via Radici 5, 41049 Sassuolo (MO), IT',
    country: 'IT',
    date: '2026-12-02',
  });
  assert.deepEqual(c.consignee, {
    name: 'Magazzino Rossi',
    address: 'Via Roma 1, 41121 Modena (MO), IT',
  });
  assert.equal(c.carrier.name, 'Trasporti Alfa S.r.l.', 'юридическото име, ако го има');
  assert.equal(c.carrier.address, 'Via Emilia 10, 40100 Bologna (BO), IT');
  assert.equal(c.goods.grossWeightKg, 8450.5, 'грамове → кг');
  assert.equal(c.goods.packages, 12);
  assert.equal(c.madeOut.date, '2026-12-02');
  assert.equal(c.madeOut.place, 'Sassuolo');
  assert.equal(c.reference, 'BO-77/2');
  assert.deepEqual(c.missing, []);
});

test('70: различни държави → CMR', () => {
  const d = stop({ seq: 2, country: 'FR', city: 'Lyon', province: null, postalCode: '69001' });
  assert.equal(buildConsignment(trip([pickup, d]), carrier, d.id)?.form, 'CMR');
});

test('70: изричните данни на спирката са с предимство; колите от сканирането са марките', () => {
  const d = stop({
    seq: 2,
    consignorName: 'Mittente S.p.A.',
    consignorAddress: 'Corso Italia 1, Milano',
    consigneeName: 'Destinatario S.r.l.',
    parcels: [{ barcode: 'A1' }, { barcode: 'A2' }],
    expectedCents: 12_000,
  });
  const c = buildConsignment(trip([pickup, d]), carrier, d.id);
  assert.deepEqual(c?.sender, { name: 'Mittente S.p.A.', address: 'Corso Italia 1, Milano' });
  assert.equal(c?.consignee.name, 'Destinatario S.r.l.');
  assert.equal(c?.goods.marks, 'A1, A2');
  assert.equal(c?.cashOnDelivery, 12_000);
});

test('70: без натоварване и без данни — празните полета се казват (попълват се на ръка)', () => {
  const d = stop({ seq: 1, goodsDescription: null, grossWeightGrams: null, packageCount: null });
  const bare: CarrierData = { ...carrier, legalName: null, address: null, city: null };
  const c = buildConsignment(trip([d]), bare, d.id);
  assert.equal(c?.form, 'LV', 'държавата на натоварване е неизвестна');
  assert.equal(c?.carrier.name, 'Trasporti Alfa');
  assert.deepEqual(c?.missing, [
    'sender.name',
    'sender.address',
    'carrier.address',
    'takingOver.place',
    'goods.description',
    'goods.packages',
    'goods.weight',
  ]);
  assert.equal(c?.takingOver.date, '2026-12-02', 'датата на курса');
  assert.equal(c?.madeOut.place, null);
});

test('70: само за доставка от същия курс', () => {
  const d = stop({ seq: 2 });
  assert.equal(buildConsignment(trip([pickup, d]), carrier, pickup.id), null);
  assert.equal(
    buildConsignment(trip([pickup, d]), carrier, '00000000-0000-4000-8000-0000000000ff'),
    null,
  );
});

test('100: the exchange pallets go on the note — from the delivery, otherwise from the loading', () => {
  const d = stop({ seq: 2, palletType: 'EPAL', palletCount: 12, palletTerms: 'EXCHANGE' });
  assert.equal(
    buildConsignment(trip([pickup, d]), carrier, d.id)?.goods.pallets,
    '12 EPAL (interscambio)',
  );
  const loaded = {
    ...pickup,
    palletType: 'EUR_UIC' as const,
    palletCount: 3,
    palletTerms: 'SOLD' as const,
  };
  const plain = stop({ seq: 2 });
  assert.equal(
    buildConsignment(trip([loaded, plain]), carrier, plain.id)?.goods.pallets,
    '3 EUR-UIC (venduti)',
  );
  assert.equal(buildConsignment(trip([pickup, plain]), carrier, plain.id)?.goods.pallets, null);
});
