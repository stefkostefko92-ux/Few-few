/**
 * Редът на спирките на курса (SPEC инв. 99) — чиста и детерминирана сметка. Входът е редът днес и матрицата на
 * пътищата; изходът е предложение, което човек приема или не. Задължителният ред (товарене преди разтоварване)
 * никога не се нарушава.
 */

export interface OrderStop {
  id: string;
  kind: 'PICKUP' | 'DELIVERY';
  commessaId: string | null;
  /** Секунди от началото на курса: най-рано (`windowFrom`) и най-късно (`windowTo`, иначе `requiredAt`). */
  earliestS: number | null;
  latestS: number | null;
}

export interface OrderInput {
  /** Спирките за местене в днешния ред; спирка `i` е ред и колона `i` в матриците. */
  stops: OrderStop[];
  durationS: number[][];
  distanceM: number[][];
  /** Индексът в матриците на началото и на края; null — свободно. */
  start: number | null;
  end: number | null;
  dwellS: number;
  /** Дали прозорците се смятат (началото на курса е известно). */
  windows: boolean;
}

export interface OrderCost {
  distanceM: number;
  durationS: number;
  lateStops: number;
  lateS: number;
}

export interface OrderPlan {
  order: string[];
  before: OrderCost;
  after: OrderCost;
  changed: boolean;
  /** Днешният ред разтоварва преди товаренето — предложението го поправя. */
  precedenceFixed: boolean;
}

const MAX_PASSES = 100;
const MAX_SEGMENT = 3;

/**
 * `tie[a][b]` — спирка `a` трябва да е преди `b`. Товаренето на commessa е преди всяко нейно разтоварване;
 * разтоварване без commessa остава след всяко товарене, което днес е преди него.
 */
export function mustPrecede(stops: readonly OrderStop[]): boolean[][] {
  const tie = stops.map(() => stops.map(() => false));
  stops.forEach((d, j) => {
    if (d.kind !== 'DELIVERY') return;
    stops.forEach((p, i) => {
      if (p.kind !== 'PICKUP') return;
      tie[i]![j] = d.commessaId === null ? i < j : p.commessaId === d.commessaId;
    });
  });
  return tie;
}

/** Цената на реда `seq` (индекси на спирки): пътят, престоят, чакането до прозореца и закъснението. */
export function routeCost(seq: readonly number[], input: OrderInput): OrderCost {
  const { durationS: T, distanceM: M, stops, dwellS, windows } = input;
  let t = 0;
  let distanceM = 0;
  let lateS = 0;
  let lateStops = 0;
  let prev = input.start;
  for (const i of seq) {
    if (prev !== null) {
      t += T[prev]![i]!;
      distanceM += M[prev]![i]!;
    }
    const s = stops[i]!;
    if (windows) {
      if (s.earliestS !== null && t < s.earliestS) t = s.earliestS;
      if (s.latestS !== null && t > s.latestS) {
        lateS += t - s.latestS;
        lateStops++;
      }
    }
    t += dwellS;
    prev = i;
  }
  if (input.end !== null && prev !== null) {
    t += T[prev]![input.end]!;
    distanceM += M[prev]![input.end]!;
  }
  return { distanceM, durationS: t, lateStops, lateS };
}

/** Целта по ред на важност: закъснението в цели минути, времето, km. */
const keyOf = (c: OrderCost, windows: boolean): number[] =>
  windows ? [Math.ceil(c.lateS / 60), c.durationS, c.distanceM] : [c.durationS, c.distanceM];

function less(a: number[], b: number[]): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]!;
  return false;
}

function valid(seq: readonly number[], tie: boolean[][]): boolean {
  const pos = new Array<number>(seq.length);
  seq.forEach((s, i) => (pos[s] = i));
  for (let a = 0; a < seq.length; a++) {
    for (let b = 0; b < seq.length; b++) if (tie[a]![b] && pos[a]! > pos[b]!) return false;
  }
  return true;
}

/** Днешният ред, поправен само там, където нарушава задължителния ред (стабилно). */
function repaired(n: number, tie: boolean[][]): number[] {
  const placed = new Array<boolean>(n).fill(false);
  const out: number[] = [];
  while (out.length < n) {
    const next = [...Array(n).keys()].find(
      (b) => !placed[b] && [...Array(n).keys()].every((a) => placed[a] || !tie[a]![b]),
    )!;
    placed[next] = true;
    out.push(next);
  }
  return out;
}

/** „Най-близката следваща“ по време сред спирките, на които задължителният ред позволява. */
function nearest(input: OrderInput, tie: boolean[][]): number[] {
  const n = input.stops.length;
  const placed = new Array<boolean>(n).fill(false);
  const free = (b: number) => !placed[b] && tie.every((row, a) => placed[a] || !row[b]);
  const out: number[] = [];
  let at = input.start;
  while (out.length < n) {
    let best = -1;
    let bestCost = Infinity;
    for (let b = 0; b < n; b++) {
      if (!free(b)) continue;
      const cost = at === null ? 0 : input.durationS[at]![b]!;
      if (best < 0 || cost < bestCost) {
        best = b;
        bestCost = cost;
      }
    }
    placed[best] = true;
    out.push(best);
    at = best;
  }
  return out;
}

/**
 * Подобрения, докато има полза: местене на 1–3 поредни спирки и обръщане на отрязък. Задължителният ред се
 * проверява само там, където се сменя: между преместения отрязък и прескочените спирки, вътре в обърнатия.
 */
function improve(start: number[], input: OrderInput, tie: boolean[][]): number[] {
  let seq = start;
  let key = keyOf(routeCost(seq, input), input.windows);
  const n = seq.length;
  const accept = (cand: number[]): boolean => {
    const k = keyOf(routeCost(cand, input), input.windows);
    if (!less(k, key)) return false;
    seq = cand;
    key = k;
    return true;
  };
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let better = false;
    for (let len = 1; len <= Math.min(MAX_SEGMENT, n - 1); len++) {
      for (let i = 0; i + len <= n; i++) {
        for (let j = 0; j <= n - len; j++) {
          if (j === i) continue;
          const seg = seq.slice(i, i + len);
          const rest = [...seq.slice(0, i), ...seq.slice(i + len)];
          // Напред: отрязъкът прескача rest[i..j-1]; назад: rest[j..i-1].
          const jumped = j > i ? rest.slice(i, j) : rest.slice(j, i);
          const broken =
            j > i
              ? seg.some((a) => jumped.some((b) => tie[a]![b]))
              : jumped.some((a) => seg.some((b) => tie[a]![b]));
          if (broken) continue;
          if (accept([...rest.slice(0, j), ...seg, ...rest.slice(j)])) better = true;
        }
      }
    }
    for (let i = 0; i < n - 1; i++) {
      for (let j = i + 1; j < n; j++) {
        const seg = seq.slice(i, j + 1);
        if (seg.some((a, x) => seg.some((b, y) => x < y && tie[a]![b]))) continue;
        if (accept([...seq.slice(0, i), ...seg.reverse(), ...seq.slice(j + 1)])) better = true;
      }
    }
    if (!better) break;
  }
  return seq;
}

export function optimizeOrder(input: OrderInput): OrderPlan {
  const n = input.stops.length;
  const today = [...Array(n).keys()];
  const ids = (seq: number[]) => seq.map((i) => input.stops[i]!.id);
  const before = routeCost(today, input);
  if (n < 2)
    return { order: ids(today), before, after: before, changed: false, precedenceFixed: false };
  const tie = mustPrecede(input.stops);
  const precedenceFixed = !valid(today, tie);
  const candidates = [
    improve(repaired(n, tie), input, tie),
    improve(nearest(input, tie), input, tie),
  ];
  let best = candidates[0]!;
  for (const c of candidates.slice(1)) {
    if (
      less(keyOf(routeCost(c, input), input.windows), keyOf(routeCost(best, input), input.windows))
    ) {
      best = c;
    }
  }
  const keep =
    !precedenceFixed &&
    !less(keyOf(routeCost(best, input), input.windows), keyOf(before, input.windows));
  const order = keep ? today : best;
  return {
    order: ids(order),
    before,
    after: routeCost(order, input),
    changed: order.some((s, i) => s !== i),
    precedenceFixed,
  };
}
