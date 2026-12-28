// Преходите между две картини (gl-transitions, подбрани, MIT) и нашият рендерер tools/video/prehod.mjs.
// Договорът на всеки преход: при progress 0 се вижда първата картина, при 1 — втората, по средата — друго.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, existsSync, symlinkSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { launchChromium } from "../lib/browser.mjs";
import { DIR, listTransitions, parseParams, openStage } from "./prehod.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const names = listTransitions();

test("всеки преход носи автор и лиценз MIT; без файлове с чужд първоизточник и без мигащи", () => {
  assert.ok(names.length >= 12, `преходи: ${names.length}`);
  assert.ok(existsSync(join(DIR, "LICENSE")), "текстът на MIT върви с файловете");
  for (const n of names) {
    const src = readFileSync(join(DIR, `${n}.glsl`), "utf8");
    assert.match(src, /^\/\/ License: MIT$/m, n);
    assert.match(src, /^\/\/ Author: \S/m, n);
    assert.doesNotMatch(src, /ported|forked|adapted|shadertoy|gist|codrops/i, `${n}: чужд първоизточник`);
    assert.doesNotMatch(n, /Lightning|Strobe|Flicker|TvStatic/, `${n}: мигане (WCAG 2.3.1)`);
  }
});

test("параметрите по подразбиране се четат от коментара и никой uniform не остава без стойност", () => {
  assert.deepEqual(parseParams("uniform float a; // = 0.25\nuniform vec4 c; // = vec4(0.0, 0.0, 0.0, 1.0)\nuniform ivec2 s; // = ivec2(4)\nuniform bool b; // = true\nuniform float d; // = 0.4 ; // бележка, 0.9 е по-силно\n"), [
    { name: "a", type: "float", value: [0.25] },
    { name: "c", type: "vec4", value: [0, 0, 0, 1] },
    { name: "s", type: "ivec2", value: [4, 4] },
    { name: "b", type: "bool", value: [1] },
    { name: "d", type: "float", value: [0.4] },
  ]);
  for (const n of names) {
    const src = readFileSync(join(DIR, `${n}.glsl`), "utf8");
    const declared = [...src.matchAll(/^\s*uniform\s+\w+\s+(\w+)/gm)].map((m) => m[1]);
    assert.deepEqual(parseParams(src).map((p) => p.name), declared, n);
  }
});

test("в Chromium: всеки преход започва с първата картина, свършва с втората и по средата е друго", async (t) => {
  const launched = await launchChromium().catch(() => null);
  if (!launched?.browser) return t.skip("няма Chromium");
  const { browser } = launched;
  try {
    const stage = await openStage(browser, { a: "#c81e1e", b: "#1e3ac8", width: 96, height: 54 });
    const far = (p, c) => p.filter((px) => Math.abs(px[0] - c[0]) + Math.abs(px[1] - c[1]) + Math.abs(px[2] - c[2]) > 24).length / p.length;
    const A = [200, 30, 30], B = [30, 58, 200];
    for (const n of names) {
      await stage.use(n);
      assert.ok(far(await stage.pixels(0), A) < 0.02, `${n}: при 0 не е първата картина`);
      assert.ok(far(await stage.pixels(1), B) < 0.02, `${n}: при 1 не е втората картина`);
      // не всеки преход е симетричен (SimpleZoom първо приближава — при едноцветна картина още не личи)
      let between = false;
      for (const p of [0.25, 0.5, 0.75]) { const mid = await stage.pixels(p); between ||= far(mid, A) > 0.05 && far(mid, B) > 0.05; }
      assert.ok(between, `${n}: по средата няма преход`);
    }
    assert.deepEqual(stage.errors, []);
  } finally {
    await browser.close();
  }
});

test("в Chromium: CircleOpen отваря кръг, не елипса, и на широк кадър", async (t) => {
  const launched = await launchChromium().catch(() => null);
  if (!launched?.browser) return t.skip("няма Chromium");
  const { browser } = launched;
  try {
    const stage = await openStage(browser, { a: "#c81e1e", b: "#1e3ac8", width: 96, height: 54 });
    await stage.use("CircleOpen");
    const px = await stage.pixels(0.3), blue = (x, y) => px[y * 96 + x][2] > px[y * 96 + x][0];
    const across = [...Array(96).keys()].filter((x) => blue(x, 27)).length;
    const down = [...Array(54).keys()].filter((y) => blue(48, y)).length;
    assert.ok(across > 8 && Math.abs(across - down) <= 3, `широчина ${across} px, височина ${down} px`);
  } finally {
    await browser.close();
  }
});

// Колко пъти яркостта на един пиксел обръща посоката си със стъпка ≥ 0,1 (WCAG 2.3.1: проблясък = две такива смени).
const reversals = (series) => {
  let dir = 0, ref = series[0], n = 0;
  for (const v of series) {
    if (dir >= 0 && v - ref >= 0.1) { n++; dir = -1; ref = v; }
    else if (dir <= 0 && ref - v >= 0.1) { n++; dir = 1; ref = v; }
    else if (dir === -1 ? v > ref : dir === 1 ? v < ref : false) ref = v;
  }
  return n;
};

test("броенето на смените хваща мигане и пропуска плавен преход", () => {
  assert.equal(reversals([0, 0.3, 0.6, 1]) <= 1, true);
  assert.equal(reversals([0, 1, 0, 1, 0, 1, 0, 1]), 7);
});

test("в Chromium: никой преход не мига — до 3 проблясъка в пиксел за целия преход", async (t) => {
  const launched = await launchChromium().catch(() => null);
  if (!launched?.browser) return t.skip("няма Chromium");
  const { browser } = launched;
  const lum = ([r, g, b]) => [r, g, b].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
  try {
    for (const [a, b] of [["#000000", "#ffffff"], ["#ffffff", "#000000"]]) {
      const stage = await openStage(browser, { a, b, width: 32, height: 18 });
      for (const n of names) {
        await stage.use(n);
        const frames = [];
        for (let i = 0; i < 60; i++) frames.push((await stage.pixels(i / 59)).map(lum));
        let worst = 0;
        for (let px = 0; px < frames[0].length; px++) worst = Math.max(worst, reversals(frames.map((f) => f[px])));
        assert.ok(worst <= 6, `${n} (${a}→${b}): ${worst} смени на яркостта`);
      }
    }
  } finally {
    await browser.close();
  }
});

test("в Chromium: прозрачна картина не дава прозрачни кадри и чужди цветове (лежи върху черно)", async (t) => {
  const launched = await launchChromium().catch(() => null);
  if (!launched?.browser) return t.skip("няма Chromium");
  const { browser } = launched;
  try {
    const page = await browser.newPage({ viewport: { width: 32, height: 18 } });
    const file = join(mkdtempSync(join(tmpdir(), "prehod-a-")), "logo.png");
    await page.setContent('<body style="margin:0"><div style="width:16px;height:18px;background:rgba(255,0,0,0.5)"></div>');
    await page.screenshot({ path: file, omitBackground: true });
    const stage = await openStage(browser, { a: file, b: "#00ff00", width: 32, height: 18 });
    await stage.use("Fade");
    const start = await stage.pixels(0);
    const row = 9 * 32;
    assert.ok(Math.abs(start[row + 4][0] - 128) <= 3 && start[row + 4][1] <= 3, `полупрозрачното: ${start[row + 4]}`);
    assert.deepEqual(start[row + 24], [0, 0, 0], "празното е черно");
    for (const p of [0, 0.5, 1]) {
      const alpha = await page.evaluate(async (url) => {
        const img = new Image(); img.src = url; await img.decode();
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
        const g = c.getContext("2d"); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let min = 255; for (let i = 3; i < d.length; i += 4) min = Math.min(min, d[i]);
        return min;
      }, `data:image/png;base64,${(await stage.png(p)).toString("base64")}`);
      assert.equal(alpha, 255, `прозрачен пиксел при ${p}`);
    }
    assert.deepEqual(stage.errors, []);
  } finally {
    await browser.close();
  }
});

test("командата: кадри в папка; непознато име, SVG вход и числа извън границите се отказват", async (t) => {
  const launched = await launchChromium().catch(() => null);
  if (!launched?.browser) return t.skip("няма Chromium");
  const page = await launched.browser.newPage({ viewport: { width: 64, height: 36 } });
  const tmp = mkdtempSync(join(tmpdir(), "prehod-"));
  for (const [file, color] of [["a.png", "linear-gradient(#c81e1e 50%, #ffffff 50%)"], ["b.png", "#1e3ac8"]]) {
    await page.setContent(`<body style="margin:0;height:36px;background:${color}">`);
    await page.screenshot({ path: join(tmp, file) });
  }
  await launched.browser.close();
  writeFileSync(join(tmp, "x.svg"), "<svg/>");
  const run = (...args) => spawnSync(process.execPath, [join(HERE, "prehod.mjs"), ...args], { encoding: "utf8" });
  const ok = run(join(tmp, "a.png"), join(tmp, "b.png"), "--name", names[0], "--seconds", "0.2", "--fps", "10", "--size", "64x36", "--out", join(tmp, "out"));
  assert.equal(ok.status, 0, ok.stderr);
  assert.deepEqual(readdirSync(join(tmp, "out")).sort(), ["f0000.png", "f0001.png"]);
  // отпечатаната команда не носи пътя на човека (копирана в shell, тя не бива да изпълни нищо друго)
  const line = ok.stdout.split("\n").find((l) => l.startsWith("ffmpeg "));
  assert.ok(line && !line.includes(tmp) && line.includes(" f%04d.png "), ok.stdout);
  // цветът: BT.709 и етикетът му, иначе ffmpeg смята по BT.601 и преходът сменя оттенъка спрямо съседните клипове
  assert.match(line, /scale=out_color_matrix=bt709:out_range=tv/);
  assert.match(line, /-color_primaries bt709 -color_trc bt709 -colorspace bt709/);
  if (spawnSync("ffmpeg", ["-version"]).status === 0) {
    const cut = spawnSync("ffmpeg", ["-v", "error", ...line.split(" ").slice(1)], { cwd: join(tmp, "out"), encoding: "utf8" });
    assert.equal(cut.status, 0, cut.stderr);
    const probe = spawnSync("ffprobe", ["-v", "error", "-show_entries", "stream=color_space,color_primaries,color_transfer", "-of", "csv=p=0", join(tmp, "out", "prehod.mp4")], { encoding: "utf8" });
    assert.equal(probe.stdout.trim(), "bt709,bt709,bt709");
    rmSync(join(tmp, "out", "prehod.mp4"));
  }
  // картината не е обърната: горе на първия кадър е горната половина на входа
  const check = await launchChromium();
  const view = await check.browser.newPage();
  const [top, bottom] = await view.evaluate(async (url) => {
    const img = new Image(); img.src = url; await img.decode();
    const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
    const g = c.getContext("2d"); g.drawImage(img, 0, 0);
    return [[...g.getImageData(32, 4, 1, 1).data], [...g.getImageData(32, 31, 1, 1).data]];
  }, `data:image/png;base64,${readFileSync(join(tmp, "out", "f0000.png")).toString("base64")}`);
  await check.browser.close();
  assert.ok(top[0] > 150 && top[1] < 90, `горе: ${top}`);
  assert.ok(bottom[1] > 200, `долу: ${bottom}`);
  for (const bad of [
    [join(tmp, "a.png"), join(tmp, "b.png"), "--name", "../Fade", "--out", join(tmp, "o2")],
    [join(tmp, "x.svg"), join(tmp, "b.png"), "--name", names[0], "--out", join(tmp, "o3")],
    [join(tmp, "a.png"), join(tmp, "b.png"), "--name", names[0], "--fps", "9000", "--out", join(tmp, "o4")],
    [join(tmp, "a.png"), join(tmp, "b.png"), "--name", names[0]],
    [join(tmp, "a.png"), join(tmp, "b.png"), "--name", names[0], "--size", "65x37", "--out", join(tmp, "o5")],
    [join(tmp, "a.png"), join(tmp, "b.png"), "--name", names[0], "--out", "--list"],
  ]) assert.equal(run(...bad).status, 2, bad.join(" "));
  // непразна папка (вкл. symlink с име на кадър) не се пипа — чуждият файл остава
  writeFileSync(join(tmp, "canary"), "CANARY");
  mkdirSync(join(tmp, "full"));
  symlinkSync(join(tmp, "canary"), join(tmp, "full", "f0000.png"));
  assert.equal(run(join(tmp, "a.png"), join(tmp, "b.png"), "--name", names[0], "--size", "64x36", "--out", join(tmp, "full")).status, 2);
  assert.equal(readFileSync(join(tmp, "canary"), "utf8"), "CANARY");
  // именуван канал като „картина“: отказ, не увисване
  if (process.platform !== "win32" && spawnSync("mkfifo", [join(tmp, "fifo.png")]).status === 0) {
    const f = spawnSync(process.execPath, [join(HERE, "prehod.mjs"), join(tmp, "fifo.png"), join(tmp, "b.png"), "--name", names[0], "--out", join(tmp, "o6")], { encoding: "utf8", timeout: 15_000 });
    assert.equal(f.status, 2, `${f.status} ${f.signal}`);
  }
});
