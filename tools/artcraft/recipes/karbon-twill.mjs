#!/usr/bin/env node
// karbon-twill.mjs — карбон twill 2×2 като PBR материал през MaterialCraft: безшевна карта на релефа (наша),
// нормали от релефа, цвят през градиентна карта (линеен — тъмен), лаков гланц, рендер на сфера и 6 карти за
// Blender (basecolor, normal, roughness, metallic, height, ambientocclusion). Проверено на живо на 29.11.
//
//   node tools/artcraft/recipes/karbon-twill.mjs --size 1024 --cells 16 --out karbon [--cwd ПАПКА]
//   → karbon.png (рендер 1200×1200), karbon-maps/Karbon_*.png, karbon.sbs
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deflateSync, crc32 } from "node:zlib";
import { runCraft, checkDirs, CraftError, WORK_BASE } from "../craft.mjs";
import { isMain } from "../../lib/is-main.mjs";

/** Височина 0..1 в точка (x, y) на плочка N px с C×C снопа; периодична по N (безшевна). */
export function weaveHeight(x, y, N = 1024, C = 16) {
  const cell = N / C;
  const xm = ((x % N) + N) % N;
  const ym = ((y % N) + N) % N;
  const i = Math.floor(xm / cell);
  const j = Math.floor(ym / cell);
  const u = (xm % cell) / cell;
  const v = (ym % cell) / cell;
  const horiz = (i + j) % 4 < 2; // диагонален twill 2×2
  const across = horiz ? v : u;
  const along = horiz ? u : v;
  let h = Math.sin(Math.PI * across) ** 0.6; // напречният профил на снопа
  h *= 0.82 + 0.18 * Math.cos(Math.PI * (along * 2 - 1)) ** 2;
  h += 0.035 * Math.sin(2 * Math.PI * across * 14); // нишките в снопа
  return Math.max(0, Math.min(1, 0.08 + 0.9 * h));
}

/** 16-битов сив PNG с релефа (без зависимости). C трябва да е кратно на 4 — иначе twill-ът не се затваря. */
export function weavePng(N = 1024, C = 16) {
  if (C % 4 !== 0 || N % C !== 0) throw new CraftError(`cells=${C} трябва да е кратно на 4 и да дели size=${N}`);
  const row = N * 2 + 1;
  const raw = Buffer.alloc(row * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) raw.writeUInt16BE(Math.round(weaveHeight(x, y, N, C) * 65535), y * row + 1 + x * 2);
  const chunk = (t, d) => {
    const l = Buffer.alloc(4);
    l.writeUInt32BE(d.length);
    const td = Buffer.concat([Buffer.from(t), d]);
    const c = Buffer.alloc(4);
    c.writeUInt32BE(crc32(td));
    return Buffer.concat([l, td, c]);
  };
  const ih = Buffer.alloc(13);
  ih.writeUInt32BE(N, 0);
  ih.writeUInt32BE(N, 4);
  ih[8] = 16;
  ih[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

/** Стъпките на MaterialCraft batch върху шаблона pbr (възли 1–12) с картината като възел bitmapNode. */
export function karbonSteps({ bitmapNode = 13, sbs = "karbon.sbs" } = {}) {
  const key = (pos, c) => ({ color: [...c, 1], midpoint: 0.5, pos });
  return {
    open: sbs,
    steps: [
      { id: "graph.node.add", params: { def: "normal", at: [-150, 120], connectFrom: { node: bitmapNode }, params: { intensity: 6 }, label: "Нормали от релефа" } },
      { id: "graph.node.add", params: { def: "gradient_map", at: [-150, -120], connectFrom: { node: bitmapNode }, label: "Карбонов цвят",
        params: { gradient: { t: "gradient", v: { keys: [key(0, [0.0015, 0.0016, 0.002]), key(0.55, [0.006, 0.0065, 0.008]), key(1, [0.03, 0.032, 0.038])] } } } } },
      { id: "graph.connect", params: { from: bitmapNode + 1, to: 4 } }, // нормали → изход normal
      { id: "graph.connect", params: { from: bitmapNode + 2, to: 2 } }, // цвят → изход basecolor
      { id: "graph.node.param", params: { id: 5, param: "color", value: { t: "color", v: [0.12, 0.12, 0.12, 1] } } }, // грапавост: лак
    ],
    save: sbs,
  };
}

/** Целият материал през нашия вход. Връща {code, stdout, stderr}; при първата грешка спира. */
export function buildKarbon({ size = 1024, cells = 16, out = "karbon", cwd = WORK_BASE, roots = [cwd], workBase = WORK_BASE } = {}) {
  const opts = { roots, cwd, workBase };
  // Прегледът на #523: проверка на името и папката ПРЕДИ първия запис (преди това writeFileSync вървеше преди
  // checkDirs — „--out ../x“ пишеше навън, а на прясна машина липсващата папка даваше ENOENT).
  if (!/^[\w-]+$/.test(out)) throw new CraftError(`--out „${out}“ трябва да е име без път (букви, цифри, - и _)`);
  checkDirs({ cwd, roots, workBase });
  mkdirSync(cwd, { recursive: true });
  const sbs = `${out}.sbs`;
  writeFileSync(join(cwd, `${out}-weave.png`), weavePng(size, cells));
  writeFileSync(join(cwd, `${out}-steps.json`), JSON.stringify(karbonSteps({ sbs })));
  const runs = [
    ["new", "pbr", sbs, "--name", "Karbon", "--size", String(size)],
    ["run", sbs, "file.importBitmap", JSON.stringify({ path: `${out}-weave.png`, name: "weave" }), "-o", sbs],
    ["run", sbs, "graph.resource.add", JSON.stringify({ resource: "weave", at: [-400, 0] }), "-o", sbs],
    ["batch", `${out}-steps.json`],
    ["render", sbs, `${out}.png`, "--size", "1200x1200", "--scene", "sphere", "--full"],
    ["export", sbs, `${out}-maps`, "--format", "png"],
  ];
  let all = { code: 0, stdout: "", stderr: "" };
  for (const a of runs) {
    const r = runCraft("materialcraft", a, opts);
    all = { code: r.code, stdout: all.stdout + r.stdout, stderr: all.stderr + r.stderr };
    if (r.code !== 0) break;
  }
  return all;
}

if (isMain(import.meta.url)) {
  const arg = (k, d) => {
    const i = process.argv.indexOf(`--${k}`);
    return i > 0 ? process.argv[i + 1] : d;
  };
  try {
    const cwd = arg("cwd", WORK_BASE);
    const r = buildKarbon({ size: Number(arg("size", 1024)), cells: Number(arg("cells", 16)), out: arg("out", "karbon"), cwd, roots: [cwd] });
    process.stderr.write(r.stderr);
    console.log(r.code === 0 ? `✓ ${arg("out", "karbon")}.png и ${arg("out", "karbon")}-maps/ в ${cwd}` : `✗ изход ${r.code}`);
    process.exitCode = r.code;
  } catch (e) {
    if (!(e instanceof CraftError)) throw e;
    console.error(`✗ ${e.message}`);
    process.exitCode = 2;
  }
}
