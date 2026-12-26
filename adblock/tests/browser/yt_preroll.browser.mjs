// 6.6.0 — рекламата ПРЕДИ клипа, в истински Chromium срещу локалното копие на www.youtube.com:
//  1) пътищата, по които отговорът на плейъра може да мине покрай куките (адрес-обект с втори адрес, fetch/XHR/Request
//     от току-що вмъкната празна рамка по индекс, Shorts) — страницата не вижда рекламно поле по нито един;
//     и празната рамка не издава нищо: родни низове през toString на страницата и на рамката, нито един наш кадър;
//  2) един провален клип: той се презарежда чист (наше нищо в страницата, и в празните ѝ рамки), а друг раздел и друг
//     клип остават защитени; следващият клип в същия документ връща защитата; втори отказ → целият YouTube.
import { startYouTube } from "./_youtube_server.mjs";

let pass = 0, fail = 0;
const ok = (name, cond) => { if (cond) { pass++; console.log("  PASS " + name); } else { fail++; console.log("  FAIL " + name); } };

const X = "AAAAAAAAAA-", Y = "BBBBBBBBBB_";
const watch = (id) => "https://www.youtube.com/watch?v=" + id;
const PLAYER = { playabilityStatus: { status: "OK" }, streamingData: { formats: [1] }, adPlacements: [{ a: 1 }], adSlots: [{ s: 1 }], playerAds: [{ p: 1 }] };
const GAPS = `<!doctype html><html><head><script>
window.R = {}; const U = "/youtubei/v1/player?prettyPrint=false", FULL = location.origin + U;
const ads = (j) => ["adPlacements", "adSlots", "playerAds"].filter((k) => k in j).length;
const opt = { method: "POST", body: "{}" };
const shifty = () => { let n = 0; return { toString() { return n++ ? "//" : U; } }; }; // a hook that reads it twice sends the wrong one
const xhr = (X, u) => new Promise((res, rej) => { const x = new X(); x.open("POST", u); x.onload = () => { try { res(JSON.parse(x.responseText)); } catch (e) { res({}); } }; x.onerror = () => res({}); x.send("{}"); });
const frame = () => { const f = document.createElement("iframe"); document.documentElement.appendChild(f); return window[window.length - 1]; }; // by index, in the same tick
window.done = (async () => {
  const run = async (n, f) => { try { const j = await f(); R[n] = j.streamingData ? ads(j) : "no answer"; } catch (e) { R[n] = "ERR " + e; } };
  await run("string", async () => (await fetch(U, opt)).json());
  await run("URL object", async () => (await fetch(new URL(U, location), opt)).json());
  await run("Request", async () => (await fetch(new Request(U, opt))).json());
  await run("object with a second address", async () => (await fetch(shifty(), opt)).json());
  await run("XHR, object with a second address", () => xhr(XMLHttpRequest, shifty()));
  await run("frame fetch", async () => { const f = frame().fetch; return (await f.call(window, FULL, opt)).json(); });
  await run("frame XHR", () => xhr(frame().XMLHttpRequest, FULL));
  await run("frame Request", async () => { const W = frame(); return (await fetch(new W.Request(FULL, opt))).json(); });
  await run("frame fetch put on the page", async () => { const g = frame().fetch; const mine = window.fetch; Object.defineProperty(window, "fetch", { value: g.bind(window), configurable: true, writable: true }); const j = await (await window.fetch(FULL, opt)).json(); Object.defineProperty(window, "fetch", { value: mine, configurable: true, writable: true }); return j; });
  await run("frame inside a frame", async () => { const w = frame(); const f = w.document.createElement("iframe"); w.document.documentElement.appendChild(f); const g = w[0].fetch; return (await g.call(window, FULL, opt)).json(); });
  await run("srcdoc frame", async () => { const f = document.createElement("iframe"); f.srcdoc = "<p>x"; document.documentElement.appendChild(f); await new Promise((r) => { f.onload = r; }); return (await window[window.length - 1].fetch.call(window, FULL, opt)).json(); });
  await run("Shorts: reel_item_watch", async () => (await (await fetch("/youtubei/v1/reel/reel_item_watch", opt)).json()).playerResponse);
  const w = frame(), ts = Function.prototype.toString, wts = w.Function.prototype.toString;
  R.names = [ts.call(w.fetch), wts.call(w.fetch), wts.call(window.fetch), ts.call(w.XMLHttpRequest.prototype.open), ts.call(wts), wts.call(ts), wts.call(JSON.parse), wts.call(window.open)];
  const st = (f) => { try { f(); } catch (e) { return String(e.stack); } return ""; };
  R.stacks = [st(() => wts.call({})), st(() => w.XMLHttpRequest.prototype.open.call({}, "GET", "/")), await w.fetch("http://[").then(() => "", (e) => String(e.stack))];
  return R;
})();
</script></head><body></body></html>`;
// Показва диалога на YouTube на клип X само ако рекламите му ги няма — така YouTube вижда блокер.
const CLIP = `<!doctype html><html><head><script>
window.ready = (async () => {
  const j = await (await fetch("/youtubei/v1/player?prettyPrint=false", { method: "POST", body: "{}" })).json();
  const seen = { ads: "adPlacements" in j };
  const f = document.createElement("iframe"); document.documentElement.appendChild(f);
  seen.frameAds = "adPlacements" in await (await window[window.length - 1].fetch.call(window, location.origin + "/youtubei/v1/player", { method: "POST", body: "{}" })).json();
  seen.adBreak = await fetch("/youtubei/v1/player/ad_break", { method: "POST", body: "{}" }).then(() => "sent", () => "blocked");
  seen.slot = getComputedStyle(document.getElementById("slot")).display;
  if (!seen.ads && location.search.includes("${X}")) document.body.appendChild(document.createElement("ytd-enforcement-message-view-model")).textContent = "Ad blockers are not allowed on YouTube";
  return (window.seen = seen);
})();
</script></head><body><ytd-ad-slot-renderer id=slot>ad</ytd-ad-slot-renderer></body></html>`;

const { ctx, sw, close } = await startYouTube((q, r) => {
  const json = (o) => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify(o)); };
  if (q.url.startsWith("/youtubei/v1/reel/")) return json({ playerResponse: PLAYER });
  if (q.url.startsWith("/youtubei/")) return json(PLAYER);
  r.setHeader("content-type", "text/html");
  r.end(q.url.startsWith("/watch?v=gaps") ? GAPS : CLIP);
});
const open = async (url) => { const p = await ctx.newPage(); await p.goto(url); return p; };
// what the page sees once it has settled (a reload in between starts it over)
const seen = async (p, want) => {
  for (let i = 0; i < 40; i++) {
    const s = await p.evaluate(() => window.seen || null).catch(() => null);
    if (s && (!want || want(s))) return s;
    await p.waitForTimeout(250);
  }
  return p.evaluate(() => window.seen || {}).catch(() => ({}));
};
const isProtected = (s) => s.ads === false && s.frameAds === false && s.adBreak === "blocked" && s.slot === "none";
const isClean = (s) => s.ads === true && s.frameAds === true && s.adBreak === "sent" && s.slot !== "none";
try {
  // ---------- 1) нищо не минава покрай куките ----------
  const g = await open("https://www.youtube.com/watch?v=gaps");
  const R = await g.evaluate(() => window.done);
  const { names, stacks, ...paths } = R;
  for (const [name, n] of Object.entries(paths)) ok(`no ad field reaches the page: ${name} (${n})`, n === 0);
  const native = (n) => `function ${n}() { [native code] }`;
  ok(`a blank frame's hooks stringify as native, asked from the page and from the frame (${names.join(" | ")})`,
    names.join() === [native("fetch"), native("fetch"), native("fetch"), native("open"), native("toString"), native("toString"), native("parse"), native("open")].join());
  ok("…and an error through them has no frame of ours", stacks.length === 3 && stacks.every((s) => s && !/chrome-extension:/.test(s)));
  await g.close();

  // ---------- 2) един провален клип не пуска рекламите в целия YouTube ----------
  const b = await open(watch(Y));
  ok("another tab, another clip: protected", isProtected(await seen(b)));
  const a = await open(watch(X));
  const clean = await seen(a, isClean);
  ok(`the clip YouTube refuses: reloaded as a clean client — nothing of ours in it, its blank frames included (${JSON.stringify(clean)})`, isClean(clean));
  const state = () => sw.evaluate(() => chrome.storage.local.get(["ytBypassUntil", "ytBypassClips", "ytLog"]));
  const s1 = await state();
  ok(`…the bypass is for that clip only, 30 min (${JSON.stringify(s1.ytBypassClips)})`, JSON.stringify(s1.ytBypassClips) === JSON.stringify([X]) && s1.ytBypassUntil - Date.now() < 31 * 60 * 1000);
  ok("…the log says so without naming the clip", s1.ytLog.some((e) => e.k === "bypass-clip") && !JSON.stringify(s1.ytLog).includes(X));
  await b.reload();
  ok("the other tab, reloaded meanwhile: still protected", isProtected(await seen(b)));
  const e = await open("https://www.youtube.com/embed/" + X + "?rel=0");
  ok("the same clip embedded: clean too", isClean(await seen(e)));
  await e.close();
  await a.evaluate((u) => { window.seen = null; history.pushState({}, "", u); }, watch(Y)); // YouTube's own navigation: no new document
  const back = await seen(a, isProtected);
  ok(`the next clip in the same tab: the page is loaded once more and protected again (${JSON.stringify(back)})`, isProtected(back));
  // the same clip again, now protected from the start of the hour's second refusal → all of YouTube
  await sw.evaluate(() => endYtBypass("user"));
  const c = await open(watch(X));
  await seen(c, isClean);
  const s2 = await state();
  ok("refused again within the hour → all of YouTube for 30 min", !s2.ytBypassClips && s2.ytBypassUntil > Date.now());
  await b.reload();
  ok("…the other tab plays with ads then", isClean(await seen(b)));
  await sw.evaluate(() => endYtBypass("user"));
  await b.reload();
  ok("…and is protected once it is over", isProtected(await seen(b, isProtected)));
} finally {
  await close();
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
