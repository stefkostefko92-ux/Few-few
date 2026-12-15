import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  activeSeason,
  festiveGreeting,
  inChristmasWindow,
  parseSeasonMode,
} from "@/lib/season-core";

// Празничната украса (15.12.2026): включва се сама от 1 декември до 7 януари
// (Ивановден) по софийско време и сама изчезва след празниците — без деплой.
// Админът може да я включи или изключи изрично (/admin/nastroyki).

const utc = (iso: string) => new Date(iso);

test("прозорецът е 1 декември – 7 януари по софийско време (UTC+2 зимно)", () => {
  // 1 декември 00:00 в София = 30 ноември 22:00 UTC.
  assert.equal(inChristmasWindow(utc("2026-11-30T21:59:59Z")), false);
  assert.equal(inChristmasWindow(utc("2026-11-30T22:00:00Z")), true);
  assert.equal(inChristmasWindow(utc("2026-12-15T12:00:00Z")), true);
  assert.equal(inChristmasWindow(utc("2026-12-31T23:30:00Z")), true);
  // 7 януари 23:59 в София = 21:59 UTC; 8 януари 00:00 = 22:00 UTC.
  assert.equal(inChristmasWindow(utc("2027-01-07T21:59:59Z")), true);
  assert.equal(inChristmasWindow(utc("2027-01-07T22:00:00Z")), false);
  assert.equal(inChristmasWindow(utc("2027-07-01T09:00:00Z")), false);
});

test("„Автоматично“ следва прозореца, „Включена“ и „Изключена“ го надделяват", () => {
  const inside = utc("2026-12-20T10:00:00Z");
  const outside = utc("2027-03-01T10:00:00Z");
  assert.equal(activeSeason(inside, "auto"), "christmas");
  assert.equal(activeSeason(outside, "auto"), null);
  assert.equal(activeSeason(outside, "on"), "christmas");
  assert.equal(activeSeason(inside, "off"), null);
});

test("непозната стойност на настройката се чете като „Автоматично“", () => {
  assert.equal(parseSeasonMode("on"), "on");
  assert.equal(parseSeasonMode(" OFF "), "off");
  assert.equal(parseSeasonMode("auto"), "auto");
  for (const v of [null, undefined, "", "yes", "1", 42, "включена"]) {
    assert.equal(parseSeasonMode(v), "auto", String(v));
  }
});

test("поздравът следва дните на празниците и сочи правилната година", () => {
  assert.equal(festiveGreeting(utc("2026-12-01T08:00:00Z")), "Весела Коледа и честита Нова 2027 година!");
  assert.equal(festiveGreeting(utc("2026-12-25T21:00:00Z")), "Весела Коледа и честита Нова 2027 година!");
  // 25 декември 22:00 UTC = 26 декември в София.
  assert.equal(festiveGreeting(utc("2026-12-25T22:00:00Z")), "Весели празници и честита Нова 2027 година!");
  assert.equal(festiveGreeting(utc("2026-12-31T21:59:00Z")), "Весели празници и честита Нова 2027 година!");
  // Новогодишната нощ в София (31.12 22:00 UTC = 1 януари 00:00).
  assert.equal(festiveGreeting(utc("2026-12-31T22:00:00Z")), "Честита Нова 2027 година!");
  assert.equal(festiveGreeting(utc("2027-01-07T12:00:00Z")), "Честита Нова 2027 година!");
  // Включена ръчно извън сезона — общо пожелание, без грешна година.
  assert.equal(festiveGreeting(utc("2027-07-01T12:00:00Z")), "Весели празници!");
});

const root = join(__dirname, "..", "..", "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

test("сезонът се решава при всяка заявка — не се „изпича“ при билда", () => {
  // Без connection() статичните страници щяха да запазят украсата от деня на
  // билда (и след 7 януари), докато не дойде следващ деплой.
  const layout = read("src/app/layout.tsx");
  assert.match(layout, /import \{ connection \} from "next\/server"/);
  assert.match(layout, /await connection\(\)/);
  assert.match(layout, /data-season=/);
});

test("украсата е без SVG и пази достъпността (правило на собственика + motion-a11y)", () => {
  for (const f of ["src/components/festive/Snowfall.tsx", "src/components/festive/FestiveLights.tsx", "src/components/festive/FestiveFooter.tsx", "src/components/festive/FestiveHero.tsx"]) {
    assert.doesNotMatch(read(f), /<svg|\.svg["']/, `${f} съдържа SVG`);
  }
  const css = read("src/app/globals.css");
  // Без движение при „по-малко движение“, без украса при висок контраст и печат.
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[^{]*\{[^}]*\.xmas-/);
  assert.match(css, /html\.hc \.xmas-deco/);
  assert.match(css, /@media print[^{]*\{[^}]*\.xmas-deco/);
  // Снегът не тръгва при „по-малко движение“ (проверка преди старта).
  assert.match(read("src/components/festive/Snowfall.tsx"), /prefers-reduced-motion: reduce/);
});

test("движението по празниците може да се спре от самата страница (WCAG 2.2.2)", () => {
  // Безкрайното блещукане и снегът траят над 5 s — затова „Без движение“ в
  // лентата за четене: клас `still` на <html>, запомнен и приложен преди
  // първото рисуване; спира и CSS анимацията, и снега.
  const bar = read("src/components/AccessibilityBar.tsx");
  assert.match(bar, /a11y-still/);
  assert.match(bar, /Без движение/);
  assert.match(read("src/app/layout.tsx"), /a11y-still'\)==='1'\)document\.documentElement\.classList\.add\('still'\)/);
  assert.match(read("src/app/globals.css"), /html\.still \.xmas-lights::before/);
  assert.match(read("src/components/festive/Snowfall.tsx"), /classList\.contains\("still"\)/);
});
