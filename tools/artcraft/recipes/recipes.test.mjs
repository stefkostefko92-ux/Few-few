// recipes.test.mjs — проверените рецепти от демото на 29.11 като код: чертеж на корпус (CADCraft) и карбон
// twill (MaterialCraft). Аргументите минават нашия вход (checkArgs); интеграцията — само с двоичните файлове.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, existsSync, statSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkArgs, findBinary, CraftError } from "../craft.mjs";
import { korpusArgs, holeRows, buildKorpus } from "./korpus-chertezh.mjs";
import { weaveHeight, weavePng, karbonSteps, buildKarbon } from "./karbon-twill.mjs";

const work = mkdtempSync(join(tmpdir(), "artcraft-rec-"));
after(() => rmSync(work, { recursive: true, force: true }));
const ctx = { roots: [work], cwd: work, platform: process.platform };

test("корпус: размери, отвори по система 32 и надписи — минават нашия вход", () => {
  const a = korpusArgs({ w: 600, h: 720, d: 560 });
  const cmds = a.filter((_, i) => i % 2 === 1);
  assert.equal(cmds.filter((c) => c.startsWith("dimlinear ")).length, 7);
  assert.ok(cmds.some((c) => c.includes("600 × 720 × 560")));
  assert.ok(!cmds.some((c) => /^(lisp|script|appload) /.test(c)), "без код");
  checkArgs("cadcraft", ["run", "--metric", ...a, "--save", "k.dxf", "--export", "k.png"], ctx);
  // Отворите Ø5 стъпват на 32 мм и стоят между дъното и тавана.
  const rows = holeRows({ h: 720, board: 18, legs: 100 });
  assert.ok(rows.length >= 15);
  for (let i = 1; i < rows.length; i++) assert.equal(rows[i] - rows[i - 1], 32);
  assert.ok(rows[0] > 118 && rows.at(-1) < 802);
  assert.throws(() => korpusArgs({ w: 50, h: 720, d: 560 }), /размер/);
});

test("карбон twill: безшевна плочка (периодична по x и y), 16-битов сив PNG, стъпки без $N", () => {
  for (const [x, y] of [[0, 0], [13, 7], [200, 511]]) {
    assert.ok(Math.abs(weaveHeight(x, y, 512, 8) - weaveHeight(x + 512, y, 512, 8)) < 1e-9);
    assert.ok(Math.abs(weaveHeight(x, y, 512, 8) - weaveHeight(x, y + 512, 512, 8)) < 1e-9);
  }
  const png = weavePng(256, 8);
  assert.deepEqual([...png.subarray(1, 4)], [0x50, 0x4e, 0x47]);
  assert.equal(png.readUInt32BE(16), 256);
  assert.equal(png[24], 16, "битова дълбочина");
  assert.throws(() => weavePng(256, 6), /кратно на 4/);
  const s = karbonSteps({ bitmapNode: 13 });
  assert.equal(s.open, "karbon.sbs");
  assert.ok(!JSON.stringify(s).includes("$"));
});

test("прегледът на #523: buildKarbon проверява папката и името ПРЕДИ да запише нещо", () => {
  // --out с път и --cwd извън корените → CraftError, без файл навън (преди записът беше преди checkDirs).
  for (const out of ["../esc", "a/b", ".."])
    assert.throws(() => buildKarbon({ size: 64, cells: 8, out, cwd: work, roots: [work], workBase: work }), CraftError, out);
  const outside = mkdtempSync(join(tmpdir(), "artcraft-out-"));
  try {
    assert.throws(() => buildKarbon({ size: 64, cells: 8, out: "k", cwd: outside, roots: [outside], workBase: work }), CraftError);
    assert.equal(existsSync(join(outside, "k-weave.png")), false, "нищо не е записано извън работната база");
  } finally {
    rmSync(outside, { recursive: true, force: true });
  }
});

const hasCad = Boolean(findBinary("cadcraft"));
test("интеграция: buildKorpus пише DXF, PNG и PDF", { skip: !hasCad && "cadcraft-cli не е инсталиран" }, () => {
  const r = buildKorpus({ w: 450, h: 720, d: 560, out: "k450", cwd: work, roots: [work], workBase: work });
  assert.equal(r.code, 0, r.stderr);
  for (const ext of ["dxf", "png", "pdf"]) assert.ok(statSync(join(work, `k450.${ext}`)).size > 1000, ext);
  assert.match(readFileSync(join(work, "k450.dxf"), "latin1"), /DIMENSION/);
});

const hasMat = Boolean(findBinary("materialcraft"));
test("интеграция: buildKarbon пише рендер и 6 PBR карти", { skip: !hasMat && "materialcraft-cli не е инсталиран" }, () => {
  // Папка, която още я няма (прясна машина) — рецептата я създава, не пада с ENOENT (прегледът на #523).
  const nova = join(work, "nova");
  const r = buildKarbon({ size: 512, cells: 8, out: "karbon", cwd: nova, roots: [nova], workBase: work });
  assert.equal(r.code, 0, r.stderr);
  assert.ok(existsSync(join(nova, "karbon.png")));
  for (const m of ["basecolor", "normal", "roughness", "metallic", "height", "ambientocclusion"])
    assert.ok(existsSync(join(nova, "karbon-maps", `Karbon_${m}.png`)), m);
});
