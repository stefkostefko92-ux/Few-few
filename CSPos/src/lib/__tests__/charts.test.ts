import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { columnAt, columnGeometry, niceStep } from "../charts-geometry";

// Графиките са <canvas>, никога SVG (правилото на собственика, 04.11.2026). Геометрията е чиста
// функция — едно място за мащаба, стълбовете и зоните за посочване; компонентът само рисува.

const DATA = [
  { key: "a", label: "Пон", short: "П", value: 1200 },
  { key: "b", label: "Вт", short: "В", value: 4800 },
  { key: "c", label: "Ср", short: "С", value: 0 },
  { key: "d", label: "Чет", short: "Ч", value: 3000 },
];
const axis = (v: number) => `${v / 100} €`;

test("niceStep дава „кръгли“ стъпки (1, 2, 2.5, 5 × 10ⁿ)", () => {
  assert.equal(niceStep(4800, 4), 2000);
  assert.equal(niceStep(100, 4), 25);
  assert.equal(niceStep(9, 4), 2.5);
});

test("скалата покрива максимума; стълб ≤ 24 px; най-високият е отбелязан", () => {
  const g = columnGeometry(DATA, 640, 220, axis);
  assert.ok(g.ticks.at(-1)! >= 4800, "горната черта е над максимума");
  assert.equal(g.ticks[0], 0);
  assert.ok(g.barW <= 24 && g.barW >= 2);
  assert.equal(g.peak, 1);
  assert.equal(g.y(0), g.base, "нулата е на основата");
  assert.ok(g.y(4800) >= g.m.top && g.y(4800) < g.base);
});

test("columnAt: x в зоната на стълба → индексът му; извън графиката → null", () => {
  const g = columnGeometry(DATA, 640, 220, axis);
  for (let i = 0; i < DATA.length; i++) {
    const x = g.m.left + g.band * i + g.band / 2;
    assert.equal(columnAt(x, g, DATA.length), i);
  }
  assert.equal(columnAt(g.m.left - 5, g, DATA.length), null);
  assert.equal(columnAt(g.m.left + g.innerW + 5, g, DATA.length), null);
});

test("празни данни: скалата е 0…стъпка, без деление на нула", () => {
  const g = columnGeometry([], 640, 220, axis);
  assert.equal(g.max, 0);
  assert.ok(Number.isFinite(g.y(0)));
});

test("компонентът рисува на <canvas> — без SVG", () => {
  const src = readFileSync(join(__dirname, "..", "..", "components", "charts.tsx"), "utf8");
  assert.doesNotMatch(src, /<svg|<path\b|<rect\b|<line\b/);
  assert.match(src, /<canvas/);
});
