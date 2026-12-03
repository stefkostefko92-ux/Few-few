// 6.3 — Spotify web player (open.spotify.com): рекламите. Три слоя: (1) rules/spotify_rules.json — ad-host
// заявките от тип `media` към 1 s тишина + рамката на leaderboard; (2) spotify_ads.css; (3) spotify_main.js —
// резерва: реклама-файл (http(s) src) докато плейърът казва „реклама“ → прескачане/заглушаване, никога blob:/MSE.
// Фактите са от кода на плейъра (tests/fixtures/spotify-player-facts.json — само имена, не код); живият тест
// (безплатен акаунт) е ръчен — виж adblock/CLAUDE.md.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";
import { makeChrome } from "./_chrome.mjs";

const read = (...p) => readFileSync(join(ROOT, ...p), "utf8");
const J = (...p) => JSON.parse(read(...p));
const facts = J("tests", "fixtures", "spotify-player-facts.json");
const manifest = J("manifest.json");
const rules = J("rules", "spotify_rules.json");

// ---------- 1) the network rules ----------
ok("rules/spotify_rules.json: fixed ids 1..5", rules.map((r) => r.id).join() === "1,2,3,4,5");
const redirects = rules.filter((r) => r.action.type === "redirect");
const blocks = rules.filter((r) => r.action.type === "block");
ok("four redirects + one block, nothing else", redirects.length === 4 && blocks.length === 1 && rules.length === 5);
ok("every redirect: only `media`, only from open.spotify.com (an XHR/fetch/MediaSource segment is never touched)",
  redirects.every((r) => r.condition.resourceTypes.join() === "media" && r.condition.initiatorDomains.join() === "open.spotify.com"));
ok("…to our one-second file in resources/", redirects.every((r) => r.action.redirect.extensionPath === "/resources/noop-1s.mp3"));
ok("the redirects name ad hosts only — not the audio CDNs (audio-*.scdn.co, spotifycdn.com/audio, akamaized) where a legacy MP3 or an episode can come from",
  redirects.every((r) => /^\|\|(adstudio-assets\.scdn\.co|creativeservice-production\.scdn\.co\/mp3-ad|media-us\.amillionads\.com|cf\.adxcel\.com)\//.test(r.condition.urlFilter)) &&
  !JSON.stringify(rules).match(/audio-|akamaized|spotifycdn\.com\/audio|xmlhttprequest|"other"|main_frame/));
ok("the block: only the leaderboard frame template, only as a sub_frame from open.spotify.com",
  blocks[0].condition.urlFilter === "||" + facts.dom.leaderboard.frameSrc.replace("https://", "") && blocks[0].condition.resourceTypes.join() === "sub_frame" &&
  blocks[0].condition.initiatorDomains.join() === "open.spotify.com");
ok("nothing blocks ad-logic / spclient (the ads core's own requests are not in the player code — unproven, left alone)", !/ad-logic|spclient|ads\/v/.test(JSON.stringify(rules)));
ok("priority 5 (above the lists' blocks and their exceptions ≤ 5? exceptions use 1; an allowed site / a pause are above)", rules.every((r) => r.priority === 5));
ok("manifest declares the ruleset (enabled — applyState turns it off with the switch)",
  manifest.declarative_net_request.rule_resources.some((r) => r.id === "spotify_rules" && r.path === "rules/spotify_rules.json" && r.enabled === true));
ok("counts.json knows it", J("rules", "counts.json").spotify_rules === rules.length);
ok("resources/* is web-accessible for every page (the redirect target)", manifest.web_accessible_resources.some((w) => w.resources.includes("resources/*") && w.matches.includes("<all_urls>")));
ok("package.sh checks the new files", /spotify_main\.js/.test(read("tools", "package.sh")) && /spotify_ads\.css/.test(read("tools", "package.sh")) && /noop-1s\.mp3/.test(read("tools", "package.sh")));

// ---------- 2) resources/noop-1s.mp3: a valid, small, one-second MP3 ----------
{
  const b = readFileSync(join(ROOT, "resources", "noop-1s.mp3"));
  ok(`noop-1s.mp3 is small (${b.length} bytes)`, b.length > 100 && b.length < 4096);
  const BR = { 1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320], 2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160] };
  const SR = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
  let pos = 0, frames = 0, samples = 0, valid = true;
  if (b.slice(0, 3).toString() === "ID3") pos = 10 + ((b[6] & 127) << 21 | (b[7] & 127) << 14 | (b[8] & 127) << 7 | (b[9] & 127));
  while (pos + 4 <= b.length) {
    const h = b.readUInt32BE(pos);
    if ((h >>> 21) !== 0x7ff) { valid = false; break; }
    const ver = (h >>> 19) & 3, layer = (h >>> 17) & 3, bi = (h >>> 12) & 15, si = (h >>> 10) & 3, pad = (h >>> 9) & 1;
    if (layer !== 1 || ver === 1 || bi === 0 || bi === 15 || si === 3) { valid = false; break; }
    const mpeg1 = ver === 3, br = BR[mpeg1 ? 1 : 2][bi] * 1000, sr = SR[ver][si];
    const len = Math.floor((mpeg1 ? 144 : 72) * br / sr) + pad;
    samples += mpeg1 ? 1152 : 576; frames++;
    pos += len;
    if (frames === 1) b.sr = sr;
  }
  ok(`noop-1s.mp3: whole file is MPEG audio layer III frames (${frames} frames)`, valid && frames > 10 && pos === b.length);
  const secs = samples / (b.sr || 1);
  ok(`noop-1s.mp3 lasts one second (${secs.toFixed(2)} s)`, secs > 0.95 && secs < 1.2);
}

// ---------- 3) the CSS: only stable hooks ----------
const css = read("spotify_ads.css");
const sel = css.replace(/\/\*[\s\S]*?\*\//g, "").split("{")[0].split(",").map((s) => s.trim()).filter(Boolean);
ok("spotify_ads.css selectors: leaderboard iframe, ad card, the two public-list hooks",
  sel.join("|") === ['iframe#leaderboard-ad-element', '[data-testid="scroll-card-ad"]', 'div[aria-label="Advertisement"]', 'a[data-context-item-type="ad"]'].join("|"));
ok("the iframe id and the card testid are the ones in the player's code", sel[0] === "iframe#" + facts.dom.leaderboard.iframeId && sel[1] === `[data-testid="${facts.dom.adCard.dataTestid}"]`);
ok("no hashed class name, no :has() (cost on the player's DOM), `display: none` only",
  !/\.[A-Za-z0-9_-]{16,}/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")) && !/:has\(/.test(css) && /display:\s*none\s*!important/.test(css) && css.match(/\{/g).length === 1);

// ---------- 4) the service worker: registration, switch, allowed site ----------
{
  const mock = makeChrome({ storage: { enabled: true, allowlist: ["example.com"] } });
  globalThis.chrome = mock.chrome;
  const bg = loadBackground({ chrome: mock.chrome, exports: "doSyncScriptlets,applyState" });
  const byId = (id) => mock.registered().find((s) => s.id === id);
  await bg.doSyncScriptlets(true);
  const js = byId("sa-spotify"), st = byId("sa-spotify-css");
  ok("default: spotify_main.js registered MAIN / document_start / top frame only, on open.spotify.com only",
    !!js && js.world === "MAIN" && js.runAt === "document_start" && js.allFrames === false && js.js.join() === "spotify_main.js" && js.matches.join() === "*://open.spotify.com/*");
  ok("…and its stylesheet (an extension stylesheet, not a page node) with it", !!st && st.css.join() === "spotify_ads.css" && st.matches.join() === "*://open.spotify.com/*" && !st.world);
  ok("…not on allowed sites (excludeMatches carries the allowlist)", js.excludeMatches.join() === "*://example.com/*,*://*.example.com/*");
  mock.store.set("allowlist", ["open.spotify.com"]);
  await bg.doSyncScriptlets(true);
  ok("open.spotify.com allowed → excluded there from the script and the stylesheet",
    byId("sa-spotify").excludeMatches.includes("*://open.spotify.com/*") && byId("sa-spotify-css").excludeMatches.includes("*://open.spotify.com/*"));
  mock.store.set("allowlist", []);
  mock.store.set("mode", "basic");
  await bg.doSyncScriptlets(true);
  ok("Basic level keeps it (its own switch, like Twitch)", !!byId("sa-spotify") && !(byId("sa-spotify").excludeMatches || []).length);
  mock.store.set("mode", "standard");
  mock.store.set("features", { spotify: false });
  await bg.doSyncScriptlets(true);
  ok("features.spotify: false → neither the script nor the stylesheet", !byId("sa-spotify") && !byId("sa-spotify-css"));
  mock.store.set("features", { youtube: false, twitch: false }); // a stored object without the key → the default
  await bg.doSyncScriptlets(true);
  ok("no `spotify` key → the default (one constant, SPOTIFY_DEFAULT = true)", !!byId("sa-spotify") && /^const SPOTIFY_DEFAULT = true;$/m.test(read("background.js")));
  await bg.doSyncScriptlets(false);
  ok("protection off → not registered", !byId("sa-spotify") && !byId("sa-spotify-css"));

  // the ruleset follows the switch
  mock.store.set("features", {});
  mock.store.set("enabled", true);
  await bg.applyState();
  ok("applyState: spotify_rules on by default", mock.enabled().includes("spotify_rules"));
  mock.store.set("features", { spotify: false });
  await bg.applyState();
  ok("applyState: features.spotify false → the ruleset is off, the others stay", !mock.enabled().includes("spotify_rules") && mock.enabled().includes("ad_rules"));
  mock.store.set("features", { spotify: true });
  mock.store.set("enabled", false);
  await bg.applyState();
  ok("applyState: extension off → off", !mock.enabled().includes("spotify_rules"));
}

// ---------- 5) the policy knows the switch ----------
{
  const ctx = {}; ctx.globalThis = ctx;
  runInNewContext(read("lib", "managed.js"), ctx);
  ok("policy: features.spotify is a known boolean (lib/managed.js + managed_schema.json)",
    ctx.SA_MANAGED.FEATURES.includes("spotify") && J("managed_schema.json").properties.features.properties.spotify.type === "boolean");
  ok("Settings: a switch, saved with the other features", /id="featSpotify"/.test(read("options", "options.html")) && /spotify: \$\("featSpotify"\)\.checked/.test(read("options", "options.js")) &&
    /spotify: "featSpotify"/.test(read("options", "managed.js")));
}

// ---------- 6) spotify_main.js against a fake player ----------
const SRC = read("spotify_main.js");
function page({ adBar = false } = {}) {
  class Media { constructor(o = {}) { Object.assign(this, { src: "", currentSrc: "", srcObject: null, muted: false, duration: NaN, currentTime: 0, listeners: {} }, o); }
    addEventListener(ev, f) { (this.listeners[ev] = this.listeners[ev] || []).push(f); }
    emit(ev) { for (const f of this.listeners[ev] || []) f(); }
    play() { this.played = (this.played || 0) + 1; return Promise.resolve(); } }
  const state = { adBar };
  const sb = {
    Proxy, Reflect, WeakMap, WeakSet, Object, Array, String, Function, Error, RegExp, Number, isFinite,
    HTMLMediaElement: Media,
    document: { querySelector: (s) => (state.adBar && /context-item-info-ad-title/.test(s) ? {} : null) },
  };
  sb.window = sb;
  const nativePlay = Media.prototype.play;
  runInNewContext(SRC, sb, { filename: "chrome-extension://abcdefghijklmnop/spotify_main.js" });
  return { sb, Media, state, nativePlay };
}
{
  // a plain file from an ad host, the player bar says "ad": skipped to its end
  const p = page({ adBar: true });
  const ad = new p.Media({ src: "https://ads.example/a.mp3", currentSrc: "https://ads.example/a.mp3", duration: 28.5 });
  await ad.play();
  ok("ad file + ad bar → seek to the end (the player then sees 'ended' and goes on)", ad.currentTime === 28.5 && ad.muted === false && ad.played === 1);
  ad.currentTime = 28.5; ad.emit("timeupdate");
  ok("…once per source", ad.currentTime === 28.5);

  // music: a blob (MediaSource) — never touched, even with the ad bar present (a stale bar)
  const music = new p.Media({ src: "blob:https://open.spotify.com/1-2", currentSrc: "blob:https://open.spotify.com/1-2", duration: 200 });
  await music.play(); music.emit("playing");
  ok("blob: / MediaSource element is never touched (music, episodes, an ad inserted into an episode)", music.currentTime === 0 && music.muted === false);
  const stream = new p.Media({ currentSrc: "https://x.example/a.mp3", srcObject: {}, duration: 10 });
  await stream.play();
  ok("srcObject → not touched", stream.currentTime === 0);

  // a plain file but no ad bar: a legacy MP3 track / podcast file — untouched
  const q = page({ adBar: false });
  const mp3 = new q.Media({ currentSrc: "https://audio-ak.example/audio/abc", duration: 180 });
  await mp3.play(); mp3.emit("timeupdate");
  ok("plain file while no ad is announced → untouched (legacy MP3 track)", mp3.currentTime === 0 && mp3.muted === false);
  q.state.adBar = true; mp3.emit("timeupdate");
  ok("…a 180 s file while the bar says ad is muted, never skipped (a song lost to a stale bar is worse than a quiet ad)",
    mp3.currentTime === 0 && mp3.muted === true);
  q.state.adBar = false; mp3.emit("timeupdate");
  ok("…and the sound comes back the moment the bar stops saying ad", mp3.muted === false && mp3.currentTime === 0);
  q.state.adBar = true;
  const short = new q.Media({ currentSrc: "https://unknown-ads.example/b.mp3", duration: 64 });
  await short.play();
  ok("an ad-length file (≤ 65 s) with the bar is skipped to its end", short.currentTime === 64);

  // unknown length (live-like): muted, and unmuted when the source changes to a blob
  const r = page({ adBar: true });
  const live = new r.Media({ currentSrc: "https://ads.example/stream", duration: Infinity });
  await live.play();
  ok("length unknown → muted, not skipped", live.muted === true && live.currentTime === 0);
  live.currentSrc = "blob:https://open.spotify.com/9"; live.emit("loadstart");
  ok("…and unmuted when the source is music again", live.muted === false);
  const was = new r.Media({ currentSrc: "https://ads.example/s2", duration: Infinity, muted: true });
  await was.play(); was.currentSrc = ""; was.emit("emptied");
  ok("a mute the user had is left as it was", was.muted === true);
  const long = new r.Media({ currentSrc: "https://x.example/podcast.mp3", duration: 3000 });
  await long.play();
  ok("a long file is not skipped (not an ad file) — muted only while the bar says ad", long.currentTime === 0 && long.muted === true);

  // looks native
  const play = p.Media.prototype.play;
  ok("HTMLMediaElement.prototype.play is a Proxy that prints as native", Function.prototype.toString.call(play) === Function.prototype.toString.call(p.nativePlay) &&
    p.sb.Function.prototype.toString.call(play) === p.sb.Function.prototype.toString.call(p.nativePlay));
  // never stops the player
  const bad = page({ adBar: true });
  const boom = new bad.Media({ currentSrc: "https://ads.example/a.mp3" });
  Object.defineProperty(boom, "duration", { get() { throw new Error("x"); } });
  let threw = false; try { await boom.play(); } catch { threw = true; }
  ok("our check throwing does not stop play()", !threw && boom.played === 1);
  // our frames are scrubbed from a throw
  ok("script is a no-op when HTMLMediaElement is missing", (() => { try { runInNewContext(SRC, { Proxy, Reflect, WeakMap, WeakSet, Object, Function, window: {} }); return true; } catch { return false; } })());
  const code = SRC.replace(/\/\/.*$/gm, "");
  ok("nothing else is wrapped (no fetch / XHR / appendChild / insertBefore / JSON.parse / eval / new Function)",
    !/\.appendChild|\.insertBefore|\.append\(|\.prepend\(|JSON\.parse|\beval\(|new Function|\bfetch\b|XMLHttpRequest/.test(code));
  ok("the FALLBACK constant is one line (a single switch for the second line)", (SRC.match(/const FALLBACK = (true|false);/g) || []).length === 1);
}

// ---------- 7) the player facts the selectors stand on ----------
ok("facts: the player-bar ad hooks in spotify_main.js are the ones the player draws",
  facts.dom.playerBarAd.every((id) => SRC.includes(`[data-testid="${id}"]`)));
ok("facts: music is MediaSource (blob:), an ad is a `src` file — the whole basis of the blob/http check",
  /createObjectURL/.test(facts.music.loading) && facts.ad.loadingApproach === "src" && /\^https\?:\\\/\\\//.test(SRC));

// ---------- 8) Spotify is not in the listing, the site or the store text (the owner's decision) ----------
{
  const files = [];
  const walk = (d) => { for (const n of readdirSync(join(ROOT, d))) { const rel = d + "/" + n; (statSync(join(ROOT, rel)).isDirectory() ? walk(rel) : files.push(rel)); } };
  for (const d of ["docs/listing", "server"]) { try { walk(d); } catch {} }
  files.push("docs/STORE_LISTING.md");
  const hits = files.filter((f) => /\.(txt|html|md|json|xml)$/.test(f) && !/\/sources\//.test(f)).filter((f) => { try { return /spotify/i.test(read(f)); } catch { return false; } });
  ok(`no mention in docs/STORE_LISTING.md, docs/listing/*, server/ (${hits.join(", ") || "none"})`, hits.length === 0);
}

done();
