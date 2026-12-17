import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  mustPrecede,
  optimizeOrder,
  routeCost,
  type OrderInput,
  type OrderStop,
} from '../src/domain/stop-order.js';

/** Редът на спирките (SPEC инв. 99): задължителният ред, прозорците, целта и „никога по-лошо“. */

const MIN = 60;

/** Точки на права: позиция x в km; 1 km = 1000 m = 1 минута. Последните индекси са началото и краят. */
function line(
  stops: (Partial<OrderStop> & { x: number })[],
  over: { start?: number; end?: number; windows?: boolean; dwellS?: number } = {},
): OrderInput {
  const xs = stops.map((s) => s.x);
  let start: number | null = null;
  let end: number | null = null;
  if (over.start !== undefined) {
    start = xs.length;
    xs.push(over.start);
  }
  if (over.end !== undefined) {
    end = xs.length;
    xs.push(over.end);
  }
  const m = (k: number) => xs.map((a) => xs.map((b) => Math.abs(a - b) * k));
  return {
    stops: stops.map((s, i) => ({
      id: s.id ?? `s${i}`,
      kind: s.kind ?? 'DELIVERY',
      commessaId: s.commessaId ?? null,
      earliestS: s.earliestS ?? null,
      latestS: s.latestS ?? null,
    })),
    durationS: m(MIN),
    distanceM: m(1000),
    start,
    end,
    dwellS: over.dwellS ?? 0,
    windows: over.windows ?? false,
  };
}

test('99: zig-zag on a line becomes a straight run from the start', () => {
  const input = line(
    [{ x: 5 }, { x: 1 }, { x: 4 }, { x: 2 }, { x: 3 }].map((s) => ({ ...s, kind: 'DELIVERY' })),
    { start: 0 },
  );
  const plan = optimizeOrder(input);
  assert.equal(plan.changed, true);
  assert.deepEqual(plan.order, ['s1', 's3', 's4', 's2', 's0']);
  assert.equal(plan.after.distanceM, 5_000);
  assert.ok(plan.before.distanceM > plan.after.distanceM);
  assert.equal(plan.precedenceFixed, false);
});

test('99: with the return to base the end counts — the far stop is not left for last', () => {
  const input = line([{ x: 1 }, { x: 9 }, { x: 2 }], { start: 0, end: 0 });
  const plan = optimizeOrder(input);
  assert.equal(plan.after.distanceM, 18_000, 'out to 9 and back');
  assert.ok(plan.after.distanceM <= plan.before.distanceM);
});

test('99: a commessa is loaded before it is unloaded, even when the other way is shorter', () => {
  const input = line(
    [
      { id: 'drop', x: 1, kind: 'DELIVERY', commessaId: 'c1' },
      { id: 'load', x: 9, kind: 'PICKUP', commessaId: 'c1' },
    ],
    { start: 0 },
  );
  const plan = optimizeOrder(input);
  assert.deepEqual(plan.order, ['load', 'drop']);
  assert.equal(plan.precedenceFixed, true, 'today the job is unloaded before it is loaded');
  assert.equal(plan.changed, true);
});

test('99: a delivery without commessa stays after the pickups before it, and only those', () => {
  const stops: OrderStop[] = [
    { id: 'p1', kind: 'PICKUP', commessaId: null, earliestS: null, latestS: null },
    { id: 'd1', kind: 'DELIVERY', commessaId: null, earliestS: null, latestS: null },
    { id: 'p2', kind: 'PICKUP', commessaId: null, earliestS: null, latestS: null },
    { id: 'd2', kind: 'DELIVERY', commessaId: 'c9', earliestS: null, latestS: null },
    { id: 'p9', kind: 'PICKUP', commessaId: 'c9', earliestS: null, latestS: null },
  ];
  const before = mustPrecede(stops);
  assert.equal(before[0]![1], true, 'p1 → d1');
  assert.equal(before[2]![1], false, 'p2 is after d1 today: no tie');
  assert.equal(before[4]![3], true, 'p9 → d2: same commessa');
  assert.equal(before[0]![3], false, 'p1 has nothing to do with the job of d2');
  assert.equal(before[1]![0], false);
});

test('99: a deadline wins over km; without windows the km win', () => {
  const stops = [
    { id: 'near', x: 1 },
    { id: 'far', x: 6, latestS: 7 * MIN },
  ];
  // Престой 5 мин.: през „near“ стигаме „far“ в 11-ата минута, след срока 7.
  const timed = optimizeOrder(line(stops, { start: 0, windows: true, dwellS: 5 * MIN }));
  assert.deepEqual(timed.order, ['far', 'near']);
  assert.equal(timed.after.lateStops, 0);
  assert.equal(timed.before.lateStops, 1);
  assert.equal(timed.before.lateS, 4 * MIN);
  const free = optimizeOrder(line(stops, { start: 0, windows: false, dwellS: 5 * MIN }));
  assert.deepEqual(free.order, ['near', 'far']);
  assert.equal(free.changed, false);
});

test('99: cost — travel, dwell, waiting before the window and lateness after it', () => {
  const input = line(
    [
      { id: 'a', x: 2, earliestS: 10 * MIN },
      { id: 'b', x: 5, latestS: 20 * MIN },
    ],
    { start: 0, end: 0, windows: true, dwellS: 5 * MIN },
  );
  // 0→a 2 min, wait to 10, dwell to 15; a→b 3 min = 18, on time, dwell to 23; b→base 5 min = 28.
  assert.deepEqual(routeCost([0, 1], input), {
    distanceM: 10_000,
    durationS: 28 * MIN,
    lateStops: 0,
    lateS: 0,
  });
  // 0→b 5 min, dwell to 10; b→a 3 = 13 (no wait), dwell to 18; a→base 2 = 20.
  assert.deepEqual(routeCost([1, 0], input), {
    distanceM: 10_000,
    durationS: 20 * MIN,
    lateStops: 0,
    lateS: 0,
  });
  const noWindows = { ...input, windows: false };
  assert.equal(routeCost([0, 1], noWindows).durationS, (2 + 3 + 5 + 10) * MIN, 'no waiting');
});

test('99: an order that is already the best stays as it is', () => {
  const plan = optimizeOrder(line([{ x: 1 }, { x: 2 }, { x: 3 }], { start: 0 }));
  assert.equal(plan.changed, false);
  assert.deepEqual(plan.order, ['s0', 's1', 's2']);
  assert.deepEqual(plan.after, plan.before);
});

test('99: no start — the run may begin anywhere; under two stops nothing moves', () => {
  const plan = optimizeOrder(line([{ x: 3 }, { x: 0 }, { x: 6 }]));
  assert.equal(plan.after.distanceM, 6_000);
  const one = optimizeOrder(line([{ x: 3 }], { start: 0 }));
  assert.equal(one.changed, false);
  assert.deepEqual(one.order, ['s0']);
});

test('99: property — a permutation that keeps every tie, never worse when today is valid, same answer twice', () => {
  let seed = 99;
  const rnd = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % n;
  };
  for (let round = 0; round < 60; round++) {
    const n = 2 + rnd(11);
    const pts = Array.from({ length: n + 2 }, () => [rnd(100), rnd(100)] as const);
    const stops: OrderStop[] = Array.from({ length: n }, (_, i) => ({
      id: `s${i}`,
      kind: rnd(3) === 0 ? 'PICKUP' : 'DELIVERY',
      commessaId: rnd(2) === 0 ? `c${rnd(3)}` : null,
      earliestS: rnd(4) === 0 ? rnd(300) * MIN : null,
      latestS: rnd(4) === 0 ? rnd(600) * MIN : null,
    }));
    const d = (k: number) =>
      pts.map(([ax, ay]) => pts.map(([bx, by]) => Math.round(Math.hypot(ax - bx, ay - by) * k)));
    const input: OrderInput = {
      stops,
      durationS: d(60),
      distanceM: d(1000),
      start: rnd(2) ? n : null,
      end: rnd(2) ? n + 1 : null,
      dwellS: 30 * MIN,
      windows: rnd(2) === 0,
    };
    const plan = optimizeOrder(input);
    assert.deepEqual([...plan.order].sort(), stops.map((s) => s.id).sort());
    const pos = new Map(plan.order.map((id, i) => [id, i]));
    const tie = mustPrecede(stops);
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        if (tie[a]![b])
          assert.ok(pos.get(`s${a}`)! < pos.get(`s${b}`)!, `round ${round}: s${a} → s${b}`);
      }
    }
    if (!plan.precedenceFixed) {
      const key = (c: typeof plan.after) =>
        input.windows
          ? [Math.ceil(c.lateS / 60), c.durationS, c.distanceM]
          : [c.durationS, c.distanceM];
      const [x, y] = [key(plan.after), key(plan.before)];
      const cmp = x.findIndex((v, i) => v !== y[i]);
      assert.ok(cmp === -1 || x[cmp]! < y[cmp]!, `round ${round}: never worse`);
    }
    assert.deepEqual(optimizeOrder(input), plan, 'deterministic');
  }
});

test('99: 98 stops with commesse and windows finish fast', () => {
  let seed = 7;
  const rnd = (n: number) => {
    seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648;
    return seed % n;
  };
  const n = 98;
  const pts = Array.from({ length: n + 2 }, () => [rnd(300), rnd(300)] as const);
  const d = (k: number) =>
    pts.map(([ax, ay]) => pts.map(([bx, by]) => Math.round(Math.hypot(ax - bx, ay - by) * k)));
  const stops: OrderStop[] = Array.from({ length: n }, (_, i) => ({
    id: `s${i}`,
    kind: i % 2 === 0 ? 'PICKUP' : 'DELIVERY',
    commessaId: `c${Math.floor(i / 2)}`,
    earliestS: null,
    latestS: rnd(3) === 0 ? rnd(2_000) * MIN : null,
  }));
  const started = Date.now();
  const plan = optimizeOrder({
    stops,
    durationS: d(60),
    distanceM: d(1000),
    start: n,
    end: n + 1,
    dwellS: 30 * MIN,
    windows: true,
  });
  const took = Date.now() - started;
  assert.ok(took < 5_000, `took ${took} ms`);
  assert.equal(plan.order.length, n);
});
