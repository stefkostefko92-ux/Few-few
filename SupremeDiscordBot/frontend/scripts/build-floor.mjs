// frontend/scripts/build-floor.mjs — перспективният под на кокпита (собственикът, 28.11.2026).
//
// Растер, не WebGL и не SVG: лаймова решетка, която бяга към хоризонта, рисувана на
// canvas и записана като WebP. Основата е ЧЕРНА и непрозрачна, а избледняването е в
// яркостта на линиите, не в прозрачност: с прозрачност същата картинка тежеше 377 KB,
// така — 8 KB. В CSS слоят се смесва със `background-blend-mode: screen`, при което
// черното изчезва и остават само линиите.
//
// Таблото слага пода като неподвижен фонов слой на #main-content — той е скролерът,
// затова слоят стои на място, докато съдържанието се плъзга, и нищо не се прерисува
// кадър по кадър. Линиите гаснат към хоризонта и към страните — текстът остава четим.
//
// Втори файл — floor-mask.webp: същата решетка в БЯЛО и по-ярка. Кабината в „Табло“ го
// ползва като яркостна маска (mask-mode: luminance) върху лаймов цвят: там сцената е
// изолирана група и `screen` няма с какво да смеси черното (ревю на Дизайнера).
//
// Употреба: node scripts/build-floor.mjs   → public/tex/floor.webp, public/tex/floor-mask.webp
import { writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const TEX = join(ROOT, "public", "tex");
export const W = 1600, H = 460;
export const FLOORS = [
  // [файл, цвят на линиите, яркост долу (0–255)]
  ["floor.webp", "rgb(143, 230, 0)", 140],
  ["floor-mask.webp", "rgb(255, 255, 255)", 235],
];

// Изпълнява се в страницата (Chromium); връща data URL.
const DRAW = (color, bottom) => `(() => {
  const W = ${W}, H = ${H};
  const c = document.createElement("canvas"); c.width = W; c.height = H;
  const g = c.getContext("2d");
  g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
  const vx = W / 2, vy = -0.11 * H;      // точката на бягство — малко над горния ръб
  g.strokeStyle = "${color}";

  // Надлъжни линии: от точката на бягство към равни стъпки по долния ръб.
  g.lineWidth = 1.25;
  for (let i = -40; i <= 40; i++) {
    g.beginPath(); g.moveTo(vx, vy); g.lineTo(vx + i * W * 0.069, H); g.stroke();
  }
  // Напречни линии: y = хоризонт + K / z — гъстеят към хоризонта като истински под.
  for (let k = 0; k < 46; k++) {
    const z = 1 + k * 0.5;
    const y = vy + (H - vy) / z;
    if (y < 0) break;
    g.lineWidth = Math.max(0.6, 1.4 / Math.sqrt(z));
    g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke();
  }

  // Избледняване в яркостта (multiply): нагоре към хоризонта и към страните. Долу линиите са
  // на ~55% яркост (беше ~26% — ревю на Дизайнера: подът не се виждаше под картите).
  g.globalCompositeOperation = "multiply";
  const v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, "#000"); v.addColorStop(0.12, "#000"); v.addColorStop(0.4, "rgb(${Math.round(bottom * 0.22)}, ${Math.round(bottom * 0.22)}, ${Math.round(bottom * 0.22)})"); v.addColorStop(1, "rgb(${bottom}, ${bottom}, ${bottom})");
  g.fillStyle = v; g.fillRect(0, 0, W, H);
  const h = g.createLinearGradient(0, 0, W, 0);
  h.addColorStop(0, "#000"); h.addColorStop(0.22, "#fff"); h.addColorStop(0.78, "#fff"); h.addColorStop(1, "#000");
  g.fillStyle = h; g.fillRect(0, 0, W, H);

  // Хоризонтът свети едва-едва — като отражение от реактора. Центърът е под горния
  // ръб и сиянието гасне до черно ПРЕДИ него: картинката няма видим шев отгоре.
  g.globalCompositeOperation = "screen";
  const r = g.createRadialGradient(vx, 0.36 * H, 0, vx, 0.36 * H, 0.3 * H);
  r.addColorStop(0, "rgb(9, 14, 0)"); r.addColorStop(1, "#000");
  g.fillStyle = r; g.fillRect(0, 0, W, H);
  return c.toDataURL("image/webp", 0.75);
})()`;

async function main() {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  mkdirSync(TEX, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage();
  for (const [file, color, bottom] of FLOORS) {
    const url = await page.evaluate(DRAW(color, bottom));
    if (!url.startsWith("data:image/webp")) throw new Error("Chromium не върна WebP");
    const buf = Buffer.from(url.split(",")[1], "base64");
    writeFileSync(join(TEX, file), buf);
    console.log(`✓ public/tex/${file} (${W}×${H}, ${(buf.length / 1024).toFixed(1)} KB)`);
  }
  await browser.close();
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
