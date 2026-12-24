// twitch_check.mjs — канарчето за Twitch: ръчна проверка ПРЕДИ издание, на живо, срещу истинския Twitch.
//
// Защо: Twitch може да смени структурата на плейъра си. Ако worker-ът на плейъра (blob) спре да
// съдържа `amazon-ivs-wasmworker`, `ownWorkerUrl` в twitch_main.js връща null и защитата се изключва
// БЕЗ следа — нито грешка, нито тест, който да падне (audit/twitch.md F6). Тук два въпроса:
//   1) Worker: плейърът на twitch.tv още прави worker, чийто blob съдържа `amazon-ivs-wasmworker`
//      (без разширението), и с разширението е подменен с нашата обвивка (blob с twitchWorker + оригиналния
//      скрипт). Падне ли (1) без разширението → Twitch е сменил плейъра; падне ли само с него → счупена е обвивката.
//   2) Плейлист: истинският twitchWorker (извлечен дословно от twitch_main.js) пуска през себе си ЖИВ
//      рекламен плейлист (анонимна сесия „site“ — всеки нов токен е нова сесия, обикновено с реклама в началото)
//      и на изхода няма `twitch-stitched-ad`, нито сегмент с не-live заглавие, а живите сегменти са останали.
//      Не се случи реклама в опитите → „неубедително“ (изход 3): пусни пак, не е нито мина, нито не мина.
//
//   PW_ROOT=$(npm root -g) node tools/twitch_check.mjs                    # worker + плейлист
//   PW_ROOT=$(npm root -g) node tools/twitch_check.mjs --channels a,b     # други канали (трябва да са на живо)
//   node tools/twitch_check.mjs --playlist-only                           # без браузър (само Node 20+)
//
// Изход: 0 = мина · 1 = не мина · 2 = липсва playwright/грешна употреба · 3 = неубедително (няма реклама).
// Нужно за Worker частта: `npm i -g playwright` + `npx playwright install chromium` (както youtube_check.mjs).
// Не е в `npm test` и не е в CI (чужд сайт, мрежа, реклами по IP/час); чистата логика — tests/twitch_check.test.mjs.
// Анонимно: без вход, без бисквитки, публичният client id на Twitch (същият, който е в twitch_main.js).
import { createRequire } from "node:module";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const DEFAULT_CHANNELS = ["pgl", "strogo", "typicalgamer"];
const ATTEMPTS_PER_CHANNEL = 3;
export const OUR_MARK = /twitch-stitched-ad/; // стои в twitchWorker (hasAds) → само в НАШИЯ blob
export const IVS_MARK = /amazon-ivs-wasmworker/;

/**
 * Worker-ите, записани от страницата ([{ blob, ivs, ours, len }]), без и със разширението → решение.
 */
export function workerVerdict(plain, ext) {
  const p = Array.isArray(plain) ? plain : [], e = Array.isArray(ext) ? ext : [];
  if (!p.some((w) => w && w.ivs)) {
    return { ok: false, why: p.length ? `без разширението нито един от ${p.length} worker-а не съдържа amazon-ivs-wasmworker — Twitch е сменил плейъра (twitch_main.js ownWorkerUrl няма да го познае)` : "без разширението страницата не създаде нито един worker (плейърът не тръгна)" };
  }
  if (!e.some((w) => w && w.ivs && w.ours)) {
    return { ok: false, why: e.length ? "с разширението worker-ът на плейъра НЕ е подменен с нашата обвивка (няма blob с twitchWorker + amazon-ivs-wasmworker)" : "с разширението страницата не създаде нито един worker" };
  }
  const n = e.filter((w) => w.ivs && w.ours).length;
  return { ok: true, why: `плейърът още има amazon-ivs-wasmworker; с разширението ${n} worker-а са подменени с нашата обвивка` };
}

/** Броячи на един media плейлист (същите като audit/e2e.mjs). */
export function playlistStats(text) {
  const t = String(text || "");
  return {
    stitched: (t.match(/stitched-ad/g) || []).length,
    nonLive: (t.match(/^#EXTINF:[\d.]+,(?!live)\S/gm) || []).length,
    live: (t.match(/^#EXTINF:[\d.]+,live/gm) || []).length,
    seq: (/#EXT-X-MEDIA-SEQUENCE:(\d+)/.exec(t) || [])[1] ?? null,
  };
}

/**
 * Суров плейлист срещу плейлистата през twitchWorker → { ad: имало ли реклама, ok, why }.
 * ad=false → нищо за проверяване (не е „мина“).
 */
export function playlistVerdict(raw, cleaned) {
  const r = playlistStats(raw), c = playlistStats(cleaned);
  if (!r.stitched && !r.nonLive) return { ad: false, ok: false, why: "плейлистата беше без реклама — нищо за проверяване" };
  if (c.stitched || c.nonLive) return { ad: true, ok: false, why: `след обвивката остана реклама: stitched=${c.stitched}, не-live сегменти=${c.nonLive} (в суровия: ${r.stitched}/${r.nonLive})` };
  if (!c.live) return { ad: true, ok: false, why: "рекламата е махната, но не са останали живи сегменти (плейърът ще заседне)" };
  if (c.seq === null) return { ad: true, ok: false, why: "липсва EXT-X-MEDIA-SEQUENCE след чистенето" };
  return { ad: true, ok: true, why: `реклама (stitched=${r.stitched}, не-live=${r.nonLive}) → изчистена, ${c.live} живи сегмента, MEDIA-SEQUENCE ${c.seq}` };
}

/**
 * twitchWorker от twitch_main.js ДОСЛОВНО (само текстът на функцията и константата CFG; нищо не се
 * изпълнява извън изолиран контекст) → { CFG, fetch } — обвитият fetch над `realFetch`.
 */
export function loadTwitchWorker(src, realFetch) {
  const a = src.indexOf("function twitchWorker(CFG)"), b = src.indexOf("// ---- the page:");
  if (a < 0 || b < 0) throw new Error("twitch_main.js: не намирам twitchWorker (структурата е сменена — поправи и този инструмент)");
  const fnText = src.slice(a, src.lastIndexOf("}", b) + 1);
  const c0 = src.indexOf("const CFG = {"), c1 = src.indexOf("const PRELUDE");
  if (c0 < 0 || c1 < 0) throw new Error("twitch_main.js: не намирам CFG");
  const CFG = vm.runInNewContext("(()=>{" + src.slice(c0, c1) + "; return CFG; })()");
  const self = { fetch: realFetch };
  const sandbox = { self, Proxy, Reflect, Response, URL, Promise, Map, WeakMap, Date, Math, JSON, String, Number, parseInt, Function, Object, Array, decodeURIComponent, encodeURIComponent, RegExp };
  vm.createContext(sandbox);
  vm.runInContext("(" + fnText + ")(" + JSON.stringify(CFG) + ")", sandbox);
  return { CFG, fetch: sandbox.self.fetch };
}

// ---- живата част ------------------------------------------------------------------------------
async function livePlaylists(channels, log) {
  const src = readFileSync(join(ROOT, "twitch_main.js"), "utf8");
  const real = globalThis.fetch;
  const { CFG, fetch: wrapped } = loadTwitchWorker(src, real);
  const token = async (login) => {
    const body = JSON.stringify({ operationName: "PlaybackAccessToken", query: CFG.query, variables: { login, playerType: "site" } });
    const r = await real(CFG.gql, { method: "POST", headers: { "Client-ID": CFG.cid }, body });
    const j = await r.json();
    return j && j.data && j.data.streamPlaybackAccessToken;
  };
  const results = [];
  for (const ch of channels) {
    for (let k = 0; k < ATTEMPTS_PER_CHANNEL; k++) {
      let t;
      try { t = await token(ch); } catch (e) { log(`  ${ch}: токен — ${e.message}`); break; }
      if (!t || !t.value) { log(`  ${ch}: няма токен (канал извън мрежата?)`); break; }
      const usher = `https://usher.ttvnw.net/api/channel/hls/${ch}.m3u8?allow_source=true&fast_bread=true&p=${1000000 + Math.floor(Math.random() * 8999999)}&player_backend=mediaplayer&playlist_include_framerate=true&sig=${t.signature}&token=${encodeURIComponent(t.value)}&supported_codecs=h264`;
      const m = await wrapped(usher);
      const murl = (await m.text()).split("\n").find((l) => l.startsWith("https://"));
      if (!murl) { log(`  ${ch}: няма master (на живо ли е?)`); break; }
      const raw = await (await real(murl)).text();
      const cleaned = await (await wrapped(murl)).text();
      const v = playlistVerdict(raw, cleaned);
      log(`  ${ch} #${k + 1}: ${v.ad ? (v.ok ? "OK  " : "FAIL") : "—   "} ${v.why}`);
      results.push({ ch, ...v });
      if (v.ad) break; // една изпитана реклама на канал стига
    }
  }
  return results;
}

async function workerPart(log) {
  const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
  let chromium;
  try { ({ chromium } = require("playwright")); } catch { return { missing: true }; }
  const shot = async (withExt) => {
    const profile = mkdtempSync(join(tmpdir(), "sa-twcheck-"));
    const args = ["--autoplay-policy=no-user-gesture-required", "--mute-audio"];
    if (process.getuid && process.getuid() === 0) args.push("--no-sandbox");
    if (withExt) args.push(`--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`);
    const opts = { channel: "chromium", headless: true, viewport: { width: 1280, height: 800 }, args };
    if (process.env.HTTPS_PROXY) {
      const px = new URL(process.env.HTTPS_PROXY);
      opts.proxy = { server: `${px.protocol}//${px.host}`, username: decodeURIComponent(px.username), password: decodeURIComponent(px.password) };
    }
    const ctx = await chromium.launchPersistentContext(profile, opts);
    try {
      if (withExt) {
        let sw = ctx.serviceWorkers()[0];
        try { if (!sw) sw = await ctx.waitForEvent("serviceworker", { timeout: 20000 }); } catch {}
        await new Promise((r) => setTimeout(r, 8000)); // скриптовете се регистрират
      }
      const p = await ctx.newPage();
      await p.addInitScript(() => {
        const W = window.Worker; window.__wk = [];
        window.Worker = new Proxy(W, { construct(t, a, n) {
          const info = { blob: false, ivs: false, ours: false, len: 0 };
          try {
            const u = String(a[0]);
            if (u.startsWith("blob:")) {
              info.blob = true;
              const x = new XMLHttpRequest(); x.open("GET", u, false); x.send();
              const s = x.responseText; info.len = s.length;
              info.ivs = /amazon-ivs-wasmworker/.test(s); info.ours = /twitch-stitched-ad/.test(s);
            } else info.ivs = /amazon-ivs-wasmworker/.test(u);
          } catch (e) { info.err = String(e).slice(0, 80); }
          window.__wk.push(info);
          return Reflect.construct(t, a, n);
        } });
      });
      await p.goto("https://www.twitch.tv/" + CHANNELS[0], { waitUntil: "domcontentloaded", timeout: 45000 });
      await new Promise((r) => setTimeout(r, 15000));
      return await p.evaluate(() => window.__wk);
    } finally { await ctx.close(); rmSync(profile, { recursive: true, force: true }); }
  };
  const plain = await shot(false);
  log(`  без разширението: ${plain.length} worker-а (${plain.filter((w) => w.ivs).length} с amazon-ivs-wasmworker)`);
  const ext = await shot(true);
  log(`  с разширението: ${ext.length} worker-а (${ext.filter((w) => w.ivs && w.ours).length} подменени)`);
  return { plain, ext };
}

let CHANNELS = DEFAULT_CHANNELS;
async function main() {
  const argv = process.argv.slice(2);
  const ci = argv.indexOf("--channels");
  if (ci >= 0) {
    CHANNELS = String(argv[ci + 1] || "").split(",").map((s) => s.trim().toLowerCase()).filter((s) => /^[a-z0-9_]{3,25}$/.test(s));
    if (!CHANNELS.length) { console.error("--channels a,b (имена на канали; a-z, 0-9, _)"); process.exit(2); }
  }
  const version = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8")).version;
  const log = (s) => console.log(s);
  let failed = false, inconclusive = false;

  if (!argv.includes("--playlist-only")) {
    console.log(`1) Worker-ът на плейъра (twitch.tv/${CHANNELS[0]}):`);
    const w = await workerPart(log);
    if (w.missing) { console.error("Няма playwright: npm i -g playwright && npx playwright install chromium, после PW_ROOT=$(npm root -g) (или --playlist-only)."); process.exit(2); }
    const v = workerVerdict(w.plain, w.ext);
    console.log(`${v.ok ? "OK  " : "FAIL"} ${v.why}`);
    if (!v.ok) failed = true;
  }

  console.log("2) twitchWorker срещу жив рекламен плейлист:");
  const res = await livePlaylists(CHANNELS, log);
  const withAd = res.filter((r) => r.ad);
  if (withAd.some((r) => !r.ok)) { failed = true; console.log("FAIL " + withAd.find((r) => !r.ok).why); }
  else if (!withAd.length) { inconclusive = true; console.log("??   нито един плейлист не носеше реклама в опитите — неубедително (пусни пак, други канали: --channels)"); }
  else console.log(`OK   ${withAd.length} канала с реклама, всички изчистени`);

  if (failed) { console.log(`\nTwitch с ${version}: проверката НЕ мина — виж docs/RISKS.md и audit F1–F3 (twitch.md); не издавай, докато не е ясно защо.`); process.exit(1); }
  if (inconclusive) { console.log(`\nTwitch с ${version}: неубедително (няма реклама за изпитване). Пусни пак преди издание.`); process.exit(3); }
  console.log(`\nTwitch с ${version}: плейърът е познат и рекламният плейлист се чисти.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => { console.error("Грешка:", e.message); process.exit(1); });
}
