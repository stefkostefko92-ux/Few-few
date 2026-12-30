// tools/og.mjs — Open Graph изображения (BG/EN/IT), 1200×630 JPEG: споделен линк показва стаята на бизнеса с
// неговия сайт на екрана (рендерът от marketing/blender/ + превюто от tools/previews.mjs), а страниците на
// хъба — сградата. Долу вляво е логото. Проследени в git (~70 KB всяко).
// Пуска се след export.py на рендерите и след previews.mjs:
//
//   node tools/og.mjs            # всички езици и демота
//   node tools/og.mjs bg salon   # само едно
import { existsSync, mkdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { LANGS } from "../src/lib/html.mjs";
import { DEMOS } from "../src/demos/index.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUB = join(ROOT, "public"), V4 = join(PUB, "img", "v4");
const W = 1200, H = 630, TOP = 24;
// Мястото на екрана върху рендера на стаята — същите проценти като .scr в src/assets/site.css.
const SCR = { x: 0.26981, y: 0.1295, w: 0.46038, h: 0.42749 };
const argv = process.argv.slice(2);
const langs = argv.filter((a) => LANGS.includes(a)), ids = argv.filter((a) => DEMOS.some((d) => d.id === a));

const logo = await sharp(join(PUB, "logo.png")).resize({ height: 76 }).png().toBuffer();
const big = await sharp(join(PUB, "logo.png")).resize({ width: 500 }).png().toBuffer();
const bigH = (await sharp(big).metadata()).height;
// Затъмнение към долния ръб, за да се чете логото върху пода.
const fade = Buffer.alloc(W * H * 4);
for (let y = 0; y < H; y++) { const a = Math.round(235 * Math.min(1, Math.max(0, (y - H * 0.7) / (H * 0.26))) ** 1.4); for (let x = 0; x < W; x++) fade[(y * W + x) * 4 + 3] = a; }
const shade = { input: fade, raw: { width: W, height: H, channels: 4 }, top: 0, left: 0 };

let n = 0; const missing = [];
async function save(img, out) {
  await img.jpeg({ quality: 82, mozjpeg: true }).toFile(out);
  n++; console.log(`✓ ${out.slice(PUB.length + 1)} ${Math.round(statSync(out).size / 1024)} KB`);
}
for (const lang of langs.length ? langs : LANGS) {
  mkdirSync(join(PUB, "og", lang), { recursive: true });
  if (!ids.length) {
    const hero = await sharp(join(V4, `hero-${lang}-2000.webp`)).resize(W).extract({ left: 0, top: 22, width: W, height: H }).png().toBuffer();
    await save(sharp(hero).composite([{ input: big, left: 56, top: Math.round((H - bigH) / 2) }]), join(PUB, "og", lang, "home.jpg"));
  }
  for (const demo of DEMOS) {
    if (ids.length && !ids.includes(demo.id)) continue;
    const room = join(V4, `room-${demo.id}-1800.webp`), shot = join(PUB, "img", "previews", lang, `${demo.id}.webp`);
    if (!existsSync(room) || !existsSync(shot)) { missing.push(`${lang}/${demo.id}`); continue; }
    const base = sharp(room).resize(W), { width, height } = await sharp(room).metadata(), h = Math.round((height / width) * W);
    const screen = await sharp(shot).resize(Math.round(W * SCR.w), Math.round(h * SCR.h), { fit: "cover", position: "top" }).toBuffer();
    const full = await base.composite([{ input: screen, left: Math.round(W * SCR.x), top: Math.round(h * SCR.y), blend: "screen" }]).png().toBuffer();
    const cut = await sharp(full).extract({ left: 0, top: TOP, width: W, height: H }).png().toBuffer();
    await save(sharp(cut).composite([shade, { input: logo, left: 36, top: H - 76 - 22 }]), join(PUB, "og", lang, `${demo.id}.jpg`));
  }
}
console.log(`\n${n} OG изображения → public/og/`);
if (missing.length) { console.error(`✗ липсва рендер или превю: ${missing.join(", ")}`); process.exit(1); }
