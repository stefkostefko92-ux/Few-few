// Симулиран YouTube за тестовете: раздел за content scripts (ISOLATED world — youtube_skip/youtube_loader),
// страница за youtube_main (MAIN world) и плейърът ѝ. Само това, което скриптовете ползват.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { runInNewContext, runInContext } from "node:vm";
import { ROOT } from "./_harness.mjs";

const src = (f) => readFileSync(join(ROOT, f), "utf8");
export const HOUR = 3600 * 1000;

// ---- симулиран YouTube таб за content scripts (ISOLATED world) -------------
export function ytTab({ now = 10 * HOUR, storage = {}, session = {}, els = {}, reply = () => ({ ok: true }), href = "https://www.youtube.com/watch?v=dQw4w9WgXcQ" } = {}) {
  const sb = { __now: now, __reloads: 0 };
  sb.window = sb;
  sb.console = { warn() {}, log() {} };
  sb.Date = { now: () => sb.__now };
  sb.Number = Number;
  sb.location = { hostname: "www.youtube.com", href, reload() { sb.__reloads++; } };
  sb.sessionStorage = {
    getItem: (k) => (k in session ? session[k] : null),
    setItem: (k, v) => { session[k] = String(v); },
    removeItem: (k) => { delete session[k]; },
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
  // the notes youtube_main (MAIN world) sends on the document: "retry", "spent", "refused"
  const signal = (name) => (docListeners["tbab-yt-" + name] || []).forEach((f) => f({ type: "tbab-yt-" + name }));
  const retried = () => signal("retry");
  // YouTube opens another page without loading a new document (pushState), then changes its DOM
  const goTo = (url) => { sb.location.href = url; run(); };
  return { sb, attrs, created, dispatched, messages, events, session, load, run, change, signal, retried, goTo };
}

// ---- youtube_main (MAIN world) ----
// Скриптът се зарежда с името, което има в браузъра (chrome-extension://…), за да се види дали
// кадрите му изтичат в e.stack. Promise е от отделен realm: куката на .then не пипа самия тест.
const REQUESTS = new WeakMap(); // every Request → its address
export const PLAYER_URL = "https://www.youtube.com/youtubei/v1/player?prettyPrint=false";
const MAIN_URL = "chrome-extension://abcdefghijklmnop/youtube_main.js";
export function ytPage(responses, before = {}, { host = "www.youtube.com", path = "/watch", search = "?v=vid1", pre = null, session = {}, protocol = "https:" } = {}) {
  const RealmPromise = runInNewContext("Promise");
  const sb = { Proxy, Reflect, WeakMap, WeakSet, Object, Array, JSON, RegExp, String, Number, Promise: RealmPromise, Function, Error, TypeError, URLSearchParams };
  sb.window = sb;
  sb.console = { warn() {} };
  sb.__now = 1_800_000_000_000;
  sb.Date = { now: () => sb.__now };
  sb.location = { protocol, hostname: host, pathname: path, search };
  sb.sessionStorage = { getItem: (k) => (k in session ? session[k] : null), setItem: (k, v) => { session[k] = String(v); } };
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
  class Req { // `url` is a getter with a brand check on the prototype; the brand is one for all frames, as in a browser
    get url() { if (!REQUESTS.has(this)) throw new TypeError("Illegal invocation"); return REQUESTS.get(this); }
    constructor(input, init = {}) { REQUESTS.set(this, REQUESTS.has(input) ? input.url : String(input)); this.method = init.method || (input instanceof Req ? input.method : "GET"); this.body = init.body !== undefined ? init.body : input instanceof Req ? input.body : undefined; }
    clone() { return new Req(this); }
    text() { return Promise.resolve(this.body || ""); }
  }
  sb.Request = Req;
  sb.Event = class { constructor(type) { this.type = type; } };
  const calls = [];
  sb.fetch = function fetch(input, init) {
    const raw = init && init.body ? init.body : REQUESTS.has(input) ? input.body : null;
    const body = raw ? JSON.parse(raw) : null;
    calls.push({ url: String(REQUESTS.has(input) ? input.url : input), body, flagged: !!body?.playbackContext?.contentPlaybackContext?.isInlinePlaybackNoAd });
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
  const PLAYER = PLAYER_URL;
  const playerBody = () => JSON.stringify({ videoId: "vid1", context: { client: { clientName: "WEB", clientScreen: "WATCH" } }, playbackContext: { contentPlaybackContext: { referer: "https://www.youtube.com/", lactMilliseconds: "-1" } }, attestationRequest: { omitBotguardData: true } });
  const call = (url = PLAYER, body = JSON.stringify({ videoId: "x", context: {} })) => sb.fetch(url, { method: "POST", body });
  const config = (cfg) => (winListeners["tbab-yt-cfg"] || []).forEach((f) => f({ detail: JSON.stringify(cfg) }));
  const tick = (n = 1, ms = 500) => { for (let i = 0; i < n; i++) { sb.__now += ms; sb.__intervals.forEach((f) => f()); } };
  // code run by "the page" itself (its own Map / arrays — the realm youtube_main hooked)
  const inPage = (code) => runInContext(code, sb);
  const domLoaded = () => (docListeners.DOMContentLoaded || []).forEach((f) => f({ type: "DOMContentLoaded" }));
  return { sb, ids, els, events, calls, call, config, sent, XHR, Resp, Req, IFrame_, mos, tick, inPage, domLoaded, PLAYER, playerBody, RealmPromise };
}

export function fakePlayer(p, state) {
  const mp = {
    loads: [], seeks: [],
    classList: { contains: (c) => c === "ad-showing" && !!state.ad },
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
