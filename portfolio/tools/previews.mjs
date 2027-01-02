#!/usr/bin/env node
// previews.mjs — статични превюта на всички демота за екраните на стаите и списъците (BG/EN/IT): headless Chromium снима
// 1440×900 (същия кадър, който преди показваше живият iframe), sharp → webp 960×600 в public/img/previews/.
// Пуска се РЪЧНО след промяна по демо (билд → снимки → commit); резултатът е проследен в git (асети).
// Живият iframe остава само при hover на картата (най-много 2 наведнъж) — 10 живи документа (тогава демотата бяха 10) лагваха.
//   node build.mjs && node tools/previews.mjs [demoId]
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdirSync, rmSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { DEMOS } from "../src/demos/index.mjs";
import { demoPath, LANGS } from "../src/lib/html.mjs";
import { serveDist } from "./lib/serve-dist.mjs";

const require = createRequire(import.meta.url);
const sharp = require("sharp");
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const OUT = join(ROOT, "public", "img", "previews");
const TMP = join(ROOT, ".tmp-render");
const CHROME = process.env.CHROME_BIN || "/opt/pw-browsers/chromium";
const only = process.argv[2];
if (!existsSync(join(ROOT, "dist", "bg", "index.html"))) throw new Error("първо node build.mjs");
mkdirSync(TMP, { recursive: true });

// Без лентата на Carbon Stealth: снимката е сайтът, който клиентът получава (върви на екрана на стаята му).
const { srv, base } = await serveDist(join(ROOT, "dist"), { css: ".cs-bar,.cs-skip,.progress{display:none!important}" });
const run = promisify(execFile), jobs = LANGS.flatMap((lang) => DEMOS.filter((d) => !only || d.id === only).map((d) => [lang, d]));
async function worker() {
  for (let job; (job = jobs.shift()); ) {
    const [lang, d] = job, png = join(TMP, `${lang}-${d.id}.png`), out = join(OUT, lang, `${d.id}.webp`);
    mkdirSync(join(OUT, lang), { recursive: true });
    // virtual-time-budget: докарва CSS анимациите (fade-up, reveal) до края, преди да снима; reduced-motion ги изключва
    // изобщо (демотата го уважават) — иначе някои превюта (Balance Pro) излизаха избледнели по средата на fade-up.
    await run(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1440,900", `--user-data-dir=${join(TMP, `p-${lang}-${d.id}`)}`, "--virtual-time-budget=10000", "--force-prefers-reduced-motion", `--screenshot=${png}`, base + demoPath(lang, d)], { timeout: 90000 });
    const info = await sharp(png).resize(960, 600).webp({ quality: 80, effort: 6 }).toFile(out);
    console.log(`✓ img/previews/${lang}/${d.id}.webp (${Math.round(info.size / 1024)} KB)`);
  }
}
try {
  await Promise.all([worker(), worker(), worker()]);
} finally {
  srv.close();
  rmSync(TMP, { recursive: true, force: true });
}
