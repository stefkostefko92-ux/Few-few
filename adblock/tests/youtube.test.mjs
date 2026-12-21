// YouTube път: bypass машина на състоянията (youtube_skip + youtube_loader),
// без seek към края при реклама, резервен път при отказан флагнат /player
// отговор (youtube_main). Всеки случай е реален дефект или регресия от
// доклада „клиповете не зареждат от време на време".
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext, runInContext } from "node:vm";
import { types } from "node:util";
import { ROOT, ok, done } from "./_harness.mjs";

const src = (f) => readFileSync(join(ROOT, f), "utf8");
const HOUR = 3600 * 1000;

// ---- симулиран YouTube таб за content scripts (ISOLATED world) -------------
function ytTab({ now = 10 * HOUR, storage = {}, session = {}, els = {}, reply = () => ({ ok: true }) } = {}) {
  const sb = { __now: now, __reloads: 0 };
  sb.window = sb;
  sb.console = { warn() {}, log() {} };
  sb.Date = { now: () => sb.__now };
  sb.Number = Number;
  sb.location = { hostname: "www.youtube.com", href: "https://www.youtube.com/watch?v=x", reload() { sb.__reloads++; } };
  sb.sessionStorage = {
    getItem: (k) => (k in session ? session[k] : null),
    setItem: (k, v) => { session[k] = String(v); },
  };
  const attrs = {};
  const created = [];
  const dispatched = [];
  const docListeners = {};
  sb.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
  sb.document = {
    documentElement: {
      setAttribute: (k, v) => { attrs[k] = v; },
      removeAttribute: (k) => { delete attrs[k]; },
      hasAttribute: (k) => k in attrs,
      style: { removeProperty() {} },
      appendChild: (n) => { created.push(n); },
    },
    head: { appendChild: (n) => { created.push(n); } },
    body: { style: { removeProperty() {} }, removeAttribute() {} },
    querySelector: (sel) => (sel in els ? els[sel] : null),
    querySelectorAll: (sel) => (sel in els ? [].concat(els[sel]) : []),
    getElementById: () => null,
    createElement: (tag) => ({ tag, remove() {} }),
    addEventListener: (type, f) => { (docListeners[type] ||= []).push(f); },
    dispatchEvent: (ev) => { dispatched.push(ev); return true; },
  };
  sb.MutationObserver = class { constructor(cb) { sb.__mo = cb; } observe() {} };
  sb.setInterval = () => 1;
  const messages = [];
  const events = []; // 6.5.1: ytEvent (the local YouTube log) — kept apart so `messages` stays "bypass requests"
  const listeners = [];
  sb.chrome = {
    runtime: {
      getURL: (p) => "chrome-extension://id/" + p,
      sendMessage: (msg, cb) => {
        if (msg && msg.type === "ytEvent") { events.push(msg); if (cb) cb({ ok: true }); return; }
        messages.push(msg); const r = reply(msg); if (cb) cb(r);
      },
    },
    storage: {
      local: { get: (keys, cb) => cb(storage) },
      onChanged: { addListener: (f) => listeners.push(f) },
    },
  };
  const load = (file) => runInNewContext(src(file), sb, { filename: file });
  const run = () => sb.__mo && sb.__mo([]);
  const change = (c) => listeners.forEach((f) => f(c, "local"));
  // youtube_main (MAIN world) retried the clip: the event it sends on the document
  const retried = () => (docListeners["tbab-yt-retry"] || []).forEach((f) => f({ type: "tbab-yt-retry" }));
  return { sb, attrs, created, dispatched, messages, events, session, load, run, change, retried };
}
const player = (...classes) => ({ classList: { contains: (c) => classes.includes(c) } });
const video = () => ({ muted: false, playbackRate: 1, currentTime: 5, duration: 600 });
const enforcement = { textContent: "Ad blockers violate YouTube's Terms of Service" };

// ---------- 1) реклама без bypass: САМО mute — без ускорение (YouTube брои 16× като сигнал), без seek ----------
{
  const v = video();
  const t = ytTab({ storage: { enabled: true }, els: { ".html5-video-player": player("ad-showing"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  ok("skip: ad → muted, playbackRate untouched (16× is a strike signal)", v.playbackRate === 1 && v.muted === true);
  ok("skip: currentTime is NOT moved to duration (SSAP-safe: duration covers ad+clip)", v.currentTime === 5);
  t.sb.document.querySelector = (sel) => (sel === ".html5-video-player" ? player("playing-mode") : sel.startsWith("video") ? v : null);
  t.run();
  ok("skip: ad over → rate/mute restored", v.playbackRate === 1 && v.muted === false);
}

// ---------- 2) РЕГРЕСИЯ: изтекъл bypass + стар сесиен флаг + enforcement → НОВ bypass + reload ----------
// (преди: sessionStorage „1" без срок казваше „вече bypass-ваме" → нула reload, диалогът скрит от CSS, мъртъв плейър)
{
  const now = 20 * HOUR;
  const t = ytTab({
    now,
    storage: { enabled: true, ytBypassUntil: now - 1 * HOUR }, // изтекъл преди час
    // този таб е reload-вал за bypass преди 7ч; `tbab_yt_bypass: "1"` е голият флаг
    // на 5.0.0 (остава в отворен таб след ъпгрейд) — новият код трябва да го игнорира
    session: { tbab_yt_bypass_at: String(now - 7 * HOUR), tbab_yt_bypass: "1" },
    els: { "ytd-enforcement-message-view-model": enforcement },
  });
  t.load("youtube_skip.js");
  ok("stale session flag: bypass requested again", t.messages.some((m) => m.type === "ytBypass"));
  ok("stale session flag: page reloaded once bg confirmed", t.sb.__reloads === 1);
  ok("stale session flag: reload timestamp refreshed", Number(t.session.tbab_yt_bypass_at) === now);
}

// ---------- 3) loop guard: reload преди 10s → без втори reload, диалогът остава видим ----------
{
  const now = 20 * HOUR;
  const t = ytTab({
    now,
    storage: { enabled: true, ytBypassUntil: now + 5 * HOUR },
    session: { tbab_yt_bypass_at: String(now - 10 * 1000) },
    els: { "ytd-enforcement-message-view-model": enforcement, "tp-yt-iron-overlay-backdrop": [] },
  });
  t.load("youtube_skip.js");
  ok("loop guard: no bypass message within 90s of a reload", !t.messages.some((m) => m.type === "ytBypass"));
  ok("loop guard: no reload", t.sb.__reloads === 0);
  ok("loop guard: dialog left visible (bypass attr set, youtube_ads.css un-gated)", t.attrs["data-tbab-yt-bypass"] === "1");
}

// ---------- 4) enforcement по време на активен bypass: една втора възможност, после стоп ----------
{
  const now = 20 * HOUR;
  const t = ytTab({
    now,
    storage: { enabled: true, ytBypassUntil: now + 5 * HOUR },
    session: { tbab_yt_bypass_at: String(now - 5 * 60 * 1000) },
    els: { "ytd-enforcement-message-view-model": enforcement, "tp-yt-iron-overlay-backdrop": [] },
  });
  t.load("youtube_skip.js");
  ok("active bypass, page not yet reloaded: one more bypass + reload", t.messages.length === 1 && t.sb.__reloads === 1);
  t.run(); t.run();
  ok("same page again: no further reloads (bypassReloaded)", t.messages.length === 1 && t.sb.__reloads === 1);
}

// ---------- 4b) РЕГРЕСИЯ (преглед): задържан enforcement възел по време на bypass — НЕ reload на всеки 90s ----------
// Симулира реалния цикъл: времето върви, всеки reload е НОВ документ (нов load на скрипта) със
// същите sessionStorage/storage, а service worker-ът подновява ytBypassUntil при всяко ytBypass.
{
  let now = 30 * HOUR;
  const storage = { enabled: true, ytBypassUntil: now + 5 * HOUR };
  const session = { tbab_yt_bypass_at: String(now - 7 * HOUR) };
  const els = { "ytd-enforcement-message-view-model": enforcement, "tp-yt-iron-overlay-backdrop": [] };
  let reloads = 0;
  for (let k = 0; k < 8; k++) {
    const t = ytTab({ now, storage, session, els, reply: () => { storage.ytBypassUntil = now + 6 * HOUR; return { ok: true }; } });
    t.load("youtube_skip.js");
    reloads += t.sb.__reloads;
    now += 91 * 1000; // над loop guard-а → без брояч това щеше да е още един reload
  }
  ok(`sticky enforcement node during bypass: bounded reloads (${reloads} ≤ 2 over 8 documents / 12 min)`, reloads <= 2 && reloads >= 1);
  // нов bypass прозорец (печатът е по-стар от 6ч) → броячът започва отначало
  now += 7 * HOUR; storage.ytBypassUntil = 0;
  const t = ytTab({ now, storage, session, els });
  t.load("youtube_skip.js");
  ok("new window after 6h: counter resets, bypass possible again", t.sb.__reloads === 1 && session.tbab_yt_bypass_n === "1");
}

// ---------- 5) грешка с Playback ID без диалог = enforcement (след като е СТАБИЛНА); „Video unavailable" не е ----------
{
  const now = 20 * HOUR;
  const t = ytTab({ now, storage: { enabled: true }, els: { ".ytp-error": { textContent: "An error occurred. Please try again later. (Playback ID: AbC123)" } } });
  t.load("youtube_skip.js");
  ok("Playback ID error just appeared → not yet (transient errors retry themselves)", t.messages.length === 0 && t.sb.__reloads === 0);
  t.sb.__now += 9000; t.run();
  ok("Playback ID error stable for 8s → ONE plain reload first (6.2.3: bypass only if it comes back, see below); not twice in the same document", t.sb.__reloads === 1 && t.messages.length === 0 && (t.sb.__now += 3000, t.run(), t.sb.__reloads === 1 && t.messages.length === 0));
  const t2 = ytTab({ now, storage: { enabled: true }, els: { ".ytp-error": { textContent: "Video unavailable. This video has been removed by the uploader" } } });
  t2.load("youtube_skip.js");
  ok("deleted video error (no Playback ID) → untouched", t2.messages.length === 0 && t2.sb.__reloads === 0);
  const t3 = ytTab({ now, storage: { enabled: true, ytBypassUntil: now + HOUR }, session: { tbab_yt_bypass_at: String(now - HOUR) }, els: { ".ytp-error": { textContent: "(Playback ID: x)" } } });
  t3.load("youtube_skip.js"); t3.sb.__now += 9000; t3.run();
  ok("Playback ID error DURING bypass → genuine error, no reload", t3.messages.length === 0 && t3.sb.__reloads === 0);
}

// ---------- 6) bypass не може да се въоръжи → без reload, диалогът се показва ----------
{
  const now = 20 * HOUR;
  const t = ytTab({ now, storage: { enabled: true }, els: { "ytd-enforcement-message-view-model": enforcement, "tp-yt-iron-overlay-backdrop": [] }, reply: () => ({ ok: false }) });
  t.load("youtube_skip.js");
  ok("bg refused: no reload, dialog made visible", t.sb.__reloads === 0 && t.attrs["data-tbab-yt-bypass"] === "1");
}

// ---------- 7) loader: вече НЕ инжектира <script> (youtube_main се регистрира от SW) ----------
{
  const now = 20 * HOUR;
  const a = ytTab({ now, storage: { enabled: true } });
  a.load("youtube_loader.js");
  ok("loader: never injects a <script> into the page (no trace, no late start)", a.created.length === 0);
  ok("loader: nothing to hand over → no event", a.dispatched.length === 0);
  const b = ytTab({ now, storage: { enabled: true, liveConfig: { youtube: { adFields: ["adSurvey"] } } } });
  b.load("youtube_loader.js");
  ok("loader: live extras handed over as a JSON string on a DOM event (data, not code)",
    b.dispatched.length === 1 && b.dispatched[0].type === "tbab-yt-cfg" && JSON.parse(b.dispatched[0].detail).adFields[0] === "adSurvey");
}

// ---------- 8) stall watchdog: спинър без напредък → стъпаловидно възстановяване ----------
const stalledVideo = () => ({ muted: false, playbackRate: 1, currentTime: 0, duration: 600, paused: false, ended: false, readyState: 1 });
function tick(t, video, seconds) {
  for (let i = 0; i < seconds; i++) { t.sb.__now += 1000; t.run(); }
}
{
  // стъпка 1: 25s без напредък → reload БЕЗ флагове (без bypass, без съобщение)
  const now = 40 * HOUR;
  const v = stalledVideo();
  const t = ytTab({ now, storage: { enabled: true }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  tick(t, v, 20);
  ok("stall: under 25s → nothing yet", t.sb.__reloads === 0);
  tick(t, v, 7);
  ok("stall stage 1: reload without flags, no bypass", t.sb.__reloads === 1 && t.session.tbab_yt_noflags === "1" && t.messages.length === 0);
}
{
  // стъпка 2: вече без флагове и пак спинър → bypass (чист клиент) през ограничения път
  const now = 40 * HOUR;
  const v = stalledVideo();
  const t = ytTab({ now, storage: { enabled: true }, session: { tbab_yt_noflags: "1", tbab_yt_stage1_at: String(now - 60 * 1000) }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  tick(t, v, 27);
  ok("stall stage 2 (within 3 min of stage 1): bypass requested + reload", t.messages.some((m) => m.type === "ytBypass") && t.sb.__reloads === 1 && t.session.tbab_yt_bypass_sn === "1");
}
{
  // 6.1.1: youtube_main is still retrying the clip (the next request shape) → the clock starts again each time;
  // the reload — and, after it, the six-hour bypass — only once the retries are over
  const now = 40 * HOUR;
  const v = stalledVideo();
  const t = ytTab({ now, storage: { enabled: true }, session: { tbab_yt_noflags: "1", tbab_yt_stage1_at: String(now - 60 * 1000) }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  for (let k = 0; k < 4; k++) { tick(t, v, 12); t.retried(); } // four retries, 12 s apart: 48 s without a frame
  ok("stall: retries in progress (48 s, 4 retries) → no reload and no bypass", t.sb.__reloads === 0 && t.messages.length === 0);
  tick(t, v, 27);
  ok("stall: …25 s after the last retry → the usual path (here stage 2: bypass + reload)", t.sb.__reloads === 1 && t.messages.some((m) => m.type === "ytBypass"));
}
{
  // a page script that learned the event name cannot hold the clock forever
  const now = 40 * HOUR;
  const v = stalledVideo();
  const t = ytTab({ now, storage: { enabled: true }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  for (let k = 0; k < 40; k++) { tick(t, v, 1); t.retried(); t.retried(); t.retried(); } // a flood: 3 a second for 40 s
  ok("retry event flood: 20 restarts at most — 40 s into it the clock already runs again", t.sb.__reloads === 0);
  tick(t, v, 10);
  ok("retry event flood: …and fires 25 s after the 20th (no event holds it any more)", t.sb.__reloads === 1);
}
{
  // the Playback ID clock restarts on a retry too
  const now = 20 * HOUR;
  const t = ytTab({ now, storage: { enabled: true }, els: { ".ytp-error": { textContent: "An error occurred. Please try again later. (Playback ID: AbC123)" } } });
  t.load("youtube_skip.js");
  t.sb.__now += 6000; t.run(); t.retried(); t.sb.__now += 6000; t.run();
  ok("Playback ID error: a retry in between restarts its 8 s (no bypass at 12 s)", t.messages.length === 0 && t.sb.__reloads === 0);
  t.sb.__now += 9000; t.run();
  ok("…stable 8 s after the retry → the first strike (one reload)", t.sb.__reloads === 1 && t.messages.length === 0);
}
{
  // stage 1 was long ago → a new incident starts at stage 1 again (a reload, NOT a 6 h bypass)
  const now = 40 * HOUR;
  const v = stalledVideo();
  const t = ytTab({ now, storage: { enabled: true }, session: { tbab_yt_noflags: "1", tbab_yt_stage1_at: String(now - 20 * 60 * 1000) }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  tick(t, v, 27);
  ok("old stage 1 (20 min ago): new incident → stage 1 reload, no bypass", t.sb.__reloads === 1 && t.messages.length === 0);
}
{
  // live stream: a waiting live edge is not our stall
  const now = 40 * HOUR;
  const v = Object.assign(stalledVideo(), { duration: Infinity });
  const t = ytTab({ now, storage: { enabled: true }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  tick(t, v, 40);
  ok("live stream (duration Infinity): never reloaded", t.sb.__reloads === 0 && t.messages.length === 0);
}
{
  // mid-play buffering: the clip already advanced on this page → not ours
  const now = 40 * HOUR;
  const v = stalledVideo();
  const t = ytTab({ now, storage: { enabled: true }, els: { ".html5-video-player": player("playing-mode"), "video.html5-main-video, video": v } });
  t.load("youtube_skip.js");
  v.currentTime = 1; tick(t, v, 1); v.currentTime = 2; tick(t, v, 1); v.currentTime = 3; tick(t, v, 1);
  tick(t, v, 40); // now frozen for 40 s (slow network)
  ok("mid-play buffering after the clip advanced: never reloaded", t.sb.__reloads === 0 && t.messages.length === 0);
}
{
  // не е stall: напредва / на пауза / има бъдещи данни / bypass активен
  const now = 40 * HOUR;
  const mk = (patch, extra = {}) => {
    const v = Object.assign(stalledVideo(), patch);
    const t = ytTab({ now, storage: Object.assign({ enabled: true }, extra), els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } });
    t.load("youtube_skip.js");
    return { t, v };
  };
  const a = mk({}); tick(a.t, a.v, 10); a.v.currentTime = 3; tick(a.t, a.v, 20);
  ok("no stall: progress resets the clock", a.t.sb.__reloads === 0);
  const b = mk({ paused: true }); tick(b.t, b.v, 40);
  ok("no stall: paused (nothing asked to play)", b.t.sb.__reloads === 0);
  const c = mk({ readyState: 4 }); tick(c.t, c.v, 40);
  ok("no stall: HAVE_ENOUGH_DATA even if currentTime is frozen", c.t.sb.__reloads === 0);
  const d = mk({}, { ytBypassUntil: now + HOUR }); tick(d.t, d.v, 40);
  ok("no stall action during bypass (network's problem, not ours)", d.t.sb.__reloads === 0 && d.t.messages.length === 0);
}
{
  // loader: след stall стъпка 1 youtube_main получава disableRequestFlags
  const now = 40 * HOUR;
  const t = ytTab({ now, storage: { enabled: true }, session: { tbab_yt_noflags: "1" } });
  t.load("youtube_loader.js");
  ok("loader: noflags session → disableRequestFlags:true handed over", t.dispatched.length === 1 && JSON.parse(t.dispatched[0].detail).disableRequestFlags === true);
}

// ---------- youtube_main (MAIN world): текст преди парсване, „родни" куки, без следи ----------
// Скриптът се зарежда с името, което има в браузъра (chrome-extension://…), за да се види дали
// кадрите му изтичат в e.stack. Promise е от отделен realm: куката на .then не пипа самия тест.
const MAIN_URL = "chrome-extension://abcdefghijklmnop/youtube_main.js";
function ytPage(responses, before = {}, { host = "www.youtube.com", path = "/watch", search = "?v=vid1", pre = null } = {}) {
  const RealmPromise = runInNewContext("Promise");
  const sb = { Proxy, Reflect, WeakMap, WeakSet, Object, Array, JSON, RegExp, String, Number, Promise: RealmPromise, Function, Error, TypeError, URLSearchParams };
  sb.window = sb;
  sb.console = { warn() {} };
  sb.__now = 1_800_000_000_000;
  sb.Date = { now: () => sb.__now };
  sb.location = { hostname: host, pathname: path, search };
  sb.navigator = { onLine: true };
  const winListeners = {};
  sb.addEventListener = (t, f) => { (winListeners[t] ||= []).push(f); };
  const ids = {};
  const els = {};
  const docListeners = {};
  sb.document = { getElementById: (id) => ids[id] || null, querySelector: (s) => els[s] || null,
    addEventListener: (t, f) => { (docListeners[t] ||= []).push(f); }, visibilityState: "visible" };
  // the retry note to youtube_skip goes out through the native dispatchEvent, taken before any page code
  const events = [];
  sb.EventTarget = class { dispatchEvent(ev) { events.push({ target: this, type: ev.type }); return true; } };
  sb.__timers = [];
  sb.__intervals = [];
  sb.setTimeout = function setTimeout(fn, ms) { sb.__timers.push(ms); return 1; };
  sb.setInterval = function setInterval(fn, ms) { sb.__intervals.push(fn); return 2; };
  const mos = [];
  sb.MutationObserver = class { constructor(cb) { mos.push(cb); } observe() {} };
  class Resp {
    constructor(body, init = {}) { this.body = typeof body === "string" ? body : JSON.stringify(body); this.status = init.status || 200; this.statusText = init.statusText || "OK"; this.headers = init.headers || {}; this.ok = this.status >= 200 && this.status < 300; this.url = ""; this.type = "basic"; this.redirected = false; }
    clone() { const r = new Resp(this.body, this); r.ok = this.ok; r.url = this.url; return r; }
    text() { return Promise.resolve(this.body); }
    json() { return Promise.resolve(JSON.parse(this.body)); }
  }
  sb.Response = Resp;
  class Req {
    constructor(input, init = {}) { this.url = input instanceof Req ? input.url : String(input); this.method = init.method || (input instanceof Req ? input.method : "GET"); this.body = init.body !== undefined ? init.body : input instanceof Req ? input.body : undefined; }
    clone() { return new Req(this); }
    text() { return Promise.resolve(this.body || ""); }
  }
  sb.Request = Req;
  sb.Event = class { constructor(type) { this.type = type; } };
  const calls = [];
  sb.fetch = function fetch(input, init) {
    const raw = init && init.body ? init.body : input instanceof Req ? input.body : null;
    const body = raw ? JSON.parse(raw) : null;
    calls.push({ url: String(input instanceof Req ? input.url : input), body, flagged: !!body?.playbackContext?.contentPlaybackContext?.isInlinePlaybackNoAd });
    const next = responses.shift();
    const r = next instanceof Resp ? next : new Resp(next);
    r.url = String(input);
    return Promise.resolve(r);
  };
  // XHR with a native-style responseText getter on the prototype
  const sent = [];
  class XHR {
    open(m, u) { this._m = m; this._u = u; }
    send(b) { sent.push({ url: this._u, body: b }); this._readyState = 4; }
    dispatchEvent() {}
  }
  Object.defineProperty(XHR.prototype, "responseText", { configurable: true, get() { return this._text; } });
  Object.defineProperty(XHR.prototype, "response", { configurable: true, get() { return this._text; } });
  Object.defineProperty(XHR.prototype, "readyState", { configurable: true, get() { return this._readyState || 0; } });
  sb.XMLHttpRequest = XHR;
  class Node_ { appendChild(n) { return n; } insertBefore(n) { return n; } }
  class Element_ extends Node_ { append() {} prepend() {} }
  class IFrame_ extends Element_ { get contentWindow() { return this._win; } get contentDocument() { return this._win ? { defaultView: this._win } : null; } }
  sb.Node = Node_; sb.Element = Element_; sb.HTMLIFrameElement = IFrame_;
  Object.assign(before, { fetch: sb.fetch, open: XHR.prototype.open, send: XHR.prototype.send, setTimeout: sb.setTimeout,
    appendChild: Node_.prototype.appendChild, then: RealmPromise.prototype.then,
    responseText: Object.getOwnPropertyDescriptor(XHR.prototype, "responseText").get,
    contentWindow: Object.getOwnPropertyDescriptor(IFrame_.prototype, "contentWindow").get });
  if (pre) pre(sb); // e.g. a uBO rule that ran before us
  runInNewContext(src("youtube_main.js"), sb, { filename: MAIN_URL });
  const PLAYER = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
  const playerBody = () => JSON.stringify({ videoId: "vid1", context: { client: { clientName: "WEB", clientScreen: "WATCH" } }, playbackContext: { contentPlaybackContext: { referer: "https://www.youtube.com/", lactMilliseconds: "-1" } }, attestationRequest: { omitBotguardData: true } });
  const call = (url = PLAYER, body = JSON.stringify({ videoId: "x", context: {} })) => sb.fetch(url, { method: "POST", body });
  const config = (cfg) => (winListeners["tbab-yt-cfg"] || []).forEach((f) => f({ detail: JSON.stringify(cfg) }));
  const tick = (n = 1, ms = 500) => { for (let i = 0; i < n; i++) { sb.__now += ms; sb.__intervals.forEach((f) => f()); } };
  // code run by "the page" itself (its own Map / arrays — the realm youtube_main hooked)
  const inPage = (code) => runInContext(code, sb);
  const domLoaded = () => (docListeners.DOMContentLoaded || []).forEach((f) => f({ type: "DOMContentLoaded" }));
  return { sb, ids, els, events, calls, call, config, sent, XHR, Resp, Req, IFrame_, mos, tick, inPage, domLoaded, PLAYER, playerBody, RealmPromise };
}
const OK = { playabilityStatus: { status: "OK" }, streamingData: {}, adPlacements: [{ a: 1 }], adSlots: [{ s: 1 }], playerAds: [{ p: 1 }] };
const BAD = { playabilityStatus: { status: "UNPLAYABLE", reason: "Video unavailable" } };

{
  const p = ytPage([OK]);
  const res = await p.call();
  const text = await res.text();
  const j = JSON.parse(text);
  ok("main: player response rewritten as TEXT before parsing — no adPlacements/adSlots/playerAds, \"no_ads\" instead",
    !/"adPlacements"|"adSlots"|"playerAds"/.test(text) && "no_ads" in j && j.playabilityStatus.status === "OK" && "streamingData" in j);
  ok("main: no request flag by default (isInlinePlaybackNoAd on a watch page is a server-side signal)", p.calls.length === 1 && p.calls[0].flagged === false);
  ok("main: rewritten response keeps url/status (it still looks like the network's)", res.url.includes("/youtubei/v1/player") && res.status === 200);
}
{
  // the harness's "natives" are plain functions; a hook must stringify EXACTLY like what it wraps
  const before = {};
  const p = ytPage([], before);
  const same = (now, orig) => Function.prototype.toString.call(now) === Function.prototype.toString.call(orig) && now !== orig;
  ok("main: every hook stringifies exactly like the function it wraps (name included) — fetch, XHR open/send/responseText, setTimeout, contentWindow, Promise.then",
    same(p.sb.fetch, before.fetch) && same(p.XHR.prototype.open, before.open) && same(p.XHR.prototype.send, before.send) &&
    same(p.sb.setTimeout, before.setTimeout) && same(Object.getOwnPropertyDescriptor(p.XHR.prototype, "responseText").get, before.responseText) &&
    same(Object.getOwnPropertyDescriptor(p.IFrame_.prototype, "contentWindow").get, before.contentWindow) &&
    same(p.RealmPromise.prototype.then, before.then));
  ok("main: appendChild & co. are NOT wrapped (every element YouTube inserts would run under our frame)",
    p.sb.Node.prototype.appendChild === before.appendChild);
  ok("main: no global JSON.parse / Response.json / Object.assign patch any more", p.sb.JSON.parse === JSON.parse && !("__patched" in p.sb.Response.prototype));
}
{
  // a hook in the stack of an error is a tell: "at Object.apply (chrome-extension://…/youtube_main.js)"
  const p = ytPage([]);
  let stack = "";
  try { Function.prototype.toString.call({}); } catch (e) { stack = String(e.stack); }
  ok(`main: an error thrown through a hook has no frame of ours (${stack.split("\n").length} lines, none chrome-extension://)`,
    /requires that 'this' be a Function/.test(stack) && !/chrome-extension:\/\//.test(stack));
  let xs = "";
  const x = new p.sb.XMLHttpRequest();
  try { p.XHR.prototype.open.call(null, "GET", "/"); } catch (e) { xs = String(e.stack); }
  ok("main: …the same for a native that throws inside XHR open", xs === "" || !/chrome-extension:\/\//.test(xs));
}
{
  const feed = { contents: { richGridRenderer: { contents: [{ richItemRenderer: { content: { adSlotRenderer: { x: 1 } } } }, { richItemRenderer: { content: { videoRenderer: { videoId: "v" } } } }] } } };
  const p = ytPage([feed, { contents: { a: 1 } }]);
  const j = JSON.parse(await (await p.call("https://www.youtube.com/youtubei/v1/browse?prettyPrint=false")).text());
  ok("main: feed ad renderers removed from the browse response, the real video stays", j.contents.richGridRenderer.contents.length === 1 && !!j.contents.richGridRenderer.contents[0].richItemRenderer.content.videoRenderer);
  const r2 = await p.call("https://www.youtube.com/youtubei/v1/browse");
  ok("main: a feed without ads is passed through untouched (no re-serialising)", r2.body === JSON.stringify({ contents: { a: 1 } }));
}
{
  // Shorts (the uBO rule entries.[-].command.reelWatchEndpoint.adClientParams.isAd — on Basic only we run)
  const reel = { entries: [{ command: { reelWatchEndpoint: { videoId: "a", adClientParams: { isAd: false } } } }, { command: { reelWatchEndpoint: { videoId: "ad", adClientParams: { isAd: true } } } }] };
  const p = ytPage([reel]);
  const j = JSON.parse(await (await p.call("https://www.youtube.com/youtubei/v1/reel/reel_watch_sequence?prettyPrint=false")).text());
  ok("main: Shorts — the ad entry of the reel sequence is dropped, the clip stays", j.entries.length === 1 && j.entries[0].command.reelWatchEndpoint.videoId === "a");
}
{
  // 6.1.1: a full page load (a reload) — the first player answer is inline, and on Basic no uBO rule cleans it
  const p = ytPage([]);
  p.inPage('var ytInitialPlayerResponse = { playabilityStatus: { status: "OK" }, adPlacements: [1], playerAds: [2], adSlots: [3], streamingData: {} };');
  const v = p.sb.ytInitialPlayerResponse;
  const d = Object.getOwnPropertyDescriptor(p.sb, "ytInitialPlayerResponse");
  ok("reload: the inline ytInitialPlayerResponse loses adPlacements/playerAds/adSlots as it is assigned",
    !!v && !("adPlacements" in v) && !("playerAds" in v) && !("adSlots" in v) && "no_ads" in v && "streamingData" in v && v.playabilityStatus.status === "OK");
  ok("reload: …and is a plain data property afterwards (no lingering accessor)", !!d && "value" in d && !d.get);
  p.inPage("var ytInitialData = { contents: [{ adSlotRenderer: {} }, { videoRenderer: { videoId: 'v' } }] };");
  ok("reload: the inline ytInitialData loses its ad renderers (as before)", p.sb.ytInitialData.contents.length === 1);
  const q = ytPage([], {}, { pre: (sb) => Object.defineProperty(sb, "ytInitialPlayerResponse", { configurable: true, get() { return "uBO"; }, set() {} }) });
  ok("reload: where a uBO rule trapped it first (Standard/Strict), it is left to that rule", q.sb.ytInitialPlayerResponse === "uBO");
  const e = ytPage([], {}, { path: "/" });
  const before = !!Object.getOwnPropertyDescriptor(e.sb, "ytInitialPlayerResponse");
  e.domLoaded();
  ok("reload: a page that never assigns it (no player) keeps no accessor of ours after DOMContentLoaded",
    before && !Object.getOwnPropertyDescriptor(e.sb, "ytInitialPlayerResponse") && !!Object.getOwnPropertyDescriptor(e.sb, "ytInitialData") === false);
  p.domLoaded();
  ok("reload: …an assigned one stays as it is (plain data, cleaned)", "no_ads" in p.sb.ytInitialPlayerResponse && "value" in Object.getOwnPropertyDescriptor(p.sb, "ytInitialPlayerResponse"));
}
{
  const p = ytPage([]);
  const x = new p.sb.XMLHttpRequest();
  const atr = "https://www.youtube.com/api/stats/atr?ns=yt&el=detailpage&cpn=x&ver=2&rt=1.5&cl=1&volume=100&cbr=Chrome&fexp=v1%" + "2C".repeat(160) + "&a=1&muted=0&docid=abc";
  x.open("POST", atr);
  x.send("{}");
  ok("main: the ATR ad-state ping is answered locally and never sent", p.sent.length === 0 && x.status === 200 && x.readyState === 4);
  const y = new p.sb.XMLHttpRequest();
  y.open("POST", "https://www.youtube.com/api/stats/watchtime?docid=abc");
  y.send("");
  ok("main: other stats pings go out untouched", p.sent.length === 1);
}
{
  const p = ytPage([]);
  const x = new p.sb.XMLHttpRequest();
  x.open("GET", "https://www.youtube.com/watch?v=abc&pbj=1");
  x.send();
  x._text = JSON.stringify([{ playerResponse: OK }]);
  ok("main: XHR watch response → \"no_ads\" in responseText (SPA navigation path)", !/"adPlacements"/.test(x.responseText) && /"no_ads"/.test(x.responseText));
}
{
  const p = ytPage([]);
  const bound = function () {}.bind(null); // bound functions stringify as [native code]
  p.sb.setTimeout(bound, 17000);
  p.sb.setTimeout(() => 1, 17000);
  p.sb.setTimeout(bound, 5000);
  ok("main: the 17 s fake-buffering timer (bound native fn) runs in 17 ms; other timers untouched", p.sb.__timers.join() === "17,17000,5000");
}
{
  const p = ytPage([]);
  const pristineFetch = function fetch() {};
  const iframeWin = { fetch: pristineFetch, setTimeout: function setTimeout() {}, Response: p.Resp, Event: p.sb.Event, XMLHttpRequest: class {}, addEventListener() {} };
  const iframe = new p.IFrame_(); iframe._win = iframeWin;
  const got = iframe.contentWindow; // however the frame got into the page
  ok("main: a fresh iframe's pristine fetch is hooked the moment the page reaches its window — and still stringifies like its native",
    got === iframeWin && iframeWin.fetch !== pristineFetch && Function.prototype.toString.call(iframeWin.fetch) === Function.prototype.toString.call(pristineFetch));
  const w2 = { fetch: function fetch() {}, Response: p.Resp, Event: p.sb.Event, addEventListener() {} };
  const f2 = new p.IFrame_(); f2._win = w2; f2.nodeType = 1; f2.tagName = "IFRAME";
  const orig2 = w2.fetch;
  p.mos[0]([{ addedNodes: [f2] }]);
  ok("main: …and a frame reached by index (window[0]) is armed when it is inserted", w2.fetch !== orig2);
}
{
  // live channel can still turn a request flag on — with the old plain-retry safety net
  const p = ytPage([BAD, OK, OK]);
  p.config({ requestFlags: ["playbackContext.contentPlaybackContext.isInlinePlaybackNoAd"] });
  const res = await p.call();
  ok("main: opt-in flag, flagged UNPLAYABLE → one plain retry, playable answer handed over", p.calls.length === 2 && p.calls[0].flagged && !p.calls[1].flagged && JSON.parse(await res.text()).playabilityStatus.status === "OK");
  await p.call();
  ok("main: flag proven broken → next request goes plain", p.calls.length === 3 && !p.calls[2].flagged);
}
{
  const p = ytPage([OK]);
  p.config({ requestFlags: ["playbackContext.contentPlaybackContext.isInlinePlaybackNoAd"], disableRequestFlags: true });
  await p.call();
  ok("main: kill switch (or stall stage 1) → no flag", p.calls.length === 1 && !p.calls[0].flagged);
}

// ---------- 5.7: какво прави YouTube с флагнат клиент — и отговорът (www.youtube.com) ----------
const REFUSED = {
  videoDetails: { videoId: "vid1", lengthSeconds: "212" },
  playerConfig: { playbackStartConfig: { startSeconds: 0 } },
  playabilityStatus: { status: "UNPLAYABLE", reason: "Video unavailable", errorScreen: { playerErrorMessageRenderer: { subreason: { runs: [
    { text: "Ad blockers violate YouTube's Terms of Service. " },
    { text: "Learn more", navigationEndpoint: { commandMetadata: { webCommandMetadata: { url: "https://support.google.com/youtube/answer/3037019", webPageType: "WEB_PAGE_TYPE_UNKNOWN" } } } },
  ] } } } },
};
const PLAYING = { videoDetails: { videoId: "vid1", lengthSeconds: "212" }, playabilityStatus: { status: "OK" } };
function fakePlayer(p, state) {
  const mp = {
    loads: [], seeks: [],
    getPlayerResponse: () => state.resp,
    getStatsForNerds: () => state.stats || { debug_info: "s:8 t:1.00 b:0.000-212.000", resolution: "1920x1080", buffer_health_seconds: "12.00 s" },
    getProgressState: () => state.prog || { current: 1, duration: 212 },
    getPlayerStateObject: () => ({ isBuffering: !!state.buffering }),
    loadVideoById(id, start) { this.loads.push([id, start]); },
    seekTo(t) { this.seeks.push(t); },
  };
  p.ids.movie_player = mp;
  return mp;
}
const shapeOf = (c) => { const cpc = c.body?.playbackContext?.contentPlaybackContext; return { screen: c.body?.context?.client?.clientScreen, params: c.body?.params, referer: cpc?.referer, lact: cpc?.lactMilliseconds, inline: cpc?.isInlinePlaybackNoAd }; };
{
  const p = ytPage([OK, OK, OK, OK, OK, OK]);
  const st = { resp: PLAYING };
  const mp = fakePlayer(p, st);
  await p.call(p.PLAYER, p.playerBody());
  p.tick(4);
  ok("shapes: until a refusal, /player goes out exactly as YouTube built it", JSON.stringify(p.calls[0].body) === p.playerBody() && mp.loads.length === 0);
  st.resp = REFUSED; p.tick();
  ok("shapes: refusal (UNPLAYABLE → the ad-blocker help page) → the clip is retried in place", mp.loads.length === 1 && mp.loads[0][0] === "vid1");
  ok("shapes: …and youtube_skip is told (its stall clock starts again)", p.events.length === 1 && p.events[0].type === "tbab-yt-retry" && p.events[0].target === p.sb.document);
  await p.call(p.PLAYER, p.playerBody());
  const s1 = shapeOf(p.calls[1]);
  ok(`shapes: a refusal moves past CHANNEL — params oAEBogYBLg and the #reloadxhr referer; lactMilliseconds untouched (uBO quick fixes 2026-12-04: channel, oaeb, eafg; no yahi/inline any more) (${JSON.stringify(s1)})`,
    s1.params === "oAEBogYBLg" && s1.referer === "https://www.youtube.com/#reloadxhr" && s1.lact === "-1" && s1.screen === "WATCH" && !s1.inline);
  p.tick(2);
  ok("shapes: the player still holds the old answer → no second retry yet (it would burn a shape)", mp.loads.length === 1);
  st.resp = Object.assign({}, REFUSED); p.tick();
  ok("shapes: refused again → the next shape", mp.loads.length === 2);
  await p.call(p.PLAYER, p.playerBody());
  const s2 = shapeOf(p.calls[2]);
  ok(`shapes: …then "eafg" = params eAFgAQ + the referer, on a watch page too (${JSON.stringify(s2)})`, s2.params === "eAFgAQ" && !s2.inline && s2.referer.endsWith("#reloadxhr"));
  for (let k = 0; k < 6; k++) { st.resp = Object.assign({}, REFUSED); p.tick(20); }
  ok(`shapes: bounded — oaeb, eafg, then as sent, then stop (${mp.loads.length} retries)`, mp.loads.length === 3);
  await p.call(p.PLAYER, p.playerBody());
  ok("shapes: …the last retry goes out exactly as built", JSON.stringify(p.calls[3].body) === p.playerBody());
  // 6.2.3: nothing of the retired shapes ever reaches the server (YAHI, isInlinePlaybackNoAd = a signal of its own)
  ok("shapes: no request of the whole rotation carried params YAHI or isInlinePlaybackNoAd",
    p.calls.every((c) => c.body?.params !== "YAHI" && !c.body?.playbackContext?.contentPlaybackContext?.isInlinePlaybackNoAd));
  // XHR path and a body inside a Request carry the same shape (forced back on for the check)
  const q = ytPage([OK, OK]); const qs = { resp: REFUSED }; fakePlayer(q, qs); q.tick();
  const x = new q.sb.XMLHttpRequest();
  x.open("POST", q.PLAYER); x.send(q.playerBody());
  const r = await q.sb.fetch(new q.Req(q.PLAYER, { method: "POST", body: q.playerBody() }));
  ok("shapes: the XHR body and a Request body are shaped too", JSON.parse(q.sent[0].body).params === "oAEBogYBLg" && q.calls[0].body.params === "oAEBogYBLg" && typeof r.body === "string");
}
const STUCK = () => ({ resp: Object.assign({}, PLAYING), buffering: true, stats: { debug_info: "s:5 t:0.00 b:0.000-0.000", resolution: "0x0", buffer_health_seconds: "0.00 s" } });
{
  // the fallback: the player says nothing, the stats alone for 10 s
  const p = ytPage([OK, OK]);
  const st = STUCK();
  const mp = fakePlayer(p, st);
  p.tick(10); // 5 s
  ok("stuck: under 10 s at 0x0 with an empty buffer (and no word from the player) → nothing", mp.loads.length === 0);
  p.tick(22); // 16 s
  ok("stuck: 10 s at 0x0 with an empty buffer → retried in place with the first shape", mp.loads.length === 1);
  await p.call(p.PLAYER, p.playerBody());
  ok("stuck: …clientScreen CHANNEL (WEB client only) and the referer", shapeOf(p.calls[0]).screen === "CHANNEL" && shapeOf(p.calls[0]).referer.endsWith("#reloadxhr"));
  p.sb.document.visibilityState = "hidden"; st.resp = Object.assign({}, PLAYING); p.tick(60);
  ok("stuck: a hidden tab is not a stuck player", mp.loads.length === 1);
}
{
  // 6.1.1: the player's own word — its "onSnackbarMessage" lookup, or a 104/105-byte message — and the retry is at once
  const p = ytPage([OK, OK, OK, OK]);
  const st = STUCK();
  const mp = fakePlayer(p, st);
  p.tick(1);
  p.inPage('new Map([["a", 1]]).has("onSnackbarMessage")');
  p.tick(1);
  ok("stuck: the word alone is not enough — the stuck state must hold a second (a healthy start is 0x0 for a moment too)", mp.loads.length === 0);
  p.tick(1);
  ok("stuck: the player looks up onSnackbarMessage while stuck → retried once that held a second (not after 10 s)", mp.loads.length === 1);
  await p.call(p.PLAYER, p.playerBody());
  // the shaped answer is stuck too (its tracking URL carries #reloadxhr) → the next shape, again at once
  st.resp = Object.assign({}, PLAYING, { playbackTracking: { videostatsPlaybackUrl: { baseUrl: "https://s.youtube.com/api/stats/playback?referrer=https%3A%2F%2Fwww.youtube.com%2F%23reloadxhr" } } });
  p.tick(1);
  p.inPage("[].push(new Uint8Array(105))");
  p.tick(2);
  ok("stuck: a 105-byte message on the shaped (#reloadxhr) answer → the next shape a second later", mp.loads.length === 2);
  await p.call(p.PLAYER, p.playerBody());
  ok("stuck: …params oAEBogYBLg", shapeOf(p.calls[1]).params === "oAEBogYBLg");
  // not the word: a view into a bigger buffer, another length, another key; nor a word while playing
  const q = ytPage([]); const qs = STUCK(); const mq = fakePlayer(q, qs); q.tick(1);
  q.inPage("[].push(new Uint8Array(new ArrayBuffer(400), 0, 105)); [].push(new Uint8Array(64)); new Map().has('onError'); [].push({ length: 105 })");
  q.tick(2);
  ok("stuck: a view into a bigger buffer, 64 bytes, another key, an object with length 105 → not the player's word", mq.loads.length === 0);
  const w = ytPage([]); const mw = fakePlayer(w, { resp: PLAYING }); w.tick(1);
  w.inPage('new Map().has("onSnackbarMessage"); [].push(new Uint8Array(104))'); w.tick(4);
  ok("stuck: the word while the clip plays → nothing", mw.loads.length === 0);
  // the word came while the clip played; 4 s later the clip sticks → that word is stale, the 10 s fallback is not
  const o = ytPage([]); const os = { resp: PLAYING }; const mo = fakePlayer(o, os); o.tick(1);
  o.inPage('new Map().has("onSnackbarMessage")'); o.tick(8);
  Object.assign(os, STUCK()); o.tick(6);
  ok("stuck: a stale word (over 3 s old) does not count …", mo.loads.length === 0);
  o.tick(16);
  ok("stuck: …the 10 s fallback still does", mo.loads.length === 1);
  const before = {};
  const n = ytPage([], before);
  ok("stuck: Map.prototype.has and Array.prototype.push stringify like their natives",
    n.inPage("Function.prototype.toString.call(Map.prototype.has)") === "function has() { [native code] }" &&
    n.inPage("Function.prototype.toString.call(Array.prototype.push)") === "function push() { [native code] }" &&
    n.inPage("[1,2].push(3)") === 3 && n.inPage("new Map([[1,2]]).has(1)") === true);
}
{
  // every shape tried and still stuck → the request as built, and then nothing (youtube_skip takes over)
  const p = ytPage([]);
  const st = STUCK();
  const mp = fakePlayer(p, st);
  for (let k = 0; k < 8; k++) { p.tick(1); p.inPage('new Map().has("onSnackbarMessage")'); p.tick(20); st.resp = Object.assign({}, st.resp); }
  ok(`stuck: bounded — CHANNEL, oaeb, eafg, then stop (${mp.loads.length} retries)`, mp.loads.length === 3);
  // …on THIS clip: the next clip of the page (a suggestion, a playlist) has its own list again
  st.resp = Object.assign({}, PLAYING, { videoDetails: { videoId: "vid2", lengthSeconds: "100" } });
  p.tick(1); p.inPage('new Map().has("onSnackbarMessage")'); p.tick(3);
  ok("stuck: a new clip on the same watch page gets its own retries (the list used to run over from the last clip)", mp.loads.length === 4 && mp.loads[3][0] === "vid2");
}
{
  // review 6.1.1: a word heard before the retry's own answer landed was about the old answer
  const p = ytPage([]);
  const st = STUCK();
  const mp = fakePlayer(p, st);
  p.tick(1); p.inPage('new Map().has("onSnackbarMessage")'); p.tick(3);
  ok("stale word: first retry (CHANNEL)", mp.loads.length === 1);
  p.tick(1); p.inPage('new Map().has("onSnackbarMessage")'); // the old player, still on screen
  st.resp = Object.assign({}, st.resp); p.tick(4); // the new answer lands, 0x0 for a moment
  ok("stale word: not counted against the new answer — no second retry within 2 s", mp.loads.length === 1);
  p.inPage('new Map().has("onSnackbarMessage")'); p.tick(3);
  ok("stale word: a word after the new answer counts", mp.loads.length === 2);
}
{
  // review 6.1.1: nothing is counted when the clip cannot be retried (no videoId yet)
  const p = ytPage([OK]);
  const st = { resp: Object.assign({}, REFUSED, { videoDetails: undefined }) };
  const mp = fakePlayer(p, st);
  p.tick(4);
  st.resp = Object.assign({}, REFUSED); p.tick();
  await p.call(p.PLAYER, p.playerBody());
  ok("refused without a videoId: no retry and no shape spent — the first real retry is still oaeb", mp.loads.length === 1 && p.calls[0].body.params === "oAEBogYBLg");
}
{
  // the hooks on Array.prototype.push / Map.prototype.has are there only while a clip starts
  const p = ytPage([]);
  const st = STUCK();
  const mp = fakePlayer(p, st);
  // the page's own Array/Map (the vm realm), checked for a Proxy — the hooks are Proxies, the natives are not
  const hooked = (q) => types.isProxy(q.inPage("[].push")) && types.isProxy(q.inPage("new Map().has"));
  const plain = (q) => !types.isProxy(q.inPage("[].push")) && !types.isProxy(q.inPage("new Map().has"));
  ok("hooks: armed while the clip starts (a watch page)", hooked(p));
  Object.assign(st, { resp: Object.assign({}, PLAYING), buffering: false, stats: { debug_info: "s:8", resolution: "1280x720", buffer_health_seconds: "9.00 s" } });
  for (let k = 1; k <= 6; k++) { st.prog = { current: k, duration: 212 }; p.tick(1); }
  ok("hooks: the clip played 2 s → Array.prototype.push and Map.prototype.has are the natives again", plain(p));
  Object.assign(st, STUCK()); p.tick(1); p.inPage("[].push(new Uint8Array(105))"); p.tick(3);
  ok("hooks: …and then no word is heard (only the 10 s fallback would act)", mp.loads.length === 0);
  st.resp = Object.assign({}, PLAYING, { videoDetails: { videoId: "vid9", lengthSeconds: "60" } }); p.tick(1);
  ok("hooks: a new clip arms them again", hooked(p));
  const h = ytPage([], {}, { path: "/" });
  h.tick(4);
  ok("hooks: never armed off a watch page (the home page, a channel)", plain(h));
}
{
  // an embed: CHANNEL for WEB_EMBEDDED_PLAYER, then params eAFgAQ (uBO quick fixes, 2026-11)
  const p = ytPage([OK, OK], {}, { path: "/embed/vid1", search: "" });
  const st = STUCK();
  const mp = fakePlayer(p, st);
  const embedBody = () => JSON.stringify({ videoId: "vid1", context: { client: { clientName: "WEB_EMBEDDED_PLAYER", clientScreen: "EMBED" }, thirdParty: { embeddedPlayerContext: { ancestorOrigins: [] } } },
    playbackContext: { contentPlaybackContext: { referer: "https://example.com/" } }, serializedThirdPartyEmbedConfig: "x" });
  p.inPage('new Map().has("onSnackbarMessage")'); p.tick(3);
  await p.call(p.PLAYER, embedBody());
  const e1 = shapeOf(p.calls[0]);
  ok(`embed: first shape = clientScreen CHANNEL on the embedded client + #reloadxhr (${JSON.stringify(e1)})`, mp.loads.length === 1 && e1.screen === "CHANNEL" && e1.referer === "https://example.com/#reloadxhr");
  st.resp = Object.assign({}, st.resp); p.tick(17); p.inPage('new Map().has("onSnackbarMessage")'); p.tick(1);
  await p.call(p.PLAYER, embedBody());
  const e2 = shapeOf(p.calls[1]);
  ok(`embed: then params eAFgAQ (${JSON.stringify(e2)})`, mp.loads.length === 2 && e2.params === "eAFgAQ" && e2.screen === "EMBED");
}
{
  // loadVideoById drops the playlist: put back once the retried clip runs
  const p = ytPage([], {}, { search: "?v=vid1&list=PL123" });
  const st = { resp: REFUSED };
  const mp = fakePlayer(p, st);
  let playlistId = null; const set = [];
  mp.getPlaylistId = () => playlistId;
  p.els["yt-playlist-manager"] = { getPlaylistData: () => ({ playlistId: "PL123" }), setPlaylistData: (d) => set.push(["data", d.playlistId]), setPlayerPlaybackControlData: (d) => set.push(["panel", d.playlistPanelRenderer.playlistId]) };
  p.tick();
  st.resp = Object.assign({}, PLAYING); st.prog = { current: 0, duration: 212 }; p.tick(2);
  ok("playlist: not before the retried clip runs", set.length === 0);
  st.prog = { current: 1, duration: 212 }; p.tick();
  ok(`playlist: the clip runs, no playlist in the player → put back (${JSON.stringify(set)})`, set.join() === "data,PL123,panel,PL123");
  p.tick(4);
  ok("playlist: …once", set.length === 2);
}
{
  const p = ytPage([]);
  const st = { resp: PLAYING, stats: { debug_info: "SSAP, AD 1/1 s:8", resolution: "1280x720" }, prog: { current: 2, duration: 15 } };
  const mp = fakePlayer(p, st);
  p.tick();
  ok("SSAP: an ad stitched into the stream is jumped to its end through the player API", mp.seeks.join() === "15");
  p.tick();
  ok("SSAP: …once a second at most", mp.seeks.length === 1);
  st.prog = { current: 2, duration: 212 }; p.tick(4);
  ok("SSAP: never when the \"ad\" duration is the clip's own (that jump would end the clip)", mp.seeks.length === 1);
  st.prog = { current: 14.5, duration: 15 }; p.tick(4);
  ok("SSAP: not in the last second (it is ending anyway)", mp.seeks.length === 1);
  const q = ytPage([]); const st2 = { resp: PLAYING, stats: st.stats, prog: { current: 2, duration: 15 } }; const mq = fakePlayer(q, st2);
  q.config({ noSsapJump: true }); q.tick(4);
  ok("SSAP: live kill switch youtube.noSsapJump (data) → no jump", mq.seeks.length === 0);
}
{
  const p = ytPage([OK, OK]);
  const st = { resp: REFUSED };
  const mp = fakePlayer(p, st);
  p.config({ noShapes: true }); p.tick(4);
  await p.call(p.PLAYER, p.playerBody());
  ok("shapes: live kill switch youtube.noShapes (data) → no retry, body as built", mp.loads.length === 0 && JSON.stringify(p.calls[0].body) === p.playerBody());
}
{
  const p = ytPage([OK]);
  p.sb.ytInitialData = { topbar: { desktopTopbarRenderer: { logo: { topbarLogoRenderer: { iconImage: { iconType: "YOUTUBE_PREMIUM_LOGO" } } } } } };
  const st = { resp: REFUSED, stats: { debug_info: "SSAP, AD" }, prog: { current: 1, duration: 15 } };
  const mp = fakePlayer(p, st);
  p.tick(4);
  ok("Premium: nothing of this runs (no jump, no retry)", mp.loads.length === 0 && mp.seeks.length === 0);
}
{
  const p = ytPage([]);
  const NEEDLE = "onAbnormality" + "Detected";
  const hits = [];
  const abn = new Function("hits", `return function () { hits.push("abn"); this.api && this.api.${NEEDLE}(); }`)(hits);
  const plain = function () { hits.push("plain"); };
  await new Promise((resolve) => {
    p.RealmPromise.resolve(1).then(abn).then(plain).then(resolve);
  });
  ok(`abnormality: the callback that wires "${NEEDLE}" never runs; the next one does (${hits.join()})`, hits.join() === "plain");
}
{
  const p = ytPage([], {}, { host: "music.youtube.com" });
  const st = { resp: REFUSED, stats: { debug_info: "SSAP, AD" }, prog: { current: 1, duration: 15 } };
  const mp = fakePlayer(p, st);
  p.tick(4);
  ok("only www.youtube.com: elsewhere no player guard and no Promise hook (as the uBO quick fixes)", p.sb.__intervals.length === 0 && mp.loads.length === 0 && mp.seeks.length === 0);
}

// ---------- 6.2.3: ротация като на uBO (2026-12-04), нищо от формата в user-agent-а, resolve_url ----------
{
  // uBO quick-fixes 2026-12-04 слагат маркера на формата В userAgent-а на ytcfg (затова чистят и createCommentParams);
  // ние пипаме САМО тялото на /player — user-agent-ът никога не се променя, нищо не изтича към коментарите.
  const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
  const p = ytPage([OK, OK, OK, OK]);
  const st = { resp: REFUSED };
  const mp = fakePlayer(p, st);
  const withUa = () => JSON.stringify({ videoId: "vid1", context: { client: { clientName: "WEB", clientScreen: "WATCH", userAgent: UA } }, attestationRequest: { omitBotguardData: true }, playbackContext: { contentPlaybackContext: { referer: "https://www.youtube.com/watch?v=vid1" } } });
  p.tick(4);
  await p.call(p.PLAYER, withUa());
  st.resp = Object.assign({}, REFUSED); p.tick(); // oaeb
  await p.call(p.PLAYER, withUa());
  st.resp = Object.assign({}, REFUSED); p.tick(20); p.tick(20); // eafg
  await p.call(p.PLAYER, withUa());
  const comment = JSON.stringify({ createCommentParams: "EgtjdlcwbVl", commentText: "hi", context: { client: { clientName: "WEB", userAgent: UA } } });
  await p.call("https://www.youtube.com/youtubei/v1/comment/create_comment?prettyPrint=false", comment);
  const next = JSON.stringify({ continuation: "x", context: { client: { clientName: "WEB", userAgent: UA } } });
  await p.call("https://www.youtube.com/youtubei/v1/next?prettyPrint=false", next);
  const all = p.calls.map((c) => c.body);
  ok(`no marker: user-agent of every request (player, comment, next) is untouched through the whole rotation (${p.calls.length} requests)`,
    all.every((b) => !b.context.client.userAgent || b.context.client.userAgent === UA) && !/;\s*(channel|oaeb|eafg|yaf4)\b/.test(JSON.stringify(all)));
  ok("no marker: the comment request goes out byte-for-byte as built (no shape in its body)",
    JSON.stringify(p.calls[p.calls.length - 2].body) === comment);
  ok("rotation seen on the wire: refusal → oaeb, refusal → eafg (watch; CHANNEL is the first of the stuck-start list)",
    p.calls[0].body.params === "oAEBogYBLg" && p.calls[1].body.params === "eAFgAQ");
}
{
  const resolve = { endpoint: { watchEndpoint: { unserializedPrefetchData: { playerResponse: { videoDetails: { videoId: "v" }, adPlacements: [{ a: 1 }], adSlots: [{ s: 1 }], playerAds: [{ p: 1 }] } } } } };
  const p = ytPage([resolve]);
  const text = await (await p.call("https://www.youtube.com/youtubei/v1/navigation/resolve_url?prettyPrint=false")).text();
  ok("resolve_url: the prefetched player response loses its ads (uBO quick-fixes line 65, as text)", !/"adPlacements"|"adSlots"|"playerAds"/.test(text) && /videoId/.test(text));
}

// ---------- 6.2.3: bypass по-тесен — засядането е най-слабият сигнал ----------
const stalledTab = (extra = {}) => {
  const v = stalledVideo();
  const t = ytTab(Object.assign({ now: 40 * HOUR, storage: { enabled: true }, els: { ".html5-video-player": player("buffering-mode"), "video.html5-main-video, video": v } }, extra));
  return { t, v };
};
{
  // скрит таб (отворен с middle-click): плейърът чака да се покаже — не е засядане, нито reload
  const { t, v } = stalledTab();
  t.sb.document.visibilityState = "hidden";
  t.load("youtube_skip.js");
  tick(t, v, 60);
  ok("stall: a hidden tab is never a stall (no reload, no bypass, no stage written)", t.sb.__reloads === 0 && t.messages.length === 0 && !t.session.tbab_yt_stage1_at);
}
{
  // засядане, етап 2 → bypass със причина „stall“ (SW го пази по-кратко от 6 ч); отделен брояч
  const now = 40 * HOUR;
  const { t, v } = stalledTab({ session: { tbab_yt_noflags: "1", tbab_yt_stage1_at: String(now - 60 * 1000) } });
  t.load("youtube_skip.js");
  tick(t, v, 27);
  const m = t.messages.find((x) => x.type === "ytBypass");
  ok("stall stage 2: the bypass request says why (reason: stall) — the service worker keeps it short", !!m && m.reason === "stall" && t.sb.__reloads === 1);
  ok("stall stage 2: own counter (tbab_yt_bypass_sn), the enforcement counter is not spent", t.session.tbab_yt_bypass_sn === "1" && t.session.tbab_yt_bypass_n === undefined);
  // enforcement dialog keeps the full window; 6.5.1: it says so (reason "enforcement") — the popup shows why
  const e = ytTab({ now, storage: { enabled: true }, els: { "ytd-enforcement-message-view-model": enforcement } });
  e.load("youtube_skip.js");
  ok("enforcement dialog: the bypass request says why (reason: enforcement — full 6 h, as before)", e.messages.length === 1 && e.messages[0].reason === "enforcement");
}
{
  // след 2 засядания-bypass-а на 30 мин НЕ спира: засядащият таб не остава без изход (отделен таван 12)
  let now = 40 * HOUR;
  const session = {};
  let bypasses = 0;
  for (let k = 0; k < 4; k++) {
    session.tbab_yt_noflags = "1"; session.tbab_yt_stage1_at = String(now - 60 * 1000);
    const { t, v } = stalledTab({ now, session });
    t.load("youtube_skip.js"); tick(t, v, 27);
    bypasses += t.messages.filter((x) => x.type === "ytBypass").length;
    now += 31 * 60 * 1000; // the 30 min window is over
  }
  ok(`stall bypasses over 2 h in one tab: each one allowed (${bypasses}/4), the 2-attempt cap is for enforcement only`, bypasses === 4);
}
{
  // Playback ID: първият удар е ЕДИН reload (като F5), bypass — само ако се върне в 3 мин
  const now = 20 * HOUR;
  const els = { ".ytp-error": { textContent: "An error occurred. Please try again later. (Playback ID: AbC123)" } };
  const t = ytTab({ now, storage: { enabled: true }, els });
  t.load("youtube_skip.js"); t.sb.__now += 9000; t.run();
  ok("Playback ID, first strike: one plain reload, NO bypass (a transient error used to cost 6 h of ads)", t.sb.__reloads === 1 && !t.messages.some((m) => m.type === "ytBypass") && !!t.session.tbab_yt_stage1_at);
  const t2 = ytTab({ now: now + 60 * 1000, storage: { enabled: true }, session: t.session, els });
  t2.load("youtube_skip.js"); t2.sb.__now += 9000; t2.run();
  const m = t2.messages.find((x) => x.type === "ytBypass");
  ok("Playback ID, second strike within 3 min of the reload → bypass (full window, reason: playback) + reload", !!m && m.reason === "playback" && t2.sb.__reloads === 1);
  const t3 = ytTab({ now: now + 30 * 60 * 1000, storage: { enabled: true }, session: Object.assign({}, t.session), els });
  t3.load("youtube_skip.js"); t3.sb.__now += 9000; t3.run();
  ok("Playback ID 30 min after an old strike: a new incident → one reload again, no bypass", t3.sb.__reloads === 1 && t3.messages.length === 0);
}
{
  // последователността на собственика: засядане → (F5) → засядане → …; F5 сам по себе си НЕ води до bypass
  let now = 40 * HOUR;
  const session = {};
  const doc = (seconds) => { const { t, v } = stalledTab({ now, session }); t.load("youtube_skip.js"); tick(t, v, seconds); now += seconds * 1000; return t; };
  let t = doc(20); // 20 s of a stuck start, then the owner presses F5
  ok("owner F5 at 20 s: nothing written, nothing sent — F5 alone is not a strike", t.sb.__reloads === 0 && t.messages.length === 0 && !session.tbab_yt_stage1_at);
  t = doc(20);     // F5 again at 20 s
  ok("owner F5 again at 20 s: still nothing (every F5 restarts the 25 s clock)", t.sb.__reloads === 0 && t.messages.length === 0 && !session.tbab_yt_stage1_at);
  t = doc(27);     // this time it waits
  ok("27 s without a frame → stage 1 (plain reload), no bypass yet", t.sb.__reloads === 1 && t.messages.length === 0 && !!session.tbab_yt_stage1_at);
  t = doc(10);     // the reloaded page; the owner hits F5 at 10 s
  ok("F5 10 s into the reloaded page: still no bypass", t.sb.__reloads === 0 && t.messages.length === 0);
  t = doc(27);     // 3 minutes have not passed → this stall is stage 2
  const m = t.messages.find((x) => x.type === "ytBypass");
  ok("…the next 25 s stall inside 3 min of stage 1 → the short stall bypass", !!m && m.reason === "stall" && t.sb.__reloads === 1);
}
{
  // службата: причина „stall“ → 30 мин и никога по-къс срок от вече действащия
  const bg = readFileSync(join(ROOT, "background.js"), "utf8");
  const h = (bg.match(/case "ytBypass": \{[\s\S]*?\n    \}\n/) || [""])[0];
  ok("service worker: YT_BYPASS_STALL_MS = 30 min, taken only for reason \"stall\"",
    /const YT_BYPASS_STALL_MS = 30 \* 60 \* 1000/.test(bg) && /msg\.reason === "stall" \? YT_BYPASS_STALL_MS : YT_BYPASS_MS/.test(h));
  ok("service worker: a shorter bypass never replaces a longer running one, and the alarm follows the stored end",
    /Math\.max\(/.test(h) && /alarms\.create\("yt-bypass-expire", \{ when: until \}\)/.test(h));
}


// ---------- 6.5.1: дневникът — какво се е случило с клипа (за „Engine health“), без адрес и без id ----------
const kinds = (t) => t.events.map((e) => e.k);
const onlyKindAndNumber = (t) => t.events.every((e) => Object.keys(e).every((k) => ["type", "k", "n"].includes(k)));
{
  // засядане, етап 1 → „reload-stall“; етап 2 → bypass (го пише SW) — от страницата нищо повече
  const now = 40 * HOUR;
  const { t, v } = stalledTab();
  t.load("youtube_skip.js"); tick(t, v, 27);
  ok("log: stall stage 1 → one 'reload-stall' event", kinds(t).join() === "reload-stall" && t.sb.__reloads === 1);
  const s2 = stalledTab({ session: { tbab_yt_noflags: "1", tbab_yt_stage1_at: String(now - 60 * 1000) } });
  s2.t.load("youtube_skip.js"); tick(s2.t, s2.v, 27);
  ok("log: stall stage 2 → no page event (the service worker logs the bypass with its reason)", s2.t.events.length === 0 && s2.t.messages.length === 1);
}
{
  // Playback ID: стабилна грешка → „error“ веднъж; първият удар → „reload-error“
  const els = { ".ytp-error": { textContent: "An error occurred. Please try again later. (Playback ID: AbC123)" } };
  const t = ytTab({ now: 20 * HOUR, storage: { enabled: true }, els });
  t.load("youtube_skip.js"); t.sb.__now += 9000; t.run(); t.sb.__now += 3000; t.run();
  ok("log: a stable Playback ID error → 'error' once, then 'reload-error'", kinds(t).join() === "error,reload-error");
  ok("log: the error text (it holds the Playback ID) never leaves the page", !JSON.stringify(t.events).includes("AbC123") && onlyKindAndNumber(t));
}
{
  // диалогът → „enforce“ веднъж на страница, колкото и пъти да се види
  const t = ytTab({ now: 20 * HOUR, storage: { enabled: true }, els: { "ytd-enforcement-message-view-model": enforcement, "tp-yt-iron-overlay-backdrop": [] } });
  t.load("youtube_skip.js"); t.run(); t.run();
  ok("log: the enforcement dialog → 'enforce' once per page", kinds(t).join() === "enforce");
}
{
  // повторен опит на youtube_main → „retry“; таванът на часовника важи и за дневника
  const { t, v } = stalledTab();
  t.load("youtube_skip.js");
  for (let k = 0; k < 30; k++) { tick(t, v, 1); t.retried(); t.retried(); }
  ok(`log: retries logged only when they restart the clock (${t.events.filter((e) => e.k === "retry").length}, at most 20)`, t.events.filter((e) => e.k === "retry").length === 20);
}
{
  // реклама: заглушена, после свършва → „ad“ с секундите
  const v = Object.assign(video(), { paused: false });
  let cls = "ad-showing";
  const t = ytTab({ now: 20 * HOUR, storage: { enabled: true }, els: { "video.html5-main-video, video": v } });
  t.sb.document.querySelector = (sel) => (sel === ".html5-video-player" ? player(cls) : sel.startsWith("video") ? v : null);
  t.load("youtube_skip.js");
  t.sb.__now += 14000; t.run();
  cls = "playing-mode"; t.run();
  const e = t.events.find((x) => x.k === "ad");
  ok("log: an ad that got through → 'ad' with its length in seconds (14)", !!e && e.n === 14);
  // по време на bypass рекламата не се пипа, но се записва отделно
  cls = "ad-showing";
  const t2 = ytTab({ now: 20 * HOUR, storage: { enabled: true, ytBypassUntil: 21 * HOUR }, els: {} });
  t2.sb.document.querySelector = (sel) => (sel === ".html5-video-player" ? player(cls) : sel.startsWith("video") ? v : null);
  t2.load("youtube_skip.js");
  v.muted = false; t2.sb.__now += 9000; t2.run();
  ok("log: during a bypass the ad is left alone (not muted)", v.muted === false);
  cls = "playing-mode"; t2.run();
  const b = t2.events.find((x) => x.k === "ad-bypass");
  ok("log: …and logged as 'ad-bypass' with its length (9)", !!b && b.n === 9 && !t2.events.some((x) => x.k === "ad"));
}
{
  // бавен старт: ≥ 3 s до първия кадър → „slow“ веднъж на клип; под 3 s и скрит таб — нищо
  const { t, v } = stalledTab();
  t.load("youtube_skip.js"); tick(t, v, 6); v.currentTime = 0.5; tick(t, v, 1); v.currentTime = 1.5; tick(t, v, 3);
  const e = t.events.filter((x) => x.k === "slow");
  ok(`log: a slow start → one 'slow' event with the seconds (${e.map((x) => x.n)})`, e.length === 1 && e[0].n >= 6 && e[0].n <= 8);
  const q = stalledTab();
  q.t.load("youtube_skip.js"); tick(q.t, q.v, 1); q.v.currentTime = 0.5; tick(q.t, q.v, 2);
  ok("log: a start under 3 s → nothing", !q.t.events.some((x) => x.k === "slow"));
  const h = stalledTab();
  h.t.sb.document.visibilityState = "hidden";
  h.t.load("youtube_skip.js"); tick(h.t, h.v, 10); h.t.sb.document.visibilityState = "visible"; tick(h.t, h.v, 1); h.v.currentTime = 0.5; tick(h.t, h.v, 1);
  ok("log: time in a hidden tab is not waiting (opened in the background, shown later) → nothing", !h.t.events.some((x) => x.k === "slow"));
  const p = stalledTab();
  p.v.paused = true;
  p.t.load("youtube_skip.js"); tick(p.t, p.v, 10); p.v.paused = false; tick(p.t, p.v, 1); p.v.currentTime = 0.5; tick(p.t, p.v, 1);
  ok("log: a paused clip (autoplay off) is not a slow start → nothing", !p.t.events.some((x) => x.k === "slow"));
  ok("log: page events carry only a kind and a number — never the address", onlyKindAndNumber(t) && !JSON.stringify(t.events).includes("watch"));
}
{
  // поройът от една страница се реже и в самия скрипт (SW има свой бюджет)
  const src = readFileSync(join(ROOT, "youtube_skip.js"), "utf8");
  ok("youtube_skip: the event sender is capped per page and never throws (old context after an update)",
    /const MAX_PAGE_EVENTS = \d+/.test(src) && /function logEvent\([\s\S]*?try \{[\s\S]*?sendMessage/.test(src));
}

done();
