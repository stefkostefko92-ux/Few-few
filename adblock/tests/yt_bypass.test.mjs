// YouTube: аварийният режим се вижда и се спира от човека, а какво се е случило остава в дневник (6.5.1).
// Доклад на собственика: „понякога клиповете не зареждат или точно преди тях тръгва 5–15 s реклама“. Двете са
// една верига (засядане → опити → презареждане → 30 мин без защита), но режимът беше невидим (само в
// Настройки), а следа нямаше. Тук: причината се пази с режима, дневникът е на устройството (без адрес и без id
// на клип), пише го само YouTube рамка, четат го и го спират само страниците на разширението.
import { ROOT, ok, done, loadBackground } from "./_harness.mjs";
import { makeChrome, sendMessage } from "./_chrome.mjs";

const MIN = 60 * 1000;
const mock = makeChrome({ storage: { enabled: true } });
globalThis.chrome = mock.chrome;
loadBackground({ chrome: mock.chrome });
void ROOT;

const yt = { id: "test-ext", url: "https://www.youtube.com/watch?v=abc", origin: "https://www.youtube.com" };
const embed = { id: "test-ext", url: "https://www.youtube-nocookie.com/embed/abc" };
const other = { id: "test-ext", url: "https://evil.example/page" };
const settle = () => new Promise((r) => setTimeout(r, 30));
const log = () => mock.store.get("ytLog") || [];
const until = () => Number(mock.store.get("ytBypassUntil")) || 0;
const BYPASS_RULE = 70000;

// 6.6.0: за кой клип важи режимът и кога става за целия YouTube — tests/yt_preroll.test.mjs; тук няма id в
// заявките, тоест режимът е за целия YouTube.

// ---------- 1) режимът пази причината; срокът зависи от нея ----------
{
  let r = await sendMessage(mock.listeners, { type: "ytBypass", reason: "stall" }, yt);
  await settle();
  const left = until() - Date.now();
  ok("stall → 30 min, reason stored, allow-all rule on", r && r.ok && left > 29 * MIN && left <= 30 * MIN && mock.store.get("ytBypassReason") === "stall" && mock.dynamic().some((x) => x.id === BYPASS_RULE));
  const e = log().at(-1);
  ok("log: the bypass with its reason and minutes", e && e.k === "bypass" && e.r === "stall" && e.n === 30 && typeof e.t === "number");

  r = await sendMessage(mock.listeners, { type: "ytBypass", reason: "playback" }, yt);
  await settle();
  ok("Playback ID the first time → still 30 min (until 6.6.0: 6 h at once)", r.ok && until() - Date.now() <= 30 * MIN);
  r = await sendMessage(mock.listeners, { type: "ytBypass", reason: "playback" }, yt);
  await settle();
  ok("…the third refusal in six hours → 6 h, the longer reason replaces the shorter one", r.ok && until() - Date.now() > 5.9 * 60 * MIN && mock.store.get("ytBypassReason") === "playback");

  r = await sendMessage(mock.listeners, { type: "ytBypass", reason: "stall" }, yt);
  await settle();
  ok("a stall during a 6 h bypass neither shortens it nor relabels it", until() - Date.now() > 5.9 * 60 * MIN && mock.store.get("ytBypassReason") === "playback");

  await sendMessage(mock.listeners, { type: "ytBypassEnd" }, yt);
  await settle();
  ok("a content script cannot end the bypass (extension pages only)", until() > Date.now());
}

// ---------- 2) „Опитай пак сега“: само от страница на разширението ----------
{
  const r = await sendMessage(mock.listeners, { type: "ytBypassEnd" });
  await settle();
  ok("ytBypassEnd from the popup: bypass gone, reason gone, rule removed", r && r.ok && !mock.store.has("ytBypassUntil") && !mock.store.has("ytBypassReason") && !mock.dynamic().some((x) => x.id === BYPASS_RULE));
  const e = log().at(-1);
  ok("log: ended by the user", e && e.k === "bypass-end" && e.r === "user");
  const n = log().length;
  await sendMessage(mock.listeners, { type: "ytBypassEnd" });
  await settle();
  ok("ending a bypass that is not running writes nothing", log().length === n);
}

// ---------- 3) изтичането също се записва ----------
{
  await sendMessage(mock.listeners, { type: "ytBypass", reason: "enforcement" }, yt);
  await settle();
  ok("enforcement → 6 h, reason stored", mock.store.get("ytBypassReason") === "enforcement");
  for (const f of mock.listeners.alarm) f({ name: "yt-bypass-expire" });
  await settle();
  ok("a late alarm (the bypass was extended meanwhile) ends nothing", until() > Date.now() && mock.dynamic().some((x) => x.id === BYPASS_RULE));
  mock.store.set("ytBypassUntil", Date.now() - 1000); // its time is up
  for (const f of mock.listeners.alarm) f({ name: "yt-bypass-expire" });
  await settle();
  const e = log().at(-1);
  ok("the expiry alarm ends it and logs why", !mock.store.has("ytBypassUntil") && !mock.store.has("ytBypassReason") && e.k === "bypass-end" && e.r === "expired");
}

// ---------- 3b) „Опитай пак“ и нов bypass едновременно: състоянието и правилото не се разминават ----------
{
  // a real Chrome answers DNR updates in milliseconds, not at once: that is where two paths used to cross
  const dnr = mock.chrome.declarativeNetRequest, fast = dnr.updateDynamicRules;
  const al = mock.chrome.alarms, fastClear = al.clear;
  dnr.updateDynamicRules = async (x) => { await new Promise((r) => setTimeout(r, 15)); return fast(x); };
  al.clear = async (x) => { await new Promise((r) => setTimeout(r, 30)); return fastClear(x); };
  await Promise.all([sendMessage(mock.listeners, { type: "ytBypass", reason: "stall" }, yt), sendMessage(mock.listeners, { type: "ytBypassEnd" })]);
  await settle();
  const on = until() > Date.now(), rule = mock.dynamic().some((x) => x.id === BYPASS_RULE);
  ok(`bypass + end at once: storage and the allow-all rule agree (${on ? "on" : "off"})`, on === rule);
  await Promise.all([sendMessage(mock.listeners, { type: "ytBypassEnd" }), sendMessage(mock.listeners, { type: "ytBypass", reason: "playback" }, yt)]);
  await settle();
  const on2 = until() > Date.now(), rule2 = mock.dynamic().some((x) => x.id === BYPASS_RULE);
  ok(`end + bypass at once: they agree too (${on2 ? "on" : "off"})`, on2 === rule2);
  await sendMessage(mock.listeners, { type: "ytBypassEnd" });
  await settle();
  dnr.updateDynamicRules = fast; al.clear = fastClear;
}

// ---------- 4) събития от страницата: само YouTube рамка, само познати видове, числата в граници ----------
{
  const before = log().length;
  await sendMessage(mock.listeners, { type: "ytEvent", k: "retry" }, yt);
  await sendMessage(mock.listeners, { type: "ytEvent", k: "ad", n: 14.6 }, embed);
  await sendMessage(mock.listeners, { type: "ytEvent", k: "slow", n: 1e9, url: "https://www.youtube.com/watch?v=secret" }, yt);
  await settle();
  const got = log().slice(before);
  ok("YouTube frames (www and the embed) write: retry, ad, slow", got.map((x) => x.k).join() === "retry,ad,slow");
  ok("numbers rounded and capped", got[1].n === 15 && got[2].n === 36000);
  ok("an entry holds only t, k, n, r — never an address or a video id", got.every((x) => Object.keys(x).every((k) => ["t", "k", "n", "r"].includes(k))) && !JSON.stringify(log()).includes("secret"));
  const n = log().length;
  await sendMessage(mock.listeners, { type: "ytEvent", k: "retry" }, other);
  await sendMessage(mock.listeners, { type: "ytEvent", k: "bypass", r: "stall" }, yt);
  await sendMessage(mock.listeners, { type: "ytEvent", k: "<img src=x>" }, yt);
  await sendMessage(mock.listeners, { type: "ytEvent", k: "ad", n: "12" }, yt);
  await settle();
  ok("ignored: another site, a kind only the service worker writes, an unknown kind", log().length === n + 1 && log().at(-1).n === undefined);
}

// ---------- 5) таван: последните 50; паралелните записи не се губят ----------
{
  mock.store.set("ytLog", []);
  await Promise.all(Array.from({ length: 12 }, () => sendMessage(mock.listeners, { type: "ytEvent", k: "retry" }, yt)));
  await settle();
  ok("12 events at once → 12 entries (writes are queued, not raced)", log().length === 12);
  mock.store.set("ytLog", Array.from({ length: 50 }, (_, i) => ({ t: i, k: "retry" })));
  await sendMessage(mock.listeners, { type: "ytEvent", k: "error" }, yt);
  await settle();
  ok("cap: 50 entries, the oldest one dropped", log().length === 50 && log()[0].t === 1 && log().at(-1).k === "error");
}

// ---------- 6) пороят от събития от една страница се реже ----------
{
  mock.store.set("ytLog", []);
  for (let i = 0; i < 60; i++) await sendMessage(mock.listeners, { type: "ytEvent", k: "retry" }, yt);
  await settle();
  ok(`a flood from the page is cut (${log().length} of 60 kept)`, log().length > 0 && log().length <= 30);
}

// ---------- 7) четенето: само страница на разширението ----------
{
  await sendMessage(mock.listeners, { type: "ytBypass", reason: "stall" }, yt);
  await settle();
  const r = await sendMessage(mock.listeners, { type: "getYtLog" });
  ok("getYtLog (popup/options): the log, the end time and the reason", r && Array.isArray(r.log) && r.log.length > 0 && r.until === until() && r.reason === "stall");
  ok("getYtLog from a content script: no answer", (await sendMessage(mock.listeners, { type: "getYtLog" }, yt)) === undefined);
  const st = await sendMessage(mock.listeners, { type: "getStats", tabUrl: "https://www.youtube.com/watch?v=abc" });
  ok("getStats on a YouTube tab: the popup learns until when", st && st.ytBypass && st.ytBypass.until === until());
  const other = await sendMessage(mock.listeners, { type: "getStats", tabUrl: "https://news.example.org/" });
  ok("getStats on any other site: nothing about YouTube (the popup stays as it is)", other && other.ytBypass === null);
  // the review card asks only where protection works — not on YouTube while ads are allowed there
  mock.store.set("installedAt", Date.now() - 8 * 86400000); mock.store.set("blockedTotal", 5000); mock.store.set("review", {});
  const onYt = await sendMessage(mock.listeners, { type: "getStats", tabUrl: "https://www.youtube.com/watch?v=abc" });
  const onNews = await sendMessage(mock.listeners, { type: "getStats", tabUrl: "https://news.example.org/" });
  ok("no review card on a YouTube tab during the bypass (it would be asked elsewhere)", onYt.review.ask === false && onNews.review.ask === true);
  await sendMessage(mock.listeners, { type: "resetStats" });
  ok("Settings → Reset statistics also clears the YouTube log", JSON.stringify(mock.store.get("ytLog")) === "[]");
}

done();
