import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftFromModel, matchCustomer, type CustomerCandidate } from '../src/domain/ai-order.js';
import type { ModelOrder, ModelStop } from '../src/domain/ai-order-schema.js';
import { CommessaBody } from '../src/http/routes/commessa-body.js';

/** Черновата на commessa от изхода на модела (SPEC инв. 108): нищо не се записва, всичко се проверява. */

const stop = (over: Partial<ModelStop> = {}): ModelStop => ({
  kind: 'DELIVERY',
  name: 'Magazzino Verdi',
  address: 'Via Roma 1',
  city: 'Milano',
  postalCode: '20100',
  province: 'MI',
  country: 'IT',
  date: null,
  timeFrom: null,
  timeTo: null,
  goods: null,
  packages: null,
  weightKg: null,
  palletType: null,
  palletTypeName: null,
  pallets: null,
  dangerousGoods: null,
  notes: null,
  ...over,
});

const order = (over: Partial<ModelOrder> = {}): ModelOrder => ({
  customerName: 'Rossi Trasporti S.r.l.',
  customerVat: 'IT 01234567890',
  reference: 'ORD-77',
  loadDate: '2026-12-10',
  deliveryDate: '2026-12-11',
  price: '1250.50',
  notes: null,
  stops: [stop({ kind: 'PICKUP', name: 'Rossi', address: 'Via Po 5' }), stop()],
  remarks: [],
  ...over,
});

const ROSSI: CustomerCandidate = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Rossi Trasporti S.r.l.',
  vatNumber: '01234567890',
  taxCode: null,
};
const BIANCHI: CustomerCandidate = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Bianchi SpA',
  vatNumber: null,
  taxCode: '09876543210',
};
const codes = (w: { code: string }[]) => w.map((x) => x.code);

test('пълна чернова: клиент по ДДС, дати, часове по Рим, цена в центове, тегло в грамове', () => {
  const { draft, warnings } = draftFromModel(
    order({
      stops: [
        stop({
          kind: 'PICKUP',
          timeFrom: '08:00',
          timeTo: '12:30',
          pallets: 33,
          palletType: 'EPAL',
        }),
        stop({
          date: '2026-07-01',
          timeFrom: '8.15',
          weightKg: 1500.5,
          packages: 12,
          country: 'de',
        }),
      ],
    }),
    [BIANCHI, ROSSI],
  );
  assert.deepEqual(warnings, []);
  assert.equal(draft.customerId, ROSSI.id);
  assert.equal(draft.priceCents, 125050);
  assert.equal(draft.loadDate, '2026-12-10');
  assert.equal(draft.deliveryDate, '2026-12-11');
  const [p, d] = draft.stops;
  assert.equal(p?.windowFrom, '2026-12-10T07:00:00.000Z');
  assert.equal(p?.windowTo, '2026-12-10T11:30:00.000Z');
  assert.equal(p?.palletType, 'EPAL');
  assert.equal(p?.palletCount, 33);
  assert.equal(d?.windowFrom, '2026-07-01T06:15:00.000Z');
  assert.equal(d?.grossWeightGrams, 1_500_500);
  assert.equal(d?.packageCount, 12);
  assert.equal(d?.country, 'DE');
  assert.equal(CommessaBody.safeParse(draft).success, true, 'пълната чернова минава записа');
});

test('клиент: ДДС срещу codice fiscale от 11 цифри; името — без малки и големи букви и интервали', () => {
  assert.equal(matchCustomer('x', 'IT09876543210', [ROSSI, BIANCHI]), BIANCHI.id);
  assert.equal(matchCustomer('  rossi   trasporti s.r.l. ', null, [ROSSI, BIANCHI]), ROSSI.id);
  assert.equal(matchCustomer('Rossi', 'IT 012.345.678.90', [ROSSI]), ROSSI.id);
});

test('клиент: непознат ДДС пада към името; няма име и ДДС → няма клиент', () => {
  assert.equal(matchCustomer('Bianchi SpA', '05555555555', [ROSSI, BIANCHI]), BIANCHI.id);
  assert.equal(matchCustomer(null, null, [ROSSI]), null);
});

test('клиент: двама с еднакво име или ДДС → няма избор и CUSTOMER_NOT_FOUND', () => {
  const twin = { ...ROSSI, id: '33333333-3333-4333-8333-333333333333' };
  assert.equal(matchCustomer('Rossi Trasporti S.r.l.', null, [ROSSI, twin]), null);
  assert.equal(matchCustomer('Bianchi SpA', '01234567890', [ROSSI, twin, BIANCHI]), null);
  const { draft, warnings } = draftFromModel(order(), [ROSSI, twin]);
  assert.equal(draft.customerId, null);
  assert.deepEqual(codes(warnings), ['CUSTOMER_NOT_FOUND']);
});

test('датите: несъществуваща, доставка преди товаренето → празни и BAD_DATE с полето', () => {
  const a = draftFromModel(order({ loadDate: '2026-02-30' }), [ROSSI]);
  assert.equal(a.draft.loadDate, null);
  assert.deepEqual(a.warnings, [{ code: 'BAD_DATE', field: 'loadDate' }]);
  const b = draftFromModel(order({ deliveryDate: '2026-12-09' }), [ROSSI]);
  assert.equal(b.draft.deliveryDate, null);
  assert.deepEqual(b.warnings, [{ code: 'BAD_DATE', field: 'deliveryDate' }]);
});

test('без дата на товарене се взима датата на първото товарене', () => {
  const { draft, warnings } = draftFromModel(
    order({
      loadDate: null,
      deliveryDate: '2026-12-13',
      stops: [stop({ kind: 'PICKUP', date: '2026-12-12' }), stop()],
    }),
    [ROSSI],
  );
  assert.equal(draft.loadDate, '2026-12-12');
  assert.deepEqual(warnings, []);
});

test('часовете: невалиден час, „до“ преди „от“, час без дата → празни и BAD_DATE на спирката', () => {
  const { draft, warnings } = draftFromModel(
    order({
      loadDate: null,
      deliveryDate: null,
      stops: [
        stop({ kind: 'PICKUP', date: '2026-12-10', timeFrom: '25:00' }),
        stop({ date: '2026-12-11', timeFrom: '14:00', timeTo: '09:00' }),
        stop({ timeFrom: '10:00' }),
      ],
    }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.windowFrom, null);
  assert.equal(draft.stops[1]?.windowFrom, '2026-12-11T13:00:00.000Z');
  assert.equal(draft.stops[1]?.windowTo, null);
  assert.equal(draft.stops[2]?.windowFrom, null);
  assert.deepEqual(warnings, [
    { code: 'BAD_DATE', stop: 1, field: 'windowFrom' },
    { code: 'BAD_DATE', stop: 2, field: 'windowTo' },
    { code: 'BAD_DATE', stop: 3, field: 'windowFrom' },
  ]);
});

test('спирка без своя дата: товаренето по датата на товарене, доставката по датата на доставка', () => {
  const { draft } = draftFromModel(
    order({ stops: [stop({ kind: 'PICKUP', timeFrom: '06:00' }), stop({ timeFrom: '06:00' })] }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.windowFrom, '2026-12-10T05:00:00.000Z');
  assert.equal(draft.stops[1]?.windowFrom, '2026-12-11T05:00:00.000Z');
});

test('цената: десетичен разбор без float; невалидна или над тавана → BAD_PRICE', () => {
  const cents = (price: string | null) => draftFromModel(order({ price }), [ROSSI]);
  assert.equal(cents('1.250,50').draft.priceCents, 125050);
  assert.equal(cents('€ 80').draft.priceCents, 8000);
  assert.equal(cents('80 EUR').draft.priceCents, 8000);
  assert.equal(cents('0.1').draft.priceCents, 10);
  assert.equal(cents(null).draft.priceCents, null);
  assert.deepEqual(cents(null).warnings, []);
  for (const bad of ['abc', '999999999', '-5', '12.345']) {
    const r = cents(bad);
    assert.equal(r.draft.priceCents, null, bad);
    assert.deepEqual(r.warnings, [{ code: 'BAD_PRICE', field: 'priceCents' }], bad);
  }
});

test('колети и тегло извън границите → празни и BAD_NUMBER', () => {
  const { draft, warnings } = draftFromModel(
    order({
      stops: [stop({ kind: 'PICKUP', packages: -1 }), stop({ packages: 2.5, weightKg: 200_000 })],
    }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.packageCount, null);
  assert.equal(draft.stops[1]?.packageCount, null);
  assert.equal(draft.stops[1]?.grossWeightGrams, null);
  assert.deepEqual(warnings, [
    { code: 'BAD_NUMBER', stop: 1, field: 'packageCount' },
    { code: 'BAD_NUMBER', stop: 2, field: 'packageCount' },
    { code: 'BAD_NUMBER', stop: 2, field: 'grossWeightGrams' },
  ]);
});

test('палети без вид, без брой или OTHER без име → празни и PALLETS_INCOMPLETE', () => {
  const { draft, warnings } = draftFromModel(
    order({
      stops: [
        stop({ kind: 'PICKUP', pallets: 10 }),
        stop({ palletType: 'OTHER', pallets: 4 }),
        stop({ palletType: 'OTHER', palletTypeName: 'Cassa', pallets: 4 }),
        stop({ palletType: 'EUR_UIC' }),
      ],
    }),
    [ROSSI],
  );
  assert.deepEqual(
    draft.stops.map((s) => [s.palletType, s.palletTypeName, s.palletCount]),
    [
      [null, null, null],
      [null, null, null],
      ['OTHER', 'Cassa', 4],
      [null, null, null],
    ],
  );
  assert.deepEqual(warnings, [
    { code: 'PALLETS_INCOMPLETE', stop: 1, field: 'palletType' },
    { code: 'PALLETS_INCOMPLETE', stop: 2, field: 'palletType' },
    { code: 'PALLETS_INCOMPLETE', stop: 4, field: 'palletType' },
  ]);
});

test('спирка без име или адрес отпада; номерата на предупрежденията са в черновата', () => {
  const { draft, warnings } = draftFromModel(
    order({
      stops: [
        stop({ kind: 'PICKUP', name: '  ' }),
        stop({ kind: 'PICKUP', address: null }),
        stop({ packages: -3 }),
      ],
    }),
    [ROSSI],
  );
  assert.equal(draft.stops.length, 1);
  assert.deepEqual(warnings, [
    { code: 'STOP_INCOMPLETE' },
    { code: 'STOP_INCOMPLETE' },
    { code: 'BAD_NUMBER', stop: 1, field: 'packageCount' },
  ]);
});

test('над 50 спирки → първите 50 и TOO_MANY_STOPS; без доставка → DELIVERY_MISSING', () => {
  const many = draftFromModel(order({ stops: Array.from({ length: 60 }, () => stop()) }), [ROSSI]);
  assert.equal(many.draft.stops.length, 50);
  assert.deepEqual(codes(many.warnings), ['TOO_MANY_STOPS']);
  const none = draftFromModel(order({ stops: [stop({ kind: 'PICKUP' })] }), [ROSSI]);
  assert.deepEqual(codes(none.warnings), ['DELIVERY_MISSING']);
  assert.deepEqual(codes(draftFromModel(order({ stops: [] }), [ROSSI]).warnings), [
    'DELIVERY_MISSING',
  ]);
});

test('текстовете се режат до полето, контролните знаци отпадат, празното е null', () => {
  const { draft } = draftFromModel(
    order({
      reference: 'R'.repeat(100),
      notes: ' \u0000 ',
      stops: [
        stop({ kind: 'PICKUP', name: `A\u0007${'b'.repeat(300)}`, province: 'MILANO-CITTA' }),
        stop(),
      ],
    }),
    [ROSSI],
  );
  assert.equal(draft.reference?.length, 64);
  assert.equal(draft.notes, null);
  assert.equal(draft.stops[0]?.name.length, 200);
  assert.ok(draft.stops[0]?.name.startsWith('Ab'));
  assert.equal(draft.stops[0]?.province, 'MILANO-C');
});

test('забележките на модела: до 10, по 300 знака, без празните', () => {
  const remarks = ['', ' ok ', 'x'.repeat(400), ...Array.from({ length: 12 }, (_, i) => `n${i}`)];
  const { notes } = draftFromModel(order({ remarks }), [ROSSI]);
  assert.equal(notes.length, 10);
  assert.equal(notes[0], 'ok');
  assert.equal(notes[1]?.length, 300);
});

test('държава, която не е ISO-2 → липсва (не null), и черновата пак минава записа', () => {
  const { draft } = draftFromModel(
    order({ stops: [stop({ kind: 'PICKUP', country: 'Italia' }), stop({ country: null })] }),
    [ROSSI],
  );
  assert.equal('country' in (draft.stops[0] ?? {}), false);
  assert.equal(CommessaBody.safeParse(draft).success, true);
});
