#!/usr/bin/env node
// korpus-chertezh.mjs — технически чертеж на долен корпус (изглед отпред + разрез отстрани) през CADCraft.
// Проверената рецепта от демото на 29.11, параметризирана: размери, панти Ø35, отвори Ø5 по система 32,
// 7 размерни линии, 5 слоя, български надписи. Пуска се САМО през нашия вход (runCraft → checkArgs).
//
//   node tools/artcraft/recipes/korpus-chertezh.mjs --w 600 --h 720 --d 560 --out korpus [--cwd ПАПКА]
//   → korpus.dxf (AutoCAD/CNC), korpus.png (2400×1600), korpus.pdf (вектор)
import { runCraft, CraftError, WORK_BASE } from "../craft.mjs";
import { isMain } from "../../lib/is-main.mjs";

/** Редовете отвори Ø5 (y, мм): през 32 мм, на 64 мм над дъното, до 42 мм под тавана. */
export function holeRows({ h, board = 18, legs = 100 }) {
  const bottom = legs + board;
  const top = legs + h - board;
  const rows = [];
  for (let y = bottom + 64; y <= top - 42; y += 32) rows.push(y);
  return rows;
}

/** argv за `cadcraft-cli run --metric …`: двойки "--cmd", "име {json}". */
export function korpusArgs({ w = 600, h = 720, d = 560, legs = 100, board = 18, back = 3, title } = {}) {
  for (const [k, v, lo, hi] of [["w", w, 150, 1200], ["h", h, 300, 2400], ["d", d, 250, 800]])
    if (!Number.isFinite(v) || v < lo || v > hi) throw new CraftError(`размер ${k}=${v} е извън ${lo}…${hi} мм`);
  const a = [];
  const cmd = (id, p = {}) => a.push("--cmd", `${id} ${JSON.stringify(p)}`);
  const L = (name) => cmd("layer.current", { name });
  const y0 = legs;
  const y1 = legs + h;
  const sx = w + 200; // разрезът отстрани
  cmd("units", { lunits: 2, luprec: 0, insunits: 4 });
  for (const [name, color] of [["KORPUS", 7], ["VRATA", 4], ["PROBIVANE", 1], ["RAZMERI", 3], ["TEKST", 2]]) cmd("layer.new", { name, color });
  cmd("style", { name: "BG", font: "DejaVu Sans", current: true });
  // Изглед отпред: корпус, крачета, врата с фуга 2 мм, дръжка, панти Ø35 на 100 мм от ръбовете.
  L("KORPUS");
  cmd("rectang", { p1: [0, y0], p2: [w, y1] });
  cmd("rectang", { p1: [40, 0], p2: [80, legs] });
  cmd("rectang", { p1: [w - 80, 0], p2: [w - 40, legs] });
  L("VRATA");
  cmd("rectang", { p1: [2, y0 + 2], p2: [w - 2, y1 - 2] });
  cmd("rectang", { p1: [w / 2 - 60, y1 - 60], p2: [w / 2 + 60, y1 - 46], fillet: 6 });
  L("PROBIVANE");
  for (const y of [y0 + 102, y1 - 102]) cmd("circle", { center: [24.5, y], diameter: 35 });
  // Разрез отстрани: дъно, таван, гръб, рафт (щрихован), крачета, отвори по система 32.
  L("KORPUS");
  cmd("rectang", { p1: [sx, y0], p2: [sx + d, y1] });
  cmd("line", { points: [[sx, y0 + board], [sx + d - back, y0 + board]] });
  cmd("line", { points: [[sx, y1 - board], [sx + d - back, y1 - board]] });
  cmd("line", { points: [[sx + d - back, y0 + board], [sx + d - back, y1 - board]] });
  const shelf = Math.round((y0 + y1) / 2 / 32) * 32 - 9;
  cmd("rectang", { p1: [sx + 20, shelf], p2: [sx + d - back - 20, shelf + board] });
  cmd("hatch", { points: [[sx + d / 2, shelf + board / 2]], pattern: "ANSI31", scale: 4 });
  cmd("rectang", { p1: [sx + 40, 0], p2: [sx + 80, legs] });
  cmd("rectang", { p1: [sx + d - 80, 0], p2: [sx + d - 40, legs] });
  L("PROBIVANE");
  for (const y of holeRows({ h, board, legs })) for (const x of [sx + 37, sx + d - back - 37]) cmd("circle", { center: [x, y], radius: 2.5 });
  // Размери.
  L("RAZMERI");
  cmd("dimstyle.overrides", { DIMTXT: 26, DIMASZ: 18, DIMEXO: 6, DIMEXE: 12, DIMGAP: 6, DIMDEC: 0 });
  cmd("dimlinear", { p1: [0, y0], p2: [w, y0], at: [w / 2, -70] });
  cmd("dimlinear", { p1: [0, y0], p2: [0, y1], at: [-90, (y0 + y1) / 2] });
  cmd("dimlinear", { p1: [0, 0], p2: [0, y1], at: [-190, y1 / 2] });
  cmd("dimlinear", { p1: [sx, y1], p2: [sx + d, y1], at: [sx + d / 2, y1 + 80] });
  cmd("dimlinear", { p1: [sx, holeRows({ h, board, legs })[0]], p2: [sx + 37, holeRows({ h, board, legs })[0]], at: [sx + 18, 40] });
  cmd("dimlinear", { p1: [sx + d, y0 + board], p2: [sx + d, shelf], at: [sx + d + 90, (y0 + shelf) / 2] });
  cmd("dimlinear", { p1: [sx + d, y0], p2: [sx + d, y1], at: [sx + d + 180, (y0 + y1) / 2] });
  // Надписи.
  L("TEKST");
  cmd("text", { at: [0, y1 + 260], text: title ?? `Korpora · долен шкаф ${w} × ${h} × ${d}`, height: 44 });
  cmd("text", { at: [0, y1 + 200], text: `ПДЧ ${board} мм · гръб HDF ${back} мм · отвори Ø5 по система 32 · панти Ø35`, height: 24 });
  cmd("text", { at: [0, -170], text: "ИЗГЛЕД ОТПРЕД", height: 26 });
  cmd("text", { at: [sx, -170], text: "РАЗРЕЗ ОТСТРАНИ", height: 26 });
  cmd("zoom", { mode: "extents" });
  return a;
}

/** Чертежът през нашия вход: DXF + PNG, после векторен PDF. Връща {code, stdout, stderr}. */
export function buildKorpus({ out = "korpus", cwd = WORK_BASE, roots = [cwd], workBase = WORK_BASE, ...size } = {}) {
  const opts = { roots, cwd, workBase };
  const r1 = runCraft("cadcraft", ["run", "--metric", ...korpusArgs(size), "--save", `${out}.dxf`, "--export", `${out}.png`], opts);
  if (r1.code !== 0) return r1;
  const r2 = runCraft("cadcraft", ["convert", `${out}.dxf`, `${out}.pdf`], opts);
  return { code: r2.code, stdout: r1.stdout + r2.stdout, stderr: r1.stderr + r2.stderr };
}

if (isMain(import.meta.url)) {
  const arg = (k, d) => {
    const i = process.argv.indexOf(`--${k}`);
    return i > 0 ? process.argv[i + 1] : d;
  };
  try {
    const cwd = arg("cwd", WORK_BASE);
    const r = buildKorpus({ w: Number(arg("w", 600)), h: Number(arg("h", 720)), d: Number(arg("d", 560)), out: arg("out", "korpus"), cwd, roots: [cwd] });
    process.stdout.write(r.stdout.split("\n").filter((l) => /^wrote/.test(l)).join("\n") + "\n");
    process.stderr.write(r.stderr);
    process.exitCode = r.code;
  } catch (e) {
    if (!(e instanceof CraftError)) throw e;
    console.error(`✗ ${e.message}`);
    process.exitCode = 2;
  }
}
