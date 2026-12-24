import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  pricedLegs,
  quoteTariff,
  type QuoteStop,
  type TariffIn,
  type TariffRuleIn,
} from '../src/domain/tariff.js';

/** Тарифите и цената от тях (SPEC инв. 98): цели центове, без float; правилата по ред. */

const rule = (over: Partial<TariffRuleIn> = {}): TariffRuleIn => ({
  seq: 1,
  fromCountry: null,
  fromProvince: null,
  toCountry: null,
  toProvince: null,
  maxKm: null,
  maxKg: null,
  fixedCents: 0,
  perKmCents: 0,
  perQuintalCents: 0,
  perExtraStopCents: 0,
  ...over,
});

const tariff = (rules: TariffRuleIn[], over: Partial<TariffIn> = {}): TariffIn => ({
  minCents: null,
  surcharges: [],
  ...over,
  rules,
});

const stop = (over: Partial<QuoteStop> = {}): QuoteStop => ({
  kind: 'DELIVERY',
  country: 'IT',
  province: 'BO',
  grossWeightGrams: null,
  needs: [],
  ...over,
});

const BO_MI = [
  stop({ kind: 'PICKUP', province: 'BO', grossWeightGrams: 1_250_000 }),
  stop({ kind: 'DELIVERY', province: 'MI' }),
];

test('98: fixed + per km, rounded half up on whole metres', () => {
  const q = quoteTariff(tariff([rule({ fixedCents: 5_000, perKmCents: 135 })]), {
    stops: BO_MI,
    distanceM: 214_337,
  });
  assert.ok(q.ok);
  // 135 × 214 337 / 1000 = 28 935,495 → 28 935
  assert.deepEqual(
    q.lines.map((l) => [l.kind, l.cents]),
    [
      ['FIXED', 5_000],
      ['KM', 28_935],
    ],
  );
  assert.equal(q.totalCents, 33_935);
  assert.equal(q.subtotalCents, 33_935);
  assert.equal(q.minApplied, false);
  const half = quoteTariff(tariff([rule({ perKmCents: 1 })]), { stops: BO_MI, distanceM: 1_500 });
  assert.ok(half.ok);
  assert.equal(half.totalCents, 2, '1,5 cents → 2 (half up)');
});

test('98: started quintals of the pickups; the weight band is inclusive', () => {
  const r = rule({ maxKg: 1_250, perQuintalCents: 900 });
  const q = quoteTariff(tariff([r]), { stops: BO_MI, distanceM: null });
  assert.ok(q.ok);
  assert.deepEqual(q.lines, [{ kind: 'WEIGHT', qty: 13, cents: 11_700 }], '1250 kg = 12,5 → 13 q');
  assert.equal(q.weightGrams, 1_250_000);
  const heavier = [stop({ ...BO_MI[0], grossWeightGrams: 1_250_001 }), BO_MI[1]!];
  const none = quoteTariff(tariff([r]), { stops: heavier, distanceM: null });
  assert.deepEqual(none, { ok: false, error: 'NO_RULE' });
});

test('98: weight comes from all pickups, else from all deliveries, else unknown', () => {
  const r = rule({ perQuintalCents: 100 });
  const partial = [
    stop({ kind: 'PICKUP', grossWeightGrams: 500_000 }),
    stop({ kind: 'PICKUP', grossWeightGrams: null }),
    stop({ kind: 'DELIVERY', grossWeightGrams: 300_000 }),
    stop({ kind: 'DELIVERY', grossWeightGrams: 400_000 }),
  ];
  const q = quoteTariff(tariff([r]), { stops: partial, distanceM: null });
  assert.ok(q.ok);
  assert.equal(q.weightGrams, 700_000, 'a pickup without weight: the deliveries count');
  const unknown = partial.map((s) => ({
    ...s,
    grossWeightGrams: s.kind === 'DELIVERY' ? null : s.grossWeightGrams,
  }));
  assert.deepEqual(quoteTariff(tariff([r]), { stops: unknown, distanceM: null }), {
    ok: false,
    error: 'WEIGHT_UNKNOWN',
  });
});

test('98: the first rule matching place, km and kg wins; an unknown input stops, never skips to a cheaper one', () => {
  const rules = [
    rule({ seq: 1, fromProvince: 'BO', toProvince: 'MI', maxKm: 250, fixedCents: 40_000 }),
    rule({ seq: 2, fromProvince: 'BO', toProvince: 'MI', fixedCents: 55_000 }),
    rule({ seq: 3, fixedCents: 10_000 }),
  ];
  const near = quoteTariff(tariff(rules), { stops: BO_MI, distanceM: 250_000 });
  assert.ok(near.ok);
  assert.equal(near.ruleSeq, 1, 'the km band is inclusive');
  const far = quoteTariff(tariff(rules), { stops: BO_MI, distanceM: 250_001 });
  assert.ok(far.ok);
  assert.equal(far.ruleSeq, 2);
  assert.deepEqual(quoteTariff(tariff(rules), { stops: BO_MI, distanceM: null }), {
    ok: false,
    error: 'KM_UNKNOWN',
  });
  const elsewhere = [stop({ kind: 'PICKUP', province: 'PR' }), stop({ province: 'RM' })];
  const other = quoteTariff(tariff(rules), { stops: elsewhere, distanceM: null });
  assert.ok(other.ok);
  assert.equal(other.ruleSeq, 3, 'rules for other places do not need km');
});

test('98: rules are read in seq order, not in array order', () => {
  const q = quoteTariff(
    tariff([rule({ seq: 2, fixedCents: 2 }), rule({ seq: 1, fixedCents: 1 })]),
    { stops: BO_MI, distanceM: null },
  );
  assert.ok(q.ok);
  assert.equal(q.ruleSeq, 1);
  assert.equal(q.totalCents, 1);
});

test('98: place — country and province; a province matches only in Italy; case and spaces do not matter', () => {
  const r = rule({ fromCountry: 'IT', fromProvince: 'BO', toCountry: 'DE', fixedCents: 1 });
  const ok = quoteTariff(tariff([r]), {
    stops: [stop({ kind: 'PICKUP', province: ' bo ' }), stop({ country: 'DE', province: null })],
    distanceM: null,
  });
  assert.ok(ok.ok);
  const bulgaria = quoteTariff(tariff([rule({ toProvince: 'BG', fixedCents: 1 })]), {
    stops: [stop({ kind: 'PICKUP' }), stop({ country: 'BG', province: 'BG' })],
    distanceM: null,
  });
  assert.deepEqual(bulgaria, { ok: false, error: 'NO_RULE' }, 'BG abroad is not Bergamo');
});

test('98: from = first pickup, to = last delivery; the return to base is not priced', () => {
  const stops = [
    stop({ kind: 'DELIVERY', province: 'FE' }),
    stop({ kind: 'PICKUP', province: 'BO' }),
    stop({ kind: 'DELIVERY', province: 'MI' }),
    stop({ kind: 'DELIVERY', province: 'VR' }),
    stop({ kind: 'RETURN', province: 'BO' }),
  ];
  const r = rule({ fromProvince: 'BO', toProvince: 'VR', perExtraStopCents: 1_000 });
  const q = quoteTariff(tariff([r]), { stops, distanceM: null });
  assert.ok(q.ok);
  assert.deepEqual(
    q.lines,
    [{ kind: 'STOPS', qty: 2, cents: 2_000 }],
    '4 stops without RETURN → 2 extra',
  );
});

test('98: surcharges per stop that needs it, RETURN excluded', () => {
  const stops = [
    stop({ kind: 'PICKUP', needs: ['FORKLIFT'] }),
    stop({ needs: ['TAIL_LIFT', 'PALLET_JACK'] }),
    stop({ needs: ['TAIL_LIFT'] }),
    stop({ kind: 'RETURN', needs: ['TAIL_LIFT'] }),
  ];
  const q = quoteTariff(
    tariff([rule({ fixedCents: 10_000 })], {
      surcharges: [
        { need: 'TAIL_LIFT', cents: 2_500 },
        { need: 'CRANE', cents: 9_000 },
      ],
    }),
    { stops, distanceM: null },
  );
  assert.ok(q.ok);
  assert.deepEqual(q.lines, [
    { kind: 'FIXED', cents: 10_000 },
    { kind: 'SURCHARGE', need: 'TAIL_LIFT', qty: 2, cents: 5_000 },
  ]);
  assert.equal(q.totalCents, 15_000);
});

test('98: the minimum lifts the total, the lines stay as computed', () => {
  const q = quoteTariff(tariff([rule({ fixedCents: 3_000 })], { minCents: 8_000 }), {
    stops: BO_MI,
    distanceM: null,
  });
  assert.ok(q.ok);
  assert.equal(q.subtotalCents, 3_000);
  assert.equal(q.totalCents, 8_000);
  assert.equal(q.minApplied, true);
});

test('98: over 50 000 € is TOO_HIGH; a trip without delivery cannot be priced', () => {
  const big = quoteTariff(tariff([rule({ perKmCents: 5_000_000 })]), {
    stops: BO_MI,
    distanceM: 2_000,
  });
  assert.deepEqual(big, { ok: false, error: 'TOO_HIGH' });
  assert.deepEqual(
    quoteTariff(tariff([rule({ fixedCents: 1 })]), {
      stops: [stop({ kind: 'PICKUP' }), stop({ kind: 'RETURN' })],
      distanceM: null,
    }),
    { ok: false, error: 'NO_DELIVERY' },
  );
});

test('98: the legs that count for km — from the first pickup to the last delivery', () => {
  const kinds = ['DELIVERY', 'PICKUP', 'DELIVERY', 'DELIVERY', 'RETURN'] as const;
  assert.deepEqual(pricedLegs(kinds.map((kind) => stop({ kind }))), { from: 1, to: 3 });
  assert.deepEqual(
    pricedLegs([stop({ kind: 'DELIVERY' }), stop({ kind: 'DELIVERY' })]),
    { from: 0, to: 1 },
    'no pickup: from the first stop',
  );
  assert.equal(pricedLegs([stop({ kind: 'PICKUP' })]), null);
  assert.deepEqual(
    pricedLegs([stop({ kind: 'DELIVERY' }), stop({ kind: 'RETURN' })]),
    { from: 0, to: 0 },
    'a single delivery without pickup: one place, zero km by road',
  );
  assert.equal(pricedLegs([stop({ kind: 'DELIVERY' }), stop({ kind: 'PICKUP' })]), null);
});

test('98: a pickup after the last delivery is its own error, not “no delivery”', () => {
  assert.deepEqual(
    quoteTariff(tariff([rule({ fixedCents: 1 })]), {
      stops: [stop({ kind: 'DELIVERY' }), stop({ kind: 'PICKUP' })],
      distanceM: null,
    }),
    { ok: false, error: 'PICKUP_AFTER_DELIVERY' },
  );
  const single = quoteTariff(tariff([rule({ fixedCents: 9_000 })]), {
    stops: [stop({ kind: 'DELIVERY' })],
    distanceM: null,
  });
  assert.ok(single.ok);
  assert.equal(single.totalCents, 9_000);
});

test('98: property — lines add up to the subtotal; total = max(subtotal, min); more km never costs less', () => {
  let seed = 98;
  const rnd = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % n;
  };
  for (let i = 0; i < 500; i++) {
    const t = tariff(
      [
        rule({
          fixedCents: rnd(50_000),
          perKmCents: rnd(300),
          perQuintalCents: rnd(2_000),
          perExtraStopCents: rnd(5_000),
        }),
      ],
      { minCents: rnd(2) ? rnd(80_000) : null, surcharges: [{ need: 'CRANE', cents: rnd(9_000) }] },
    );
    const stops = Array.from({ length: 2 + rnd(6) }, (_, k) =>
      stop({
        kind: k === 0 ? 'PICKUP' : 'DELIVERY',
        grossWeightGrams: rnd(30_000_000),
        needs: rnd(3) === 0 ? ['CRANE'] : [],
      }),
    );
    const km = rnd(1_500_000);
    const a = quoteTariff(t, { stops, distanceM: km });
    const b = quoteTariff(t, { stops, distanceM: km + 1 + rnd(100_000) });
    assert.ok(a.ok && b.ok, `case ${i}`);
    assert.equal(
      a.lines.reduce((s, l) => s + l.cents, 0),
      a.subtotalCents,
      `case ${i}`,
    );
    assert.equal(a.totalCents, Math.max(a.subtotalCents, t.minCents ?? 0), `case ${i}`);
    assert.ok(Number.isInteger(a.totalCents) && a.lines.every((l) => Number.isInteger(l.cents)));
    assert.ok(b.totalCents >= a.totalCents, `case ${i}: more km never costs less`);
  }
});
