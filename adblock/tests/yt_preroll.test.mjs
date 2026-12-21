// Рекламата ПРЕДИ клипа (6.6.0). Доклад на собственика: „понякога клиповете не зареждат или точно преди тях
// се пуска 5–15 s реклама“. Три пътя водят до нея и всеки е тук:
//  1) отговор на плейъра, който минава покрай куките: адрес-обект, който дава друг адрес при второто четене,
//     Request от друга рамка, Shorts (reel_item_watch), рекламни полета в отговор на лента;
//  2) реклама, която все пак тръгва → клипът се зарежда на място ЕДИН път, от мястото си, никога в цикъл;
//  3) аварийният режим: до 6.5.1 един провален клип пускаше рекламите във всички раздели за 30 мин – 6 ч.
//     Сега: само за този клип; за всички — чак когато и други клипове се провалят.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";
import { makeChrome, sendMessage } from "./_chrome.mjs";
import { HOUR, ytTab, ytPage, fakePlayer, PLAYER_URL } from "./_youtube.mjs";

const MIN = 60 * 1000;
const ADS = { playabilityStatus: { status: "OK" }, streamingData: {}, adPlacements: [{ a: 1 }], adSlots: [{ s: 1 }], playerAds: [{ p: 1 }] };
const AD_FIELDS = /"adPlacements"|"adSlots"|"playerAds"/;
const X = "AAAAAAAAAAA", Y = "BBBBBBBBBB-", Z = "CCCCCCCCC_C";
const watch = (id) => "https://www.youtube.com/watch?v=" + id;

const REFUSED = { videoDetails: { videoId: X, lengthSeconds: "212" }, playabilityStatus: { status: "UNPLAYABLE", errorScreen: { playerErrorMessageRenderer: { subreason: { runs: [
  { text: "Learn more", navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: "https://support.google.com/youtube/answer/3037019", webPageType: "WEB_PAGE_TYPE_UNKNOWN" } } } } ] } } } } };

// ---------- 1) отговорът не минава покрай куките ----------
// an address object that answers differently on its second read (uBO matches the garbage first read: /^\W+$/)
const shifty = (second) => { let reads = 0; return { toString() { reads++; return reads > 1 ? second : "//"; }, reads: () => reads }; };
{
  const p = ytPage([ADS]);
  const url = { n: 0, toString() { this.n++; return PLAYER_URL; } };
  const text = await (await p.sb.fetch(url, { method: "POST", body: "{}" })).text();
  ok("fetch(address object): cleaned, and the object is read exactly once — as the native does", !AD_FIELDS.test(text) && url.n === 1);
}
{
  const p = ytPage([ADS]);
  const u = shifty(PLAYER_URL);
  await p.sb.fetch(u, { method: "POST", body: "{}" });
  ok(`fetch(object with a second address): what we looked at is what was asked for (${p.calls[0].url}), one read`, p.calls[0].url === "//" && u.reads() === 1);
}
{
  const p = ytPage([]);
  const x = new p.sb.XMLHttpRequest();
  const u = shifty(PLAYER_URL);
  x.open("POST", u); x.send("{}");
  ok("XHR open(object with a second address): the same — the address we classified is the one opened, one read", p.sent[0].url === "//" && u.reads() === 1);
  const y = new p.sb.XMLHttpRequest();
  y.open("POST", { toString: () => PLAYER_URL }); y.send("{}"); y._text = JSON.stringify(ADS);
  ok("XHR open(address object): the answer is cleaned", !AD_FIELDS.test(y.responseText));
}
{
  // a Request made in another frame is a Request too (the native accepts it), but not `instanceof` ours
  const other = ytPage([]);
  const p = ytPage([ADS]);
  const text = await (await p.sb.fetch(new other.Req(PLAYER_URL, { method: "POST", body: "{}" }))).text();
  ok("fetch(Request from another frame): cleaned", !AD_FIELDS.test(text));
  const q = ytPage([ADS]);
  fakePlayer(q, { resp: { videoDetails: { videoId: "vid1" }, playabilityStatus: REFUSED.playabilityStatus } }); q.tick();
  await q.sb.fetch(new other.Req(PLAYER_URL, { method: "POST", body: q.playerBody() }));
  ok("…and carries the request shape after a refusal, like one of our own", q.calls[0].body.params === "oAEBogYBLg");
}
{
  const p = ytPage([{ playerResponse: ADS }]);
  const text = await (await p.call("https://www.youtube.com/youtubei/v1/reel/reel_item_watch?prettyPrint=false")).text();
  ok("Shorts: reel_item_watch (the answer that starts a short) carries no ads", !AD_FIELDS.test(text) && /"streamingData"/.test(text));
  const q = ytPage([{ entries: [{ command: { reelWatchEndpoint: { videoId: "a" } }, unserializedPrefetchData: { playerResponse: ADS } }] }]);
  const t2 = await (await q.call("https://www.youtube.com/youtubei/v1/reel/reel_watch_sequence?prettyPrint=false")).text();
  ok("Shorts: a player answer prefetched inside the reel sequence carries no ads either", !AD_FIELDS.test(t2) && /"videoId":"a"/.test(t2));
}
{
  const p = ytPage([]);
  let err = null;
  try { await p.sb.fetch({ toString() { throw new Error("page's own"); } }); } catch (e) { err = e; }
  ok("fetch(object that throws): the page gets its own error, we do not break the call", !!err || p.calls.length === 1);
}

// ---------- 1b) празна рамка: куките идват от родителя, не втори комплект ----------
{
  let asked = 0;
  const p = ytPage([], {}, { protocol: "about:", host: "", path: "blank", search: "", pre: (sb) => {
    sb.__fetch = sb.fetch;
    sb.frameElement = { get contentWindow() { asked++; return sb; } };
  } });
  ok("a blank frame asks its parent's hooked getter once and installs nothing of its own (one toString map, no double hooks)",
    asked === 1 && p.sb.fetch === p.sb.__fetch && p.sb.__intervals.length === 0);
  const q = ytPage([], {}, { protocol: "about:", host: "", path: "blank", search: "", pre: (sb) => { sb.__fetch = sb.fetch; sb.frameElement = null; } });
  ok("a blank frame with no reachable parent (sandboxed): nothing, no error", q.sb.fetch === q.sb.__fetch);
}

// ---------- 2) реклама, която все пак тръгна ----------
const clip = (id, extra = {}) => Object.assign({ videoDetails: { videoId: id, lengthSeconds: "212" }, playabilityStatus: { status: "OK" } }, extra);
{
  const p = ytPage([]);
  const st = { resp: clip("vid1", { adPlacements: [{ a: 1 }] }), ad: false, prog: { current: 0, duration: 212 } };
  const mp = fakePlayer(p, st);
  p.tick(4);
  ok("pre-roll: ad fields alone (no ad on screen) → nothing", mp.loads.length === 0);
  st.ad = true; st.prog = { current: 1, duration: 15 }; p.tick(1);
  ok("pre-roll: an ad on screen → the clip is loaded again in place, once, from its start", mp.loads.length === 1 && mp.loads[0].join() === "vid1,0");
  ok("pre-roll: …youtube_skip hears it (its clocks start again)", p.events.map((e) => e.type).join() === "tbab-yt-retry");
  st.resp = clip("vid1"); p.tick(30);
  ok("pre-roll: the ad is still there after that → no second try (never a loop)", mp.loads.length === 1);
  await p.call(p.PLAYER, p.playerBody());
  ok("pre-roll: the request goes out as YouTube built it (no shape: nothing refused, nothing stuck)", JSON.stringify(p.calls[0].body) === p.playerBody());
  st.ad = false; st.resp = clip("vid2"); st.prog = { current: 0, duration: 100 }; p.tick(2);
  st.ad = true; p.tick(1);
  ok("pre-roll: the next clip has its own try", mp.loads.length === 2 && mp.loads[1][0] === "vid2");
}
{
  const p = ytPage([]);
  const st = { resp: clip("vid1"), ad: false, prog: { current: 0, duration: 212 } };
  const mp = fakePlayer(p, st);
  for (let s = 1; s <= 80; s++) { st.prog = { current: s, duration: 212 }; p.tick(2); }
  st.ad = true; st.prog = { current: 1, duration: 20 }; p.tick(1);
  ok(`mid-roll: loaded again from where the clip was, not from the start (${JSON.stringify(mp.loads)})`, mp.loads.length === 1 && mp.loads[0][1] >= 79 && mp.loads[0][1] <= 80);
}
{
  const p = ytPage([]);
  const st = { resp: clip("vid1"), ad: true, stats: { debug_info: "SSAP, AD 1/1 s:8", resolution: "1280x720" }, prog: { current: 2, duration: 15 } };
  const mp = fakePlayer(p, st);
  p.tick(1);
  ok("an ad stitched into the stream is jumped, not reloaded", mp.seeks.join() === "15" && mp.loads.length === 0);
  const q = ytPage([]);
  q.sb.ytInitialData = { topbar: { desktopTopbarRenderer: { logo: { topbarLogoRenderer: { iconImage: { iconType: "YOUTUBE_PREMIUM_LOGO" } } } } } };
  const mq = fakePlayer(q, { resp: clip("vid1"), ad: true }); q.tick(4);
  ok("Premium: no reload", mq.loads.length === 0);
}
{
  // it shows Skip while an ad runs: YouTube ignores a scripted click, the person must be able to press it
  const css = readFileSync(join(ROOT, "youtube_ads.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  const lines = css.split(/[,{]/).map((x) => x.trim()).filter((x) => /\.video-ads\.ytp-ad-module/.test(x));
  ok("youtube_ads.css: the ad module (Skip) is hidden only while no ad runs", lines.length === 1 && /\.html5-video-player:not\(\.ad-showing\) \.video-ads\.ytp-ad-module$/.test(lines[0]));
}

// ---------- 2b) изчерпаните опити се казват веднага ----------
const STUCK = (id) => ({ resp: clip(id), buffering: true, prog: { current: 0, duration: 212 }, stats: { debug_info: "s:5", resolution: "0x0", buffer_health_seconds: "0.00 s" } });
const seen = (p, name) => p.events.filter((e) => e.type === "tbab-yt-" + name).length;
{
  const p = ytPage([]);
  const st = STUCK(X); const mp = fakePlayer(p, st);
  let ticks = 0;
  while (!seen(p, "spent") && ticks < 200) { p.tick(1); ticks++; if (mp.loads.length && st.resp.n !== mp.loads.length) st.resp = Object.assign(clip(X), { n: mp.loads.length }); }
  ok(`stuck, the player says nothing: three shapes, then "spent" after ${ticks / 2} s (10 s the first time, 6 s each next; was 10 s each and 25 s more)`,
    mp.loads.length === 3 && ticks / 2 >= 25 && ticks / 2 <= 32);
}
{
  // the reloaded document: the shapes are known not to help this clip → straight to "spent"
  const now = 1_800_000_000_000;
  const p = ytPage([], {}, { search: "?v=" + X, session: { ytps_sp: X + ":" + (now - 30 * 1000) } });
  const st = STUCK(X); const mp = fakePlayer(p, st);
  p.tick(1); p.inPage('new Map().has("onSnackbarMessage")'); p.tick(3);
  ok("stuck again right after the reload: no shape is tried twice, \"spent\" at once", mp.loads.length === 0 && seen(p, "spent") === 1);
  const q = ytPage([], {}, { search: "?v=" + Y, session: { ytps_sp: X + ":" + (now - 30 * 1000) } });
  const sq = STUCK(Y); const mq = fakePlayer(q, sq);
  q.tick(1); q.inPage('new Map().has("onSnackbarMessage")'); q.tick(3);
  ok("…another clip has its shapes", mq.loads.length === 1);
  const o = ytPage([], {}, { search: "?v=" + X, session: { ytps_sp: X + ":" + (now - 10 * MIN) } });
  const mo = fakePlayer(o, STUCK(X));
  o.tick(1); o.inPage('new Map().has("onSnackbarMessage")'); o.tick(3);
  ok("…and so has this one ten minutes later", mo.loads.length === 1);
}
{
  const p = ytPage([]);
  const st = { resp: REFUSED }; const mp = fakePlayer(p, st);
  for (let k = 0; k < 8; k++) { p.tick(20); st.resp = Object.assign({}, REFUSED); }
  ok(`refused after every try → "refused" (${mp.loads.length} tries, ${seen(p, "refused")} notes)`, mp.loads.length === 3 && seen(p, "refused") >= 1);
  const q = ytPage([]); fakePlayer(q, { resp: clip(X) }); q.tick(60);
  ok("a clip that plays: neither note", !seen(q, "spent") && !seen(q, "refused"));
}

// ---------- 3) youtube_skip: по-бързо, само за този клип ----------
const player = (...classes) => ({ classList: { contains: (c) => classes.includes(c) } });
const stalled = () => ({ muted: false, playbackRate: 1, currentTime: 0, duration: 600, paused: false, ended: false, readyState: 1 });
const stallTab = (opt = {}) => {
  const v = stalled();
  const t = ytTab(Object.assign({ now: 40 * HOUR, storage: { enabled: true }, href: watch(X), els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } }, opt));
  t.load("youtube_skip.js");
  const tick = (s) => { for (let i = 0; i < s; i++) { t.sb.__now += 1000; t.run(); } };
  return { t, v, tick };
};
const bypassAsked = (t) => t.messages.filter((m) => m.type === "ytBypass");
{
  const { t, tick } = stallTab();
  tick(6); t.signal("spent"); tick(3);
  ok("spent: 3 s later nothing yet (the last answer gets its chance)", t.sb.__reloads === 0);
  tick(3);
  ok("spent: a few seconds later the page is reloaded once (it was 25 s), and the clip is noted for the next document",
    t.sb.__reloads === 1 && String(t.session.ytps_sp || "").startsWith(X + ":"));
}
{
  const { t, v, tick } = stallTab();
  tick(3); t.signal("spent"); v.currentTime = 1; tick(1); v.currentTime = 2; tick(30);
  ok("spent, but then the clip starts → nothing", t.sb.__reloads === 0);
}
{
  const { t, tick } = stallTab({ session: { ytps_s1: String(40 * HOUR - MIN) } });
  tick(3); t.signal("spent"); tick(6);
  const m = bypassAsked(t);
  ok(`second strike → the bypass is asked for THIS clip (${JSON.stringify(m)})`, m.length === 1 && m[0].clip === X && m[0].reason === "stall" && t.sb.__reloads === 1);
}
{
  const t = ytTab({ now: 40 * HOUR, storage: { enabled: true }, href: watch(X) });
  t.load("youtube_skip.js"); t.run();
  t.signal("refused"); t.run();
  const m = bypassAsked(t);
  ok("refused with the ad-blocker page → at once, for this clip, reason enforcement (YouTube said it itself)", m.length === 1 && m[0].clip === X && m[0].reason === "enforcement" && t.sb.__reloads === 1);
}
{
  // another clip right after the first one's bypass: its own guard, not 90 s of a dead player
  const now = 40 * HOUR;
  const session = {};
  const dialog = { "ytd-enforcement-message-view-model": { textContent: "Ad blockers violate YouTube's Terms of Service" }, "tp-yt-iron-overlay-backdrop": [] };
  const a = ytTab({ now, storage: { enabled: true }, session, els: dialog, href: watch(X) }); a.load("youtube_skip.js");
  const b = ytTab({ now: now + 30 * 1000, storage: { enabled: true }, session, els: dialog, href: watch(Y) }); b.load("youtube_skip.js");
  ok("the next clip refused 30 s later → asked for too (the 90 s guard is per clip)", bypassAsked(a).length === 1 && bypassAsked(b).length === 1 && bypassAsked(b)[0].clip === Y);
  let more = 0;
  for (let k = 1; k <= 6; k++) { const c = ytTab({ now: now + 30 * 1000 + k * 91 * 1000, storage: { enabled: true }, session, els: dialog, href: watch(Y) }); c.load("youtube_skip.js"); more += c.sb.__reloads; }
  ok(`a dialog that stays on one clip: still at most two reloads (${1 + more})`, 1 + more <= 2);
}
{
  // the clip runs as a clean client; the next one must not
  const now = 40 * HOUR;
  const storage = { enabled: true, ytBypassUntil: now + 20 * MIN, ytBypassClips: [X] };
  const v = Object.assign(stalled(), { currentTime: 5, readyState: 4 });
  const mk = (href, st = storage) => { const t = ytTab({ now, storage: st, href, els: { ".html5-video-player": player("playing-mode"), "video.html5-main-video, video": v } }); t.load("youtube_skip.js"); return t; };
  const t = mk(watch(X)); t.run();
  ok("bypassed clip: it plays, nothing is reloaded", t.sb.__reloads === 0 && t.messages.length === 0);
  t.goTo("https://www.youtube.com/");
  ok("…home page from there: still nothing", t.sb.__reloads === 0);
  t.goTo(watch(Y));
  ok("…another clip in the same document (YouTube loads no new page) → one reload, so that it is protected again", t.sb.__reloads === 1);
  t.run(); t.run();
  ok("…once", t.sb.__reloads === 1);
  const n = mk(watch(Y)); n.run(); n.goTo(watch(Z)); n.goTo("https://www.youtube.com/");
  ok("a protected document does not reload for this", n.sb.__reloads === 0);
  // „Назад“ към отказания клип в защитен документ: втори отказ на същия клип щеше да отвори целия YouTube
  n.goTo(watch(X)); n.run();
  ok("…back to the bypassed clip → one reload as a clean client, no second bypass", n.sb.__reloads === 1 && bypassAsked(n).length === 0);
  const w = mk(watch(Y), { enabled: true, ytBypassUntil: now + 20 * MIN }); w.sb.__now = now;
  ok("…and under a bypass for all YouTube nothing reloads", w.sb.__reloads === 0);
  // 30 min for all YouTube, over while the tab is open: until 6.5.1 the tab went on without protection until F5
  const all = mk(watch(X), { enabled: true, ytBypassUntil: now + 5 * MIN });
  all.goTo(watch(Y));
  ok("bypass for all YouTube: the next clip plays as it is, no reload", all.sb.__reloads === 0);
  all.sb.__now += 6 * MIN; all.goTo(watch(Z));
  ok("…its time is over: the next clip reloads the page once and is protected again", all.sb.__reloads === 1);
}
{
  // „Try again now“ (popup) и клипът пак е отказан: веднага, не след 90 s мъртъв плейър; броячът почва отначало
  const now = 40 * HOUR;
  const session = { ytps_at: String(now - 20 * 1000), ytps_n: "2", ytps_c: X };
  const storage = { enabled: true, ytBypassUntil: now + 20 * MIN, ytBypassClips: [X] };
  const t = ytTab({ now, storage, session, href: watch(X) }); t.load("youtube_skip.js");
  t.change({ ytBypassUntil: { oldValue: storage.ytBypassUntil }, ytBypassClips: { oldValue: [X] } });
  const r = ytTab({ now: now + 1000, storage: { enabled: true }, session, href: watch(X), els: { "ytd-enforcement-message-view-model": { textContent: "x" }, "tp-yt-iron-overlay-backdrop": [] } });
  r.load("youtube_skip.js");
  ok("\"Try again now\" and refused again → the bypass is asked for at once", bypassAsked(r).length === 1);
}
{
  // клип X е разрешен в друг раздел; този защитен документ отива на него: зарежда го чист веднага, не след 25 s засядане,
  // и докато се разтовари, не иска нищо повече (вторият отказ на същия клип отваря целия YouTube)
  const now = 40 * HOUR;
  const { t, tick } = stallTab({ storage: { enabled: true, ytBypassUntil: now + 20 * MIN, ytBypassClips: [X] }, href: watch(Y) });
  t.goTo(watch(X));
  ok("a protected document that reaches the bypassed clip → reloaded as a clean client at once", t.sb.__reloads === 1);
  tick(27);
  ok("…and until it unloads nothing more is asked for", t.sb.__reloads === 1 && bypassAsked(t).length === 0);
}
{
  // the clean client does not start the clip either → it was never us
  const now = 40 * HOUR;
  const session = {};
  const storage = { enabled: true, ytBypassUntil: now + 25 * MIN, ytBypassClips: [X] };
  const { t, tick } = stallTab({ storage, session });
  tick(27);
  const m = t.messages.filter((x) => x.type === "ytBypassFailed");
  ok("bypassed and still nothing after 25 s → the bypass is given up, no reload", m.length === 1 && m[0].clip === X && t.sb.__reloads === 0);
  t.change({ ytBypassUntil: { oldValue: storage.ytBypassUntil }, ytBypassClips: { oldValue: [X] } });
  tick(60);
  ok("…and the clip is left alone after that: no reload, no new bypass", t.sb.__reloads === 0 && t.messages.length === 1);
  const again = stallTab({ session }); again.tick(60);
  ok("…also after an F5", again.t.sb.__reloads === 0 && again.t.messages.length === 0);
  // (Хромаджията) диалогът на YouTube върху същия клип заобикаляше това: нов bypass и още 25 s мъртъв плейър
  const els = { "ytd-enforcement-message-view-model": { textContent: "x" }, "tp-yt-iron-overlay-backdrop": [] };
  const at = again.t.sb.__now;
  const d = ytTab({ now: at, storage: { enabled: true }, session: { ...session }, href: watch(X), els }); d.load("youtube_skip.js"); d.run();
  ok("…nor for YouTube's dialog on it: it stays visible, no second bypass", d.sb.__reloads === 0 && bypassAsked(d).length === 0);
  const y = ytTab({ now: at, storage: { enabled: true }, session: { ...session }, href: watch(Y), els }); y.load("youtube_skip.js");
  ok("…another clip is not held back by it", bypassAsked(y).length === 1);
}
{
  // начална страница / канал: визуализация, която не тръгва, презареждаше страницата и после отваряше целия YouTube
  for (const href of ["https://www.youtube.com/", "https://www.youtube.com/@somechannel"]) {
    const { t, tick } = stallTab({ href }); tick(60);
    const e = ytTab({ storage: { enabled: true }, href, els: { ".ytp-error": { textContent: "An error occurred. (Playback ID: x)" } } });
    e.load("youtube_skip.js");
    for (let k = 0; k < 20; k++) { e.sb.__now += 1000; e.run(); }
    ok(`no clip in the address (${href.slice(23)}): a preview that does not start reloads nothing and opens nothing`, t.sb.__reloads === 0 && bypassAsked(t).length === 0 && e.sb.__reloads === 0 && bypassAsked(e).length === 0);
  }
}
{
  // sessionStorage е и на страницата: нито един ключ с наше име
  const src = ["youtube_skip.js", "youtube_main.js", "youtube_loader.js"].map((f) => readFileSync(join(ROOT, f), "utf8")).join("\n");
  const names = [...new Set(src.match(/\bytps_[a-z0-9]+/g))].sort();
  ok(`the notes in the page's sessionStorage carry no name of ours (${names.join(", ")})`, names.length === 8 && !/["'`]tbab_/.test(src));
}
{
  const v = Object.assign(stalled(), { currentTime: 3, readyState: 4 });
  let cls = "ad-showing";
  const t = ytTab({ now: 40 * HOUR, storage: { enabled: true }, href: watch(X), els: {} });
  t.sb.document.querySelector = (sel) => (sel === ".html5-video-player" ? player(cls) : sel.startsWith("video") ? v : null);
  t.load("youtube_skip.js"); t.sb.__now += 600; t.signal("retry"); cls = "playing-mode"; t.run();
  ok(`log: a retry while an ad was on screen is "ad-retry" (${t.events.map((e) => e.k)})`, t.events[0].k === "ad-retry" && v.muted === false);
}

// ---------- 4) SW: колко широк е аварийният режим ----------
const mock = makeChrome({ storage: { enabled: true } }); // background.js loads once per process; boot() = a clean profile
globalThis.chrome = mock.chrome;
loadBackground({ chrome: mock.chrome });
const boot = async (storage = {}) => {
  mock.store.clear();
  for (const [k, v] of Object.entries(Object.assign({ enabled: true }, storage))) mock.store.set(k, v);
  await mock.chrome.declarativeNetRequest.updateDynamicRules({ removeRuleIds: mock.dynamic().map((r) => r.id) });
  await mock.chrome.scripting.unregisterContentScripts({ ids: mock.registered().map((s) => s.id) });
  const settle = () => new Promise((r) => setTimeout(r, 40));
  const ask = async (msg, id = X) => { const r = await sendMessage(mock.listeners, msg, { id: "test-ext", url: watch(id) }); await settle(); return r; };
  const until = () => Number(mock.store.get("ytBypassUntil")) || 0;
  const rule = () => mock.dynamic().find((r) => r.id === 70000);
  const reg = (id) => mock.registered().find((s) => s.id === id);
  return { mock, ask, settle, until, rule, reg, log: () => mock.store.get("ytLog") || [], ago: (min) => mock.store.set("ytBypassPast", (mock.store.get("ytBypassPast") || []).map((t) => t - min * MIN)) };
};
const minutes = (b) => Math.round((b.until() - Date.now()) / MIN);
const covers = (rule, url) => { const c = rule.condition; return !c.regexFilter || new RegExp(c.regexFilter).test(url); };
{
  const b = await boot();
  const r = await b.ask({ type: "ytBypass", reason: "stall", clip: X });
  ok("first failure → 30 min for this clip only", r && r.ok && minutes(b) === 30 && JSON.stringify(b.mock.store.get("ytBypassClips")) === JSON.stringify([X]));
  const rule = b.rule();
  ok("…the allow rule opens only pages of that clip (watch, embed, shorts), case-sensitive",
    !!rule && rule.condition.isUrlFilterCaseSensitive === true && covers(rule, watch(X)) && covers(rule, "https://www.youtube.com/embed/" + X + "?rel=0") && covers(rule, "https://www.youtube.com/shorts/" + X) && !covers(rule, watch(Y)) && !covers(rule, "https://www.youtube.com/"));
  const yt = b.reg("sa-youtube"), css = b.reg("sa-youtube-css"), main = b.reg("sa-scriptlets");
  ok("…youtube_main, youtube_ads.css and the scriptlets stay registered and skip only that clip's pages",
    [yt, css, main].every((s) => s && s.excludeMatches.some((m) => m === `*://*.youtube.com/*v=${X}*`) && s.excludeMatches.some((m) => m === `*://*.youtube-nocookie.com/*/${X}*`) && !s.excludeMatches.includes("*://*.youtube.com/*")));
  ok("…youtube_main runs in blank frames of YouTube too (matchOriginAsFallback), the stylesheet does not", yt.matchOriginAsFallback === true && !css.matchOriginAsFallback);
  ok("log: says it was for one clip, and never which", b.log().at(-1).k === "bypass-clip" && b.log().at(-1).r === "stall" && !JSON.stringify(b.log()).includes(X));
  // the scripts are changed in place: unregister + register left every YouTube tab opened meanwhile without protection
  await b.mock.chrome.storage.local.remove("ytBypassUntil"); await syncScriptlets(); await b.settle();
  const before = mock.calls.unregistered.length, n = mock.calls.updated.length;
  mock.store.set("ytBypassUntil", Date.now() + 30 * MIN); await syncScriptlets(); await b.settle();
  ok("…changed in place, nothing is unregistered meanwhile", mock.calls.unregistered.length === before && mock.calls.updated.length === n + 1 && b.reg("sa-youtube").excludeMatches.length === 4);
  const st = await sendMessage(b.mock.listeners, { type: "getStats", tabUrl: watch(X) });
  const other = await sendMessage(b.mock.listeners, { type: "getStats", tabUrl: watch(Y) });
  ok("popup: told on that clip's tab (one video), nothing on another clip's", st.ytBypass && st.ytBypass.clip === true && st.ytBypass.until === b.until() && other.ytBypass === null);

  await b.ask({ type: "ytBypass", reason: "stall", clip: Y }, Y);
  ok("a second clip within the hour (stall) → that clip too, still not all of YouTube", JSON.stringify(b.mock.store.get("ytBypassClips")) === JSON.stringify([X, Y]) && covers(b.rule(), watch(Y)) && !covers(b.rule(), watch(Z)));
  await b.ask({ type: "ytBypass", reason: "stall", clip: Z }, Z);
  ok("a third → all of YouTube for 30 min", !b.mock.store.has("ytBypassClips") && minutes(b) === 30 && covers(b.rule(), "https://www.youtube.com/") && !b.reg("sa-youtube") && b.log().at(-1).k === "bypass");
  await sendMessage(b.mock.listeners, { type: "ytBypassEnd" }); await b.settle();
  ok("ended by the user: rule gone, scripts back without exclusions", !b.rule() && b.reg("sa-youtube") && !(b.reg("sa-youtube").excludeMatches || []).length);
}
{
  const b = await boot();
  await b.ask({ type: "ytBypass", reason: "enforcement", clip: X });
  ok("YouTube's own dialog, first time → that clip only, 30 min (it was 6 h for everything)", minutes(b) === 30 && (b.mock.store.get("ytBypassClips") || []).join() === X);
  await b.ask({ type: "ytBypass", reason: "enforcement", clip: X });
  ok("the same clip refused as a clean client → all of YouTube, 30 min", !b.mock.store.has("ytBypassClips") && minutes(b) === 30);
  await b.ask({ type: "ytBypass", reason: "enforcement", clip: Y }, Y);
  ok("the third refusal in six hours → six hours, as before", minutes(b) === 360 && !b.mock.store.has("ytBypassClips"));
}
{
  const b = await boot();
  await b.ask({ type: "ytBypass", reason: "playback", clip: X });
  await sendMessage(b.mock.listeners, { type: "ytBypassEnd" }); await b.settle();
  b.ago(90);
  await b.ask({ type: "ytBypass", reason: "playback", clip: Y }, Y);
  ok("a refusal 90 min after the last one is a new story → the clip only", (b.mock.store.get("ytBypassClips") || []).join() === Y && minutes(b) === 30);
}
{
  const b = await boot();
  await b.ask({ type: "ytBypass", reason: "stall" });
  ok("no clip in the address (a Shorts feed, a live page) → all of YouTube, 30 min, whatever the reason", !b.mock.store.has("ytBypassClips") && minutes(b) === 30);
  await b.ask({ type: "ytBypass", reason: "stall", clip: "x*" }, "x");
  ok("a clip id that is not one never reaches a pattern", !JSON.stringify([b.rule(), b.mock.registered()]).includes("x*"));
}
{
  const b = await boot();
  await b.ask({ type: "ytBypass", reason: "stall", clip: X });
  await b.ask({ type: "ytBypassFailed", clip: Y }, Y);
  ok("\"did not help\" about another clip ends nothing", b.until() > 0);
  await b.ask({ type: "ytBypassFailed", clip: X });
  ok("\"did not help\" → the bypass ends at once and is not counted against YouTube", b.until() === 0 && !b.rule() && b.log().at(-1).k === "bypass-end" && b.log().at(-1).r === "useless" && (b.mock.store.get("ytBypassPast") || []).length === 0);
  // (Хромаджията) два клипа: пада само този, който не тръгва и чист
  await b.ask({ type: "ytBypass", reason: "stall", clip: X });
  await b.ask({ type: "ytBypass", reason: "stall", clip: Y }, Y);
  await b.ask({ type: "ytBypassFailed", clip: X });
  ok("…with two clips let through, only that one goes back", b.until() > 0 && !covers(b.rule(), watch(X)) && covers(b.rule(), watch(Y)) && b.mock.store.get("ytBypassPast").length === 1);
  await b.ask({ type: "ytBypassFailed", clip: Y }, Y);
  ok("…and with the last one the bypass is over", b.until() === 0 && !b.rule());
  await b.ask({ type: "ytBypass", reason: "enforcement", clip: X });
  await b.ask({ type: "ytBypassFailed", clip: X });
  ok("…a bypass YouTube asked for itself (its dialog) is not ended by a stall", b.until() > 0);
}
{
  const b = await boot({ ytBypassUntil: Date.now() + 10 * MIN, ytBypassReason: "stall", ytBypassClips: [X] });
  for (const f of b.mock.listeners.startup) await f();
  await b.settle(); await b.settle();
  ok("browser restart with a clip bypass running: the narrow rule comes back, not the wide one", !!b.rule() && !covers(b.rule(), watch(Y)) && covers(b.rule(), watch(X)));
  b.mock.store.set("ytBypassUntil", Date.now() - 1);
  for (const f of b.mock.listeners.alarm) f({ name: "yt-bypass-expire" });
  await b.settle();
  ok("over: the clip's id is deleted with it", !b.mock.store.has("ytBypassClips") && !JSON.stringify(b.mock.registered()).includes(X));
}

done();
