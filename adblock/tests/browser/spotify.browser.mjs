// Spotify web player (6.3) в истински Chromium срещу ЛОКАЛНО копие (самоподписан сертификат; open.spotify.com,
// adstudio-assets.scdn.co, creativeservice-production.scdn.co, audio-fa.scdn.co и open.spotifycdn.com са насочени
// към 127.0.0.1, без прокси). Страницата е фалшив плейър с форми от кода на истинския (tests/fixtures/spotify-player-facts.json):
// реклама = <audio src=https…> към рекламен хост; музика = blob: ; leaderboard = <iframe id=leaderboard-ad-element>.
// Проверява: рекламният media се пренасочва към нашата секунда тишина (сървърът не го вижда), XHR/fetch към същия хост
// и media от аудио CDN НЕ се пипат; рамката на leaderboard не се зарежда; рекламните кутии са скрити, останалото — не;
// резервата: файл от аудио CDN при „реклама“ в плейър лентата се прескача, blob: музика — никога; превключвателят
// `features.spotify: false` и разрешеният сайт → нищо наше.
// Иска Playwright (PW_ROOT) и openssl; CI с PW_REQUIRED=1 пада, ако липсват.
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";
import https from "node:https";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const require = createRequire(join(process.env.PW_ROOT || join(ROOT, "node_modules"), "/"));
let chromium;
try { ({ chromium } = require("playwright")); } catch {
  console.log("SKIP: playwright not available (PW_ROOT)"); process.exit(process.env.PW_REQUIRED ? 1 : 0);
}
const HOSTS = ["open.spotify.com", "adstudio-assets.scdn.co", "creativeservice-production.scdn.co", "audio-fa.scdn.co", "open.spotifycdn.com"];
const tmp = mkdtempSync(join(tmpdir(), "sp-cert-"));
try {
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(tmp, "k.pem"), "-out", join(tmp, "c.pem"),
    "-days", "1", "-subj", "/CN=open.spotify.com", "-addext", "subjectAltName=" + HOSTS.map((h) => "DNS:" + h).join(",")], { stdio: "ignore" });
} catch {
  console.log("SKIP: openssl not available"); process.exit(process.env.PW_REQUIRED ? 1 : 0);
}

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log("  PASS " + name); } else { fail++; console.log("  FAIL " + name); } };

// the real extension file: one second of silence; the "ad" and the "legacy file" are 5 of them (5.3 s)
const SECOND = readFileSync(join(ROOT, "resources", "noop-1s.mp3"));
const LONG = Buffer.concat([SECOND, SECOND, SECOND, SECOND, SECOND]);
const AD_URL = "https://adstudio-assets.scdn.co/ad/campaign.mp3";
const CDN_URL = "https://audio-fa.scdn.co/audio/legacyfile";
const LEADERBOARD = "https://open.spotifycdn.com/cdn/templates/leaderboard.html";

const PAGE = `<!doctype html><title>Spotify</title><body>
<iframe id="leaderboard-ad-element" src="${LEADERBOARD}" width="728" height="90"></iframe>
<section aria-label="Advertisement" data-testid="scroll-card-ad" id="card">card</section>
<div aria-label="Advertisement" id="adbox">ad</div>
<a data-context-item-type="ad" id="adrow" href="#">row</a>
<div data-testid="now-playing-widget" id="np">np</div>
<script>
const meta = (a) => new Promise((res) => { a.addEventListener("loadedmetadata", () => res({ duration: a.duration })); a.addEventListener("error", () => res({ error: true })); setTimeout(() => res({ timeout: true }), 6000); });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const state = (a) => ({ currentTime: a.currentTime, duration: a.duration, ended: a.ended, muted: a.muted });
const bar = () => { const e = document.createElement("a"); e.setAttribute("data-testid", "context-item-info-ad-title"); e.id = "adbar"; document.body.appendChild(e); };
window.T = {
  adMedia: () => meta(new Audio("${AD_URL}")),
  adFetch: async () => { const r = await fetch("${AD_URL}"); return { status: r.status, bytes: (await r.arrayBuffer()).byteLength }; },
  cdnMedia: () => meta(new Audio("${CDN_URL}")),
  looks: () => ({ play: Function.prototype.toString.call(HTMLMediaElement.prototype.play) }),
  shown: () => Object.fromEntries(["card", "adbox", "adrow", "np"].map((id) => [id, getComputedStyle(document.getElementById(id)).display]).concat([["leaderboard", getComputedStyle(document.getElementById("leaderboard-ad-element")).display]])),
  // a plain file while the player bar announces an ad: skipped to its end
  skipPlain: async () => { bar(); const a = new Audio("${CDN_URL}"); await meta(a); await a.play(); await wait(1500); return state(a); },
  // music: a blob: source — never touched, ad bar or not
  musicBlob: async () => { bar(); const buf = await (await fetch("${CDN_URL}")).arrayBuffer(); const a = new Audio(URL.createObjectURL(new Blob([buf], { type: "audio/mpeg" }))); await meta(a); await a.play(); await wait(1500); return state(a); },
  // no ad bar: a plain file plays on
  plainNoBar: async () => { const a = new Audio("${CDN_URL}"); await meta(a); await a.play(); await wait(1500); return state(a); },
};
</script>`;

const seen = [];
const srv = https.createServer({ key: readFileSync(join(tmp, "k.pem")), cert: readFileSync(join(tmp, "c.pem")) }, (q, r) => {
  const host = (q.headers.host || "").split(":")[0];
  seen.push({ host, path: q.url, dest: q.headers["sec-fetch-dest"] || "" });
  r.setHeader("access-control-allow-origin", "*");
  if (host === "open.spotify.com") { r.setHeader("content-type", "text/html"); return r.end(PAGE); }
  if (host === "open.spotifycdn.com") { r.setHeader("content-type", "text/html"); return r.end("<!doctype html><title>leaderboard</title>"); }
  // an audio file with Range support (a media element seeks with it)
  r.setHeader("content-type", "audio/mpeg"); r.setHeader("accept-ranges", "bytes");
  const m = /bytes=(\d*)-(\d*)/.exec(q.headers.range || "");
  if (m) {
    const a = m[1] ? +m[1] : 0, b = m[2] ? Math.min(+m[2], LONG.length - 1) : LONG.length - 1;
    r.statusCode = 206; r.setHeader("content-range", `bytes ${a}-${b}/${LONG.length}`); r.setHeader("content-length", b - a + 1);
    return r.end(LONG.subarray(a, b + 1));
  }
  r.setHeader("content-length", LONG.length); r.end(LONG);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const port = srv.address().port;
const profile = mkdtempSync(join(tmpdir(), "sp-browser-"));
const ctx = await chromium.launchPersistentContext(profile, { channel: "chromium", headless: true, args: [
  "--no-sandbox", `--disable-extensions-except=${ROOT}`, `--load-extension=${ROOT}`, "--autoplay-policy=no-user-gesture-required",
  "--host-resolver-rules=" + HOSTS.map((h) => `MAP ${h} 127.0.0.1:${port}`).join(", "), "--ignore-certificate-errors", "--no-proxy-server",
] });
const hits = (host, path) => seen.filter((s) => s.host === host && (!path || s.path.startsWith(path)));
try {
  const sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker");
  await new Promise((r) => setTimeout(r, 3000));
  const ids = async () => (await sw.evaluate(() => chrome.scripting.getRegisteredContentScripts())).map((c) => c.id);
  const rulesets = async () => sw.evaluate(() => chrome.declarativeNetRequest.getEnabledRulesets());
  ok("registered by the service worker: sa-spotify + sa-spotify-css; spotify_rules enabled", (await ids()).includes("sa-spotify") && (await ids()).includes("sa-spotify-css") && (await rulesets()).includes("spotify_rules"));

  async function open() {
    seen.length = 0;
    const p = await ctx.newPage();
    const errors = []; p.on("pageerror", (e) => errors.push(e.message));
    await p.goto("https://open.spotify.com/");
    await p.waitForFunction(() => window.T);
    await new Promise((r) => setTimeout(r, 800));
    return { p, errors, call: (name) => p.evaluate((n) => window.T[n](), name) };
  }

  // ---- on (the default) ----
  {
    const { p, errors, call } = await open();
    const ad = await call("adMedia");
    ok(`an <audio src> from the ad host → redirected to our one second (${ad.duration ? ad.duration.toFixed(2) : JSON.stringify(ad)} s, not the 5.3 s ad)`, ad.duration > 0.9 && ad.duration < 1.3);
    ok("…the ad server never saw the media request", hits("adstudio-assets.scdn.co", "/ad/campaign.mp3").every((s) => s.dest !== "audio"));
    const x = await call("adFetch");
    ok("a fetch/XHR to the same host is not touched (the real file, from the server)", x.status === 200 && x.bytes === LONG.length && hits("adstudio-assets.scdn.co").some((s) => s.dest === "empty"));
    const cdn = await call("cdnMedia");
    ok(`media from the audio CDN is not redirected (${cdn.duration ? cdn.duration.toFixed(2) : JSON.stringify(cdn)} s, the real file)`, cdn.duration > 5 && hits("audio-fa.scdn.co", "/audio/legacyfile").some((s) => s.dest === "audio"));
    ok("the leaderboard frame template is never requested", hits("open.spotifycdn.com", "/cdn/templates/leaderboard.html").length === 0);
    const sh = await call("shown");
    ok("ad boxes hidden (leaderboard iframe, ad card, Advertisement box, ad row); the rest of the page is not", sh.leaderboard === "none" && sh.card === "none" && sh.adbox === "none" && sh.adrow === "none" && sh.np !== "none");
    const looks = await call("looks");
    ok("HTMLMediaElement.prototype.play still prints as native", looks.play === "function play() { [native code] }");
    const plain = await call("plainNoBar");
    ok("a plain file while no ad is announced plays on (a legacy track)", plain.currentTime > 0.5 && plain.currentTime < plain.duration - 0.5 && plain.ended === false && plain.muted === false);
    const music = await call("musicBlob");
    ok("blob: music is never touched, even with the ad bar present", music.currentTime > 0.5 && music.currentTime < music.duration - 0.5 && music.ended === false && music.muted === false);
    const skip = await call("skipPlain");
    ok(`a plain file + the ad bar → skipped to its end (${skip.currentTime.toFixed(2)}/${skip.duration.toFixed(2)}, ended ${skip.ended})`, skip.ended === true || skip.currentTime >= skip.duration - 0.3);
    ok("no error in the page", errors.length === 0);
    await p.close();
  }

  // ---- switch off ----
  await sw.evaluate(async () => { await chrome.storage.local.set({ features: { spotify: false } }); await applyState(); await syncScriptlets(); });
  ok("features.spotify: false → the ruleset and both page parts are gone", !(await rulesets()).includes("spotify_rules") && !(await ids()).includes("sa-spotify") && !(await ids()).includes("sa-spotify-css"));
  {
    const { p, call } = await open();
    const ad = await call("adMedia");
    ok("off: the ad host's media is the real file, from the server", ad.duration > 5 && hits("adstudio-assets.scdn.co").some((s) => s.dest === "audio"));
    ok("off: the leaderboard frame is requested", hits("open.spotifycdn.com", "/cdn/templates/leaderboard.html").length > 0);
    const sh = await call("shown");
    // the lists' own cosmetic rules (EasyList: #leaderboard-ad-element, [aria-label="Advertisement"]) are a different
    // mechanism and stay; the row only our stylesheet hides must be back
    ok("off: what only our stylesheet hid is back (the ad row)", sh.adrow !== "none" && sh.np !== "none")
    const skip = await call("skipPlain");
    ok("off: an ad bar changes nothing (no skip)", skip.ended === false && skip.currentTime < skip.duration - 0.5);
    await p.close();
  }

  // ---- the site allowed (switch on again) ----
  await sw.evaluate(async () => { await chrome.storage.local.set({ features: { spotify: true } }); await applyState(); await setAllowHost("open.spotify.com", true); await syncScriptlets(); });
  {
    const { p, call } = await open();
    const ad = await call("adMedia");
    ok("allowed site: the real ad file passes (our rule is under the allow rule)", ad.duration > 5);
    const sh = await call("shown");
    ok("allowed site: our stylesheet is not there (the ad row shows)", sh.adrow !== "none");
    const skip = await call("skipPlain");
    ok("allowed site: no skip", skip.ended === false && skip.currentTime < skip.duration - 0.5);
    await p.close();
  }
} finally {
  await ctx.close(); srv.close();
  rmSync(profile, { recursive: true, force: true }); rmSync(tmp, { recursive: true, force: true });
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
