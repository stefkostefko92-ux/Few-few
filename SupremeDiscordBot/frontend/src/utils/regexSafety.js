// regexSafety.js — може ли шаблонът за проверка да отнеме експоненциално време (3.19.0, Д15.5).
//
// ЕДИН И СЪЩ файл в backend/src/lib и frontend/src/utils (пакетите не споделят код); еднаквостта се пази от
// backend/src/__tests__/regexSafety319.test.js. Чист JS, без зависимости и без изпълнение на шаблона.
//
// ЗАЩО не „повторение в повторение“: това правило отказваше имейл `^[\w.+-]+@[\w-]+(\.[\w-]+)+$` (безопасен —
// точката дели частите) и пропускаше `^(a|a)+$` и `^(\w{1,20}){1,20}$` (11 s и 9,7 s при 27 знака).
//
// КАК: времето е експоненциално точно когато един и същ текст може да мине през един и същ цикъл по ДВА
// различни пътя (EDA — Weber & Seidl, 1991). Шаблонът става автомат по позиции (Глушков), като за всеки преход
// се помни по колко начина се получава. После се търси двойка пътища, която тръгва от една позиция, разделя се
// и пак се събира в нея. Полиномните случаи (`\d*\d*$`) не се отказват: за тях стига таванът от 1 s в бота.

const MAX_POSITIONS = 600; // шаблонът е до 500 знака
const MAX_STEPS = 1_000_000;
// Толкова копия от точно повторение стигат за анализа: структурата вътре в цикъла е същата.
const MAX_COPIES = 12;
// Ограничено повторение с повече варианти от това се смята за безкрайно: `(\w{1,20}){1,20}` е крайно само на хартия.
const MAX_VARIANTS = 16;
const UNBOUNDED_WEIGHT = 5;
const TOP = 0x10ffff;

class TooComplex extends Error {}

// ─── Множества от знаци: подредени непресичащи се интервали ─────────────────────────────────────────
const range = (a, b = a) => [[a, b]];
const DIGIT = range(48, 57);
const WORD = [[48, 57], [65, 90], [95, 95], [97, 122]];
const SPACE = [[9, 13], [32, 32], [160, 160], [5760, 5760], [8192, 8202], [8232, 8233], [8239, 8239], [8287, 8287], [12288, 12288], [65279, 65279]];
const LINE_END = [[10, 10], [13, 13], [8232, 8233]];
const ANY = range(0, TOP);

function union(sets) {
  const all = sets.flat().sort((x, y) => x[0] - y[0]);
  const out = [];
  for (const [a, b] of all) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

function negate(set) {
  const out = [];
  let from = 0;
  for (const [a, b] of union([set])) {
    if (a > from) out.push([from, a - 1]);
    from = b + 1;
  }
  if (from <= TOP) out.push([from, TOP]);
  return out;
}

function meet(a, b) {
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    if (a[i][0] <= b[j][1] && b[j][0] <= a[i][1]) return true;
    if (a[i][1] < b[j][1]) i++;
    else j++;
  }
  return false;
}

const CLASS_ESCAPES = { d: DIGIT, D: negate(DIGIT), w: WORD, W: negate(WORD), s: SPACE, S: negate(SPACE) };
const CHAR_ESCAPES = { n: 10, r: 13, t: 9, v: 11, f: 12, 0: 0 };

// ─── Разбор до дърво: empty · char(set) · cat[] · alt[] · rep(min, max) ─────────────────────────────
const EMPTY = { kind: "empty" };
const char = (set) => ({ kind: "char", set });

/** Шаблонът вече е минал през `new RegExp`, затова разборът не търси грешки. */
function parse(src) {
  let i = 0;

  function escape(inClass) {
    const c = src[i++];
    if (CLASS_ESCAPES[c]) return { set: CLASS_ESCAPES[c], many: true };
    if (c === "b" && inClass) return { set: range(8) };
    if (c === "x" || c === "u") {
      const hex = (c === "x" ? /^[0-9a-fA-F]{2}/ : /^[0-9a-fA-F]{4}/).exec(src.slice(i))?.[0];
      if (!hex) return { set: range(c.charCodeAt(0)) };
      i += hex.length;
      return { set: range(parseInt(hex, 16)) };
    }
    if (c === "c" && /[A-Za-z]/.test(src[i] || "")) return { set: range(src.charCodeAt(i++) % 32) };
    if (Object.hasOwn(CHAR_ESCAPES, c)) return { set: range(CHAR_ESCAPES[c]) };
    return { set: range(c.charCodeAt(0)) };
  }

  function charClass() {
    const not = src[i] === "^";
    if (not) i++;
    const sets = [];
    const item = () => {
      if (src[i] === "\\") { i++; return escape(true); }
      return { set: range(src.charCodeAt(i++)) };
    };
    while (i < src.length && src[i] !== "]") {
      const from = item();
      if (src[i] === "-" && i + 1 < src.length && src[i + 1] !== "]") {
        i++;
        const to = item();
        if (from.many || to.many) sets.push(from.set, range(45), to.set);
        else sets.push(range(from.set[0][0], to.set[0][0]));
      } else sets.push(from.set);
    }
    i++;
    const set = union(sets);
    return char(not ? negate(set) : set);
  }

  function group() {
    let zeroWidth = false;
    if (src[i] === "?") {
      const head = /^\?(?:<?[=!]|<[^>]*>|[a-z-]*:)/i.exec(src.slice(i))[0];
      zeroWidth = /[=!]$/.test(head);
      i += head.length;
    }
    const body = alternatives();
    i++; // „)“
    return zeroWidth ? { kind: "look", body } : body;
  }

  function atom() {
    const c = src[i++];
    if (c === "(") return group();
    if (c === "[") return charClass();
    if (c === ".") return char(negate(LINE_END));
    if (c === "^" || c === "$") return EMPTY;
    if (c !== "\\") return char(range(c.charCodeAt(0)));
    if (src[i] === "b" || src[i] === "B") { i++; return EMPTY; }
    // Препратка назад: какъв текст ще поиска, не се знае предварително → приема се „какъвто и да е“.
    const ref = /^(?:[1-9]\d*|k<[^>]*>)/.exec(src.slice(i))?.[0];
    if (ref) { i += ref.length; return { kind: "rep", min: 0, max: Infinity, body: char(ANY) }; }
    return char(escape(false).set);
  }

  function quantified() {
    const body = atom();
    const m = /^(?:([*+?])|\{(\d+)(?:(,)(\d*))?\})\??/.exec(src.slice(i));
    if (!m) return body;
    i += m[0].length;
    const [min, max] = m[1]
      ? { "*": [0, Infinity], "+": [1, Infinity], "?": [0, 1] }[m[1]]
      : [Number(m[2]), m[3] ? (m[4] ? Number(m[4]) : Infinity) : Number(m[2])];
    return { kind: "rep", min, max, body };
  }

  function alternatives() {
    const options = [];
    let items = [];
    while (i < src.length && src[i] !== ")") {
      if (src[i] === "|") { i++; options.push({ kind: "cat", items }); items = []; } else items.push(quantified());
    }
    options.push({ kind: "cat", items });
    return options.length === 1 ? options[0] : { kind: "alt", items: options };
  }

  return alternatives();
}

/** В колко варианта може да се раздели текстът между повторенията, вложени в този възел. */
function variants(node) {
  if (node.kind === "cat" || node.kind === "alt") return Math.max(1, ...node.items.map(variants));
  if (node.kind !== "rep") return 1;
  const inner = variants(node.body);
  if (node.max === Infinity) return UNBOUNDED_WEIGHT * inner;
  if (node.min === node.max) return inner > 1 ? node.max * inner : 1;
  return Math.max(node.max, 2) * inner;
}

/** Може ли възелът да мине и с текст, и без (`a?`, `a|`, `(a*b*)`). */
function canBeEmpty(node) {
  const empty = (n) => n.kind === "empty" || n.kind === "look" || (n.kind === "rep" && (n.min === 0 || empty(n.body)))
    || (n.kind === "cat" && n.items.every(empty)) || (n.kind === "alt" && n.items.some(empty));
  const text = (n) => n.kind === "char" || (n.kind === "rep" && n.max > 0 && text(n.body)) || ((n.kind === "cat" || n.kind === "alt") && n.items.some(text));
  return empty(node) && text(node);
}

// ─── Автомат по позиции. Броят начини се насища на 2: „повече от един“ стига. ───────────────────────
const cap = (n) => (n > 1 ? 2 : n);

function build(root) {
  const sets = [];
  const edges = []; // позиция → Map(следваща позиция → брой начини)
  const looks = [];

  const scaled = (map, k) => (k ? new Map([...map].map(([p, n]) => [p, cap(n * k)])) : new Map());
  const add = (into, map) => { for (const [p, n] of map) into.set(p, cap((into.get(p) || 0) + n)); };
  const connect = (last, first) => {
    for (const [p, n] of last) for (const [q, m] of first) edges[p].set(q, cap((edges[p].get(q) || 0) + n * m));
  };

  const nothing = () => ({ empty: 1, first: new Map(), last: new Map() });

  function sequence(a, b) {
    connect(a.last, b.first);
    const first = new Map(a.first);
    add(first, scaled(b.first, a.empty));
    const last = new Map(b.last);
    add(last, scaled(a.last, b.empty));
    return { empty: cap(a.empty * b.empty), first, last };
  }

  // Празна итерация се отхвърля от двигателя (ECMA-262, RepeatMatcher), затова „нищо“ е точно един начин.
  const optional = (part) => ({ ...part, empty: 1 });

  function repeat({ min, max, body }) {
    if (max === 0) return nothing();
    const star = () => {
      const part = walk(body);
      connect(part.last, part.first);
      return optional(part);
    };
    // Над тавана броят копия вече не е защита: точно `(\d|\w){28}` няма цикъл, а пробва 2^28 пътя → брои се за безкрайно.
    const wide = max === Infinity || max > MAX_VARIANTS || (max > 1 && variants({ kind: "rep", min, max, body }) > MAX_VARIANTS);
    // Задължителна итерация МОЖЕ да е празна (отхвърлят се само тези над минимума), затова `(a?){28}` пробва
    // всяко подмножество от повторенията, макар да няма цикъл.
    if (min > 1 && min * Math.max(2, variants(body)) > MAX_VARIANTS && canBeEmpty(body)) throw new TooComplex();
    let out = nothing();
    for (let k = 0; k < Math.min(min, wide && max !== Infinity ? 1 : MAX_COPIES); k++) out = sequence(out, walk(body));
    if (wide) return sequence(out, star());
    let tail = nothing();
    for (let k = min; k < max; k++) tail = optional(sequence(walk(body), tail));
    return sequence(out, tail);
  }

  function walk(node) {
    if (node.kind === "empty") return nothing();
    if (node.kind === "look") { looks.push(node.body); return nothing(); }
    if (node.kind === "rep") return repeat(node);
    if (node.kind === "cat") return node.items.reduce((acc, item) => sequence(acc, walk(item)), nothing());
    if (node.kind === "alt") {
      const out = { empty: 0, first: new Map(), last: new Map() };
      for (const part of node.items.map(walk)) {
        out.empty = cap(out.empty + part.empty);
        add(out.first, part.first);
        add(out.last, part.last);
      }
      return out;
    }
    if (sets.length >= MAX_POSITIONS) throw new TooComplex();
    const p = sets.push(node.set) - 1;
    edges.push(new Map());
    return { empty: 0, first: new Map([[p, 1]]), last: new Map([[p, 1]]) };
  }

  walk(root);
  return { sets, edges, looks };
}

/**
 * Силно свързаните компоненти (Тарджан): връх → номер на компонентата. Върховете в една се достигат
 * взаимно, тоест лежат на общ цикъл.
 */
function components(roots, next) {
  const order = new Map();
  const low = new Map();
  const component = new Map();
  const open = [];
  let count = 0;
  for (const root of roots) {
    if (order.has(root)) continue;
    const path = [];
    const enter = (v) => {
      order.set(v, order.size);
      low.set(v, order.get(v));
      open.push(v);
      path.push([v, next(v)[Symbol.iterator]()]);
    };
    enter(root);
    while (path.length) {
      const [v, targets] = path[path.length - 1];
      const { value: w, done } = targets.next();
      if (!done) {
        if (!order.has(w)) enter(w);
        else if (!component.has(w)) low.set(v, Math.min(low.get(v), order.get(w)));
        continue;
      }
      path.pop();
      if (path.length) {
        const parent = path[path.length - 1][0];
        low.set(parent, Math.min(low.get(parent), low.get(v)));
      }
      if (low.get(v) !== order.get(v)) continue;
      for (let w2; w2 !== v;) component.set((w2 = open.pop()), count);
      count++;
    }
  }
  return component;
}

/** Има ли позиция, до която се връщаме с един и същ текст по два различни пътя. */
function ambiguousLoop({ sets, edges }) {
  const n = sets.length;
  let steps = 0;
  const loop = components(edges.keys(), (p) => edges[p].keys());
  const inLoop = (p, q) => loop.get(p) === loop.get(q);

  for (let p = 0; p < n; p++) for (const [q, ways] of edges[p]) if (ways > 1 && inLoop(p, q)) return true;

  // Двойка (a, b) = две позиции, до които води един и същ текст; (p, p) = пътищата са заедно. Двойка с
  // a ≠ b в компонентата на някоя (p, p) значи: разделят се и пак се събират.
  const id = (a, b) => (a < b ? a * n + b : b * n + a);
  const pairs = components(edges.map((_, p) => id(p, p)), (v) => {
    const [a, b] = [Math.floor(v / n), v % n];
    const out = [];
    for (const x of edges[a].keys()) {
      if (!inLoop(a, x)) continue;
      for (const y of edges[b].keys()) {
        if (++steps > MAX_STEPS) throw new TooComplex();
        if (inLoop(b, y) && meet(sets[x], sets[y])) out.push(id(x, y));
      }
    }
    return out;
  });
  const together = new Set(edges.map((_, p) => pairs.get(id(p, p))));
  for (const [v, c] of pairs) if (v % (n + 1) !== 0 && together.has(c)) return true;
  return false;
}

/** Може ли проверката да отнеме експоненциално време. Твърде сложен за анализ шаблон също се отказва. */
export function canExplode(pattern) {
  try {
    const queue = [parse(pattern)];
    while (queue.length) {
      const automaton = build(queue.pop());
      if (ambiguousLoop(automaton)) return true;
      queue.push(...automaton.looks);
    }
    return false;
  } catch {
    return true;
  }
}

/** @returns {null | "INVALID_REGEX" | "UNSAFE_REGEX"} */
export function regexProblem(pattern) {
  if (!pattern) return null;
  try {
    new RegExp(pattern); // само компилиране — не се изпълнява тук
  } catch {
    return "INVALID_REGEX";
  }
  return canExplode(pattern) ? "UNSAFE_REGEX" : null;
}
