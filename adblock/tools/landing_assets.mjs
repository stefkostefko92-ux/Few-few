// Графиките на landing страницата — генерирани, не рисувани на ръка:
//   server/shield-380.webp, server/shield-96.webp  ← бранд щитът (server/icon-512.png)
//   server/popup-shot.webp                         ← РЕАЛНИЯТ popup (popup.html + popup.css)
//                                                     с демо числа, 2× за ретина
// WebP кодира самият Chromium (canvas.toDataURL) — нула зависимости извън
// Playwright, който репото вече ползва за браузърните тестове.
//
//   PW_ROOT=$(npm root -g) node tools/landing_assets.mjs
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import http from "node:http";
import { join, dirname, normalize, extname, sep } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
const { chromium } = require("playwright");

const browser = await chromium.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();

async function toWebp(pngBuf, width, quality) {
  const dataUrl = "data:image/png;base64," + pngBuf.toString("base64");
  const out = await page.evaluate(async ({ dataUrl, width, quality }) => {
    const img = new Image();
    img.src = dataUrl;
    await img.decode();
    const w = width || img.naturalWidth;
    const h = Math.round((img.naturalHeight * w) / img.naturalWidth);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const ctx = c.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, w, h);
    return c.toDataURL("image/webp", quality);
  }, { dataUrl, width, quality });
  return Buffer.from(out.split(",")[1], "base64");
}

// 1) бранд щитът
const master = readFileSync(join(ROOT, "server", "icon-512.png"));
for (const [w, name] of [[380, "shield-380.webp"], [96, "shield-96.webp"]]) {
  const buf = await toWebp(master, w, 0.9);
  writeFileSync(join(ROOT, "server", name), buf);
  console.log(name, buf.length, "bytes");
}

// 2) реалният popup с демо числа (същият подход като store/screenshots/build.py). Сервира се от локален HTTP сървър
// над папката на разширението, НЕ от file://: иконите са CSS маски (mask-image), а маските се зареждат само от
// същия origin — при file:// всеки файл е отделен origin и popup-ът излизаше без нито една икона (6.2.0).
let server = null;
try {
  const demo = {
    blocked: "1,204", data: "68 MB", time: "14 min", host: "news.example.com",
    log: [["EasyPrivacy", 14], ["EasyList", 9], ["Supreme core rules", 4], ["Tracking parameters", 2]],
  };
  const html = readFileSync(join(ROOT, "popup", "popup.html"), "utf8")
    .replace('<script src="popup.js"></script>', `<script src="aurora.js"></script><script>
      (function () {
        var $ = function (i) { return document.getElementById(i); };
        var d = ${JSON.stringify(demo)};
        $("blockedTotal").textContent = d.blocked; $("savedData").textContent = d.data;
        $("savedTime").textContent = d.time; $("siteHost").textContent = d.host;
        $("listDot").textContent = "60,000+ filters"; // same as the store art and the page (60,000+ rules)
        $("rate").hidden = false; // the quiet ★ a Chrome Web Store install shows (popup.js → renderRate)
        var total = 0;
        d.log.forEach(function (it) {
          var li = document.createElement("li"), a = document.createElement("span"), b = document.createElement("span");
          a.className = "host"; a.textContent = it[0]; b.className = "type"; b.textContent = "×" + it[1];
          li.append(a, b); $("logList").appendChild(li); total += it[1];
        });
        $("logCount").textContent = String(total); $("logEmpty").hidden = true; $("logBox").open = true;
      })();
    </script>`);
  const TYPES = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".png": "image/png", ".webp": "image/webp", ".json": "application/json" };
  server = http.createServer((q, r) => {
    const path = decodeURIComponent(new URL(q.url, "http://x").pathname);
    if (path === "/popup/popup.html") { r.setHeader("content-type", "text/html"); r.end(html); return; }
    const file = join(ROOT, normalize(path).replace(/^([/\\])+/, ""));
    if (!file.startsWith(ROOT + sep) || !existsSync(file)) { r.statusCode = 404; r.end(); return; }
    r.setHeader("content-type", TYPES[extname(file)] || "application/octet-stream");
    r.end(readFileSync(file));
  });
  await new Promise((res) => server.listen(0, "127.0.0.1", res));
  const p2 = await browser.newPage({ viewport: { width: 320, height: 1200 }, deviceScaleFactor: 2 });
  await p2.goto(`http://127.0.0.1:${server.address().port}/popup/popup.html`);
  await p2.waitForLoadState("networkidle");
  await p2.waitForTimeout(300);
  const masks = await p2.evaluate(() => [...document.querySelectorAll(".ico")].filter((e) => e.getClientRects().length).length);
  if (!masks) throw new Error("popup-shot: no icon rendered");
  const png = await (await p2.$("body")).screenshot({ type: "png", omitBackground: false });
  const buf = await toWebp(png, 640, 0.86);
  writeFileSync(join(ROOT, "server", "popup-shot.webp"), buf);
  const dims = await p2.evaluate(() => [document.body.offsetWidth, document.body.offsetHeight]);
  console.log("popup-shot.webp", buf.length, "bytes, css size", dims.join("x"));
  // index.html: нова картинка = нов адрес (?v=<хеш>), иначе 7-дневният кеш показва старата;
  // размерите на popup-а — истинските (иначе скок при зареждане).
  const idxPath = join(ROOT, "server", "index.html");
  let idx = readFileSync(idxPath, "utf8");
  for (const f of ["popup-shot.webp", "shield-380.webp", "shield-96.webp"]) {
    const v = createHash("sha256").update(readFileSync(join(ROOT, "server", f))).digest("hex").slice(0, 10);
    idx = idx.replace(new RegExp(`(/${f.replace(".", "\\.")})(\\?v=[0-9a-f]+)?"`, "g"), `$1?v=${v}"`);
  }
  idx = idx.replace(/(src="\/popup-shot\.webp\?v=[0-9a-f]+" width=")\d+(" height=")\d+"/, `$1${dims[0]}$2${dims[1]}"`);
  writeFileSync(idxPath, idx);
} finally {
  if (server) server.close();
  await browser.close();
}
