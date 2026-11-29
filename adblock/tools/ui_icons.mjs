// Иконите на интерфейса и на сайта — растер вместо инлайн SVG (правило на собственика: „никога SVG“,
// docs/svg-migration.md в корена на монорепото). Всяка икона е описана тук с пътя си (`d`), ширината на щриха
// и т.н. — същите числа, с които беше нарисувана като SVG — и се рисува с Path2D в canvas на Chromium
// (Playwright, който репото вече ползва за браузърните тестове), после се записва като PNG.
//
//   icons/ui/*.png    монохромни алфа маски за разширението (popup, welcome, options, blocked);
//                     в CSS: mask-image: url(...) + background-color: currentColor — иконата следва темата
//   server/img/*.png  същото за сайта (server/*.html, server/<език>/index.html от tools/site_lang.mjs);
//                     „seal“ и „trust-check“ са цветни (фиксирани цветове на марката), не маски
//
//   PW_ROOT=$(npm root -g) node tools/ui_icons.mjs          записва PNG-тата
//   PW_ROOT=$(npm root -g) node tools/ui_icons.mjs --check  само проверява, че са свежи (изход 1 иначе)
//
// В пакета на разширението влизат само PNG-тата (tools/ не се пакетира). Този файл НЕ съдържа SVG разметка —
// само пътищата като данни (tests/no-svg.test.mjs пази adblock/ чист).
import { createRequire } from "node:module";
import { writeFileSync, readFileSync, mkdirSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = { ext: join(ROOT, "icons", "ui"), site: join(ROOT, "server", "img") };

// ---- примитиви → път (Path2D знае дъгите; rect/circle/polygon се превеждат) ----------------------------------
const rect = (x, y, w, h, r = 0) => r
  ? `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`
  : `M${x} ${y}H${x + w}V${y + h}H${x}Z`;
const circle = (cx, cy, r) => `M${cx - r} ${cy}A${r} ${r} 0 1 0 ${cx + r} ${cy}A${r} ${r} 0 1 0 ${cx - r} ${cy}Z`;
const poly = (pts) => "M" + pts.trim().split(/\s+/).map((p) => p.replace(",", " ")).join("L") + "Z";

// щрихова икона: един или няколко пътя с обща ширина (cap/join — както беше в CSS-а на мястото)
const S = (sw, ds, o = {}) => ds.map((d) => ({ d, mode: "stroke", sw, ...o }));
const F = (ds, o = {}) => ds.map((d) => ({ d, mode: "fill", ...o }));

// ---- общи форми (24×24) --------------------------------------------------------------------------------------
const SHIELD = "M12 2 4 5v6c0 5 3.4 8.5 8 11 4.6-2.5 8-6 8-11V5l-8-3Z";
const SHIELD_WIDE = "M12 2 4 6v6c0 5 3.5 8 8 10 4.5-2 8-5 8-10V6z";
const SHIELD_SMALL = "M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6l-7-3Z";
const ALERT = "M12 3 2 20h20L12 3Zm0 6v5m0 3v.5";
const COOKIE_X = ["M12 3a9 9 0 1 0 9 9 4 4 0 0 1-5-5 4 4 0 0 1-4-4Z", "m9 10 6 6m0-6-6 6"];
const LINES = "M4 6h16M4 12h16M4 18h10";
const STAR = "m12 2.8 2.8 5.8 6.3.8-4.6 4.4 1.2 6.3L12 17l-5.7 3.1 1.2-6.3-4.6-4.4 6.3-.8Z";
const MAIL = [rect(3, 5, 18, 14, 2), "m4 7 8 6 8-6"];
const BOLT = "M13.5 2 4 13.2h6.1L9 22l10.5-11.6h-6.4z";
const SEAL = poly("12.00,0.80 14.43,2.92 17.60,2.30 18.65,5.35 21.70,6.40 21.08,9.57 23.20,12.00 21.08,14.43 21.70,17.60 18.65,18.65 17.60,21.70 14.43,21.08 12.00,23.20 9.57,21.08 6.40,21.70 5.35,18.65 2.30,17.60 2.92,14.43 0.80,12.00 2.92,9.57 2.30,6.40 5.35,5.35 6.40,2.30 9.57,2.92");

// ---- реестър: име → { out, vb (страна на viewBox), k (px на единица), layers } --------------------------------
const ICONS = {
  // popup/popup.html + popup.css (24 → 13–18 px; щрихът е в единици на viewBox, затова расте с иконата)
  "pause":        { out: "ext", layers: F([rect(6, 5, 4, 14, 1), rect(14, 5, 4, 14, 1)]) },
  "metric-shield": { out: "ext", layers: S(1.6, [SHIELD]) },
  "metric-data":  { out: "ext", layers: S(1.6, ["M4 7c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3Zm0 5c0 1.7 3.6 3 8 3s8-1.3 8-3M4 7v10c0 1.7 3.6 3 8 3s8-1.3 8-3V7"]) },
  "metric-time":  { out: "ext", layers: S(1.6, [circle(12, 13, 8), "M12 9v4l2.5 2.5M9 2h6"]) },
  "cookie-x":     { out: "ext", layers: S(1.6, COOKIE_X) },
  "site-globe":   { out: "ext", layers: S(1.4, [circle(12, 12, 9), "M3 12h18M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z"], { cap: "butt", join: "miter" }) },
  "site-mode":    { out: "ext", layers: S(1.4, [SHIELD_SMALL, "M9 12h6"], { cap: "butt", join: "miter" }) },
  "log-lines":    { out: "ext", layers: S(1.6, [LINES], { join: "miter" }) },
  "pick":         { out: "ext", layers: S(1.6, [circle(12, 12, 3), "M12 2v4M12 18v4M2 12h4M18 12h4"]) },
  "undo":         { out: "ext", layers: S(1.6, ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"]) },
  "gear":         { out: "ext", layers: S(1.6, [circle(12, 12, 3.2), "M19.4 13a7.8 7.8 0 0 0 0-2l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-1.7-1l-.4-2.5h-3.8l-.4 2.5a7.6 7.6 0 0 0-1.7 1l-2.4-1-2 3.4L4.6 11a7.8 7.8 0 0 0 0 2l-2 1.6 2 3.4 2.4-1a7.6 7.6 0 0 0 1.7 1l.4 2.5h3.8l.4-2.5a7.6 7.6 0 0 0 1.7-1l2.4 1 2-3.4-2-1.6Z"]) },
  "alert":        { out: "ext", layers: S(1.6, [ALERT]) },
  "heart":        { out: "ext", layers: F(["M12 21s-7-4.5-9.5-9C1 9 2.5 5.5 6 5.5c2 0 3.2 1.2 4 2.4.8-1.2 2-2.4 4-2.4 3.5 0 5 3.5 3.5 6.5C19 16.5 12 21 12 21Z"]) },
  "star":         { out: "ext", layers: F([STAR]) },
  "share":        { out: "ext", layers: F(["M18 8a3 3 0 1 0-2.8-4L8.6 7.9a3 3 0 1 0 0 4.2l6.6 3.9A3 3 0 1 0 16 14.2L9.4 10.4a3 3 0 0 0 0-.8L16 5.8A3 3 0 0 0 18 8Z"]) },
  "wrench":       { out: "ext", layers: F(["M14.7 6.3a4 4 0 0 0-5.4 5.1L3.5 17.2a1.8 1.8 0 0 0 2.5 2.6l5.8-5.8a4 4 0 0 0 5.1-5.4l-2.5 2.5-2.4-.6-.6-2.4 2.5-2.5Z"]) },
  "bars":         { out: "ext", layers: F(["M5 20v-9h3v9H5Zm5.5 0V5h3v15h-3ZM16 20v-6h3v6h-3Z"]) },
  // welcome/ (щрих 1.8, 24 px)
  "puzzle":       { out: "ext", layers: S(1.8, ["M14 3h-4v3H7a1 1 0 0 0-1 1v3h3a2 2 0 1 1 0 4H6v4a1 1 0 0 0 1 1h4v-3a2 2 0 1 1 4 0v3h2a1 1 0 0 0 1-1v-4h-1a2 2 0 1 1 0-4h1V7a1 1 0 0 0-1-1h-3V3Z"]) },
  "check":        { out: "ext", layers: S(1.8, ["m5 12.5 4.5 4.5L19 7.5"]) },
  "alert-w18":    { out: "ext", layers: S(1.8, [ALERT]) },
  "shield-check": { out: "ext", layers: S(1.8, [SHIELD, "m9 12 2 2 4-4"]) },
  // options/ (щрих 1.6, 18 px)
  "building":     { out: "ext", layers: S(1.6, ["M4 21V5l8-3 8 3v16", "M9 21v-4h6v4M8 8h2M14 8h2M8 12h2M14 12h2"]) },
  // blocked/ (щрих 1.6, 56 px — по-едър растер)
  "shield-alert": { out: "ext", k: 6, layers: S(1.6, [SHIELD, "M12 8v5m0 3v.5"]) },

  // ---- сайтът (server/*.html) ----
  "bolt":         { out: "site", layers: F([BOLT]) },                       // .btn (запълнена)
  "bolt-line":    { out: "site", layers: S(1.8, [BOLT]) },                  // bye.html (контур)
  "mail":         { out: "site", layers: S(1.8, MAIL) },
  "cookie-x-w18": { out: "site", layers: S(1.8, COOKIE_X) },
  "ext":          { out: "site", vb: 16, k: 4, layers: S(1.8, ["M6 3h7v7M13 3 4 12"]) },
  "pause16":      { out: "site", vb: 16, k: 4, layers: F([rect(4, 3, 3, 10, 1), rect(9, 3, 3, 10, 1)]) },
  "play16":       { out: "site", vb: 16, k: 4, layers: F(["M5 3.5v9l7.5-4.5z"]) },
  "heart16":      { out: "site", vb: 16, k: 4, layers: F(["M8 1.314C12.438-3.248 23.534 4.735 8 15-7.534 4.736 3.562-3.248 8 1.314z"]) },
  // „Established Publisher“: цветна — циан печат с тъмна отметка (стойностите на :root и .verified .seal)
  "seal":         { out: "site", k: 4, layers: [
    { d: SEAL, mode: "both", color: "#00e5ff", sw: 1.2 },
    { d: "M7.7 12.3l2.8 2.8 5.8-6", mode: "stroke", color: "#001014", sw: 2.3 },
  ] },
  // .trust li::before — зелена отметка 16×16 (беше data: URI с цвят #00ff88)
  "trust-check":  { out: "site", vb: 16, k: 4, layers: S(1.8, ["M4 8.2l2.6 2.5L12 5.4"], { color: "#00ff88" }) },
  // „Features“ на началната страница (.checks .ic — щрих 1.7, 20 px)
  "f-youtube":    { out: "site", layers: S(1.7, ["M12 3v18M5 8l7-5 7 5M5 16l7 5 7-5"]) },
  "f-lists":      { out: "site", layers: S(1.7, [LINES]) },
  "f-signed":     { out: "site", layers: S(1.7, [SHIELD_WIDE, "M9 12l2 2 4-4"]) },
  "f-cookie":     { out: "site", layers: S(1.7, [rect(3, 5, 18, 14, 2), "M3 10h18", circle(8, 15, 1.2)]) },
  "f-popunder":   { out: "site", layers: S(1.7, [rect(3, 5, 18, 14, 2), "M3 9h18M9 13l6 4M15 13l-6 4"]) },
  "f-anti":       { out: "site", layers: S(1.7, [SHIELD_WIDE, "M13 8l-4 6h3l-1 4 4-6h-3z"]) },
  "f-smart":      { out: "site", layers: S(1.7, ["M13 2 3 14h7l-1 8 10-12h-7z"]) },
  "f-links":      { out: "site", layers: S(1.7, ["M10 13a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.2 1.2M14 11a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.2-1.2"]) },
  "f-own":        { out: "site", layers: S(1.7, [circle(12, 12, 9), "M4 12h16M12 4c2.5 3 2.5 13 0 16M12 4c-2.5 3-2.5 13 0 16"]) },
  "f-seen":       { out: "site", layers: S(1.7, [LINES, circle(19, 18, 2)]) },
  "f-private":    { out: "site", layers: S(1.7, [rect(3, 11, 18, 10, 2), "M7 11V7a5 5 0 0 1 10 0v4"]) },
  "f-focus":      { out: "site", layers: S(1.7, [circle(12, 12, 8), circle(12, 12, 3)]) },
  "f-sponsored":  { out: "site", layers: S(1.7, [rect(4, 3, 16, 18, 2), "M8 8h8M8 12h8M8 16h4"]) },
  "f-gpc":        { out: "site", layers: S(1.7, [SHIELD_WIDE, "M9 11h6M9 15h4"]) },
  "f-danger":     { out: "site", layers: S(1.7, [SHIELD, "M12 8v5m0 3v.5"]) },
  "f-connections": { out: "site", layers: S(1.7, [circle(6, 12, 2.5), circle(18, 6, 2.5), circle(18, 18, 2.5), "M8.3 11 15.7 7M8.3 13l7.4 4"]) },
  "f-levels":     { out: "site", layers: S(1.7, ["M4 18h4V12H4zM10 18h4V8h-4zM16 18h4V4h-4z"]) },
  "f-who":        { out: "site", layers: S(1.7, [circle(9, 8, 3.5), "M3 20c0-3.5 2.7-6 6-6s6 2.5 6 6", "m16 8 5 5m0-5-5 5"]) },
  "f-switch":     { out: "site", layers: S(1.7, ["M4 12h12M12 8l4 4-4 4", "M20 4v16"]) },
  "f-lang":       { out: "site", layers: S(1.7, ["M3 5h12M9 3v2c0 4-3 7-6 8M5 9c1 2 3 3.5 6 4.5M13 21l4-10 4 10M14.5 17.5h5"]) },
};

// ---- рендер в Chromium ---------------------------------------------------------------------------------------
const specs = Object.entries(ICONS).map(([name, s]) => ({ name, vb: s.vb || 24, k: s.k || 3, layers: s.layers }));

export async function render() {
  const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
  const { chromium } = require("playwright");
  const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
  try {
    const page = await browser.newPage();
    const urls = await page.evaluate((specs) => {
      const res = {};
      for (const s of specs) {
        const px = Math.round(s.vb * s.k);
        const c = document.createElement("canvas");
        c.width = px; c.height = px;
        const ctx = c.getContext("2d");
        ctx.scale(px / s.vb, px / s.vb);
        ctx.miterLimit = 4; // както stroke-miterlimit по подразбиране в SVG
        for (const l of s.layers) {
          const p = new Path2D(l.d);
          const col = l.color || "#000";
          ctx.lineCap = l.cap || "round"; ctx.lineJoin = l.join || "round";
          if (l.mode === "fill" || l.mode === "both") { ctx.fillStyle = col; ctx.fill(p); }
          if (l.mode === "stroke" || l.mode === "both") { ctx.strokeStyle = col; ctx.lineWidth = l.sw; ctx.stroke(p); }
        }
        res[s.name] = c.toDataURL("image/png");
      }
      return res;
    }, specs);
    return Object.fromEntries(Object.entries(urls).map(([n, u]) => [n, Buffer.from(u.split(",")[1], "base64")]));
  } finally { await browser.close(); }
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const check = process.argv.includes("--check");
  const png = await render();
  let stale = 0;
  for (const [name, buf] of Object.entries(png)) {
    const file = join(OUT[ICONS[name].out], name + ".png");
    if (check) {
      // Chromium може да кодира PNG различно между версиите — „свежо“ е: файлът съществува и е валиден PNG със същия размер
      if (!existsSync(file) || readFileSync(file).readUInt32BE(16) !== buf.readUInt32BE(16)) { console.error("STALE: " + file); stale++; }
      continue;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
  }
  if (check && stale) process.exit(1);
  console.log(check ? `ui_icons: ${Object.keys(png).length} icons present` : `ui_icons: wrote ${Object.keys(png).length} PNG (icons/ui, server/img)`);
}
