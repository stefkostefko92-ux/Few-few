// artifact-dir.test.mjs — артефактът на флота като папка от малки файлове (11.12.2026).
//
// Причината: публикуващият чете ВСИЧКО, което публикува, а три монолита (≈6 MB) не се четат — правилото
// „поука ⇒ артефактът се публикува“ стана неизпълнимо. Тестовете заковават: обвивките са тънки, кодът и
// данните са в отделни файлове под лимита на партида, поука на един агент качва само неговите файлове +
// индексите, личността не е в първото зареждане, тайна в кой да е текстов файл спира билда, а разликата
// спрямо живия списък маха монолитите. В Chromium (ако го има) — страниците работят от папката.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildDir, trimGalaxyAgent, splitInline, galaxyPage, docsIndex, parseLive, diffManifest, manifestOf,
  planBatches, rankOf, report, AGENTS_LOAD, BATCH_KB, REPO_BLOB,
} from "./artifact-dir.mjs";
import { dashReader, repoReader } from "./build-artifact.mjs";
import { launchChromium } from "../lib/browser.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const APP_HTML = readFileSync(join(ROOT, "agents-dashboard", "app.html"), "utf8");
const LIVE = join(ROOT, "tools", "docs", "fixtures", "artifact-live-2026-12-11.json");

/** Четци върху работното дърво, с подменен agents.json (за „поука на един агент“ и „тайна в поука“). */
function readers(patch = null) {
  const dash = dashReader(null, ROOT), repo = repoReader(null, ROOT);
  if (!patch) return { dash, repo, appHtml: APP_HTML };
  const roster = patch(JSON.parse(dash.read("agents.json")));
  const text = JSON.stringify(roster, null, 2);
  return {
    dash: { ...dash, read: (p) => (p === "agents.json" ? text : dash.read(p)) },
    repo: { ...repo, read: (p) => (p === "agents-dashboard/agents.json" ? text : repo.read(p)) },
    appHtml: APP_HTML,
  };
}
const base = buildDir(readers());
const byPath = new Map(base.files.map((f) => [f.path, f]));
const size = (f) => Buffer.byteLength(f.data);
const roster = JSON.parse(readFileSync(join(ROOT, "agents-dashboard", "agents.json"), "utf8"));

test("папката: тънки обвивки, код и данни във файлове под лимита, растерни маскоти, без SVG и base64", () => {
  const ids = roster.agents.map((a) => a.id);
  for (const id of ids) {
    for (const p of [`data/app/${id}.json`, `data/persona/${id}.json`, `data/agents/${id}.json`, `mascots/${id}-icon3d.webp`, `mascots/${id}-portrait3d.webp`])
      assert.ok(byPath.has(p), `липсва ${p}`);
  }
  const index = byPath.get("index.html").data, galaxy = byPath.get("galaxy.html").data;
  assert.ok(size(byPath.get("index.html")) < 8 * 1024, `index.html е обвивка: ${size(byPath.get("index.html"))} B`);
  assert.ok(size(byPath.get("galaxy.html")) < 16 * 1024, `galaxy.html е обвивка: ${size(byPath.get("galaxy.html"))} B`);
  assert.doesNotMatch(index, /<!doctype|<html|<head>|<body/i, "главната страница е без обвивка — публикуването я слага");
  assert.match(galaxy, /^<!doctype html>/i, "galaxy.html е цял документ");
  assert.match(index, /<script type="application\/json" id="app-data">\{"from":"data\/app\.json"\}<\/script>/);
  for (const f of base.files) {
    assert.doesNotMatch(f.path, /\.svg$/i, "само растер");
    if (f.text) assert.ok(size(f) <= BATCH_KB * 1024, `${f.path}: ${(size(f) / 1024).toFixed(1)} KB > ${BATCH_KB} KB`);
    if (f.text && /\.(html|json)$/.test(f.path)) assert.doesNotMatch(f.data, /data:image\/[a-z+]+;base64,/i, `${f.path}: base64`);
  }
  assert.ok(!byPath.has("portraits.json"), "портретите са файлове в mascots/, не portraits.json");
  const app = JSON.parse(byPath.get("data/app.json").data);
  assert.deepEqual(app.agents, ids);
  assert.equal(app.mascots.portraits.kodadjiyata, "mascots/kodadjiyata-portrait3d.webp");
  assert.equal(base.missing.length, 0, `липсващи маскоти: ${base.missing}`);
});

test("личността е отделно, по агент — не е в картата и не е в първото зареждане", () => {
  for (const a of roster.agents) {
    assert.equal(JSON.parse(byPath.get(`data/app/${a.id}.json`).data).persona, undefined, `${a.id}: личността е в картата`);
    const p = JSON.parse(byPath.get(`data/persona/${a.id}.json`).data);
    assert.equal(p.id, a.id);
    assert.match(p.persona, /Нямаш инструменти/, "правилата на чата са вътре");
  }
  const app = byPath.get("app-2.js").data;
  assert.match(app, /data\/persona\/\$\{encodeURIComponent\(a\.id\)\}\.json/, "кодът тегли личността по агент");
});

test("пълните CLAUDE.md текстове не влизат: docs.js е индекс с адрес в GitHub", () => {
  const docs = byPath.get("docs.js").data;
  assert.ok(size(byPath.get("docs.js")) < 64 * 1024, `docs.js: ${size(byPath.get("docs.js"))} B`);
  const j = JSON.parse(/window\.__DOCS__ = (\{[\s\S]*\});\nvar docs/.exec(docs)[1]);
  assert.ok(j.files.length > 10 && j.index === true);
  assert.ok(j.files.every((f) => f.content.includes(`${REPO_BLOB}${f.path}`) && f.lines > 0));
  assert.throws(() => docsIndex("window.X = 1;"), /формата/);
});

test("галактиката: изрязани са само полета, които кодът не чете; редът е запазен", () => {
  const a = { id: "x", evolution: Array.from({ length: 20 }, (_, i) => ({ version: `${i}.0.0` })), activity: Array.from({ length: 30 }, (_, i) => ({ i })),
    knowledge: { lessons: 5, sources: 9, priorArt: ["много"], researchToolUses: 3 }, recentLessons: [{ text: "a" }], capabilities: ["c"], mission: "m" };
  const t = trimGalaxyAgent(a);
  assert.deepEqual(t.evolution.map((e) => e.version), ["14.0.0", "15.0.0", "16.0.0", "17.0.0", "18.0.0", "19.0.0"], "slice(-6) и последната версия");
  assert.deepEqual(t.activity, a.activity.slice(-8));
  assert.deepEqual(t.knowledge, { lessons: 5, sources: 9 });
  assert.deepEqual([t.recentLessons, t.capabilities, t.mission], [a.recentLessons, a.capabilities, a.mission]);
  // кодът на галактиката чете точно тези граници — ако се смени, изрязването трябва да се преразгледа
  const code = base.files.filter((f) => /^galaxy-\d+\.js$/.test(f.path)).map((f) => f.data).join("\n");
  assert.match(code, /\(a\.evolution \|\| \[\]\)\.slice\(-6\)/);
  assert.match(code, /\(a\.activity \|\| \[\]\)\.slice\(-8\)/);
  assert.equal((code.match(/\.activity\b/g) || []).length, 1, "нова употреба на activity — провери GALAXY_KEEP");
  assert.equal((code.match(/priorArt|researchToolUses/g) || []).length, 0, "кодът започна да чете изрязано поле от knowledge");
});

test("галактиката: празен и непроменлив FALLBACK, видима грешка вместо тихо празно табло; смяна на реда → fail closed", () => {
  const html = readFileSync(join(ROOT, "agents-dashboard", "index.html"), "utf8");
  const g = galaxyPage(html);
  const code = g.assets.map((a) => a.data).join("\n");
  assert.match(code, /const FALLBACK = \{"meta":\{\},"agents":\[\]\};/);
  assert.doesNotMatch(code, /fetch\("\.\/agents\.json"\)/);
  assert.match(code, /agentsLoadFailed/);
  assert.ok(g.jpg && g.jpg.length > 1000, "фонът е galaxy.jpg");
  assert.throws(() => galaxyPage(html.replace(AGENTS_LOAD, AGENTS_LOAD.replace("boot()", "boot( )"))), /редът, който тегли agents\.json/);
});

test("splitInline: `<style>` в низ вътре в скрипт не се пипа; importmap и JSON остават", () => {
  const r = splitInline('<style>a{}</style><script type="importmap">{}</script><script>const s = "<style>x</style>";</script><script type="application/json" id="d">{}</script>', "p");
  assert.deepEqual(r.assets.map((a) => a.path), ["p-1.css", "p-2.js"]);
  assert.match(r.assets[1].data, /<style>x<\/style>/);
  assert.match(r.html, /<script type="importmap">\{\}<\/script>/);
  assert.match(r.html, /<script type="application\/json" id="d">\{\}<\/script>/);
});

test("поука на ЕДИН агент → качват се само неговите файлове + индексите (десетки KB, не MB)", () => {
  const next = buildDir(readers((r) => {
    const a = r.agents.find((x) => x.id === "kodadjiyata");
    a.evolution = [...a.evolution, { version: "999.0.0", date: "2026-12-11", event: "учене", detail: "Научи: тестова поука за папката" }];
    a.activity = [...(a.activity || []), { date: "2026-12-11", type: "learning", summary: "Научи: тестова поука" }];
    a.recentLessons = [{ date: "2026-12-11", text: "тестова поука за папката", source: "тест" }, ...(a.recentLessons || [])];
    a.knowledge = { ...a.knowledge, lessons: (a.knowledge?.lessons || 0) + 1 };
    r.meta = { ...r.meta, updated: "2026-12-11T12:00:00Z" };
    return r;
  }));
  const r = report({ files: next.files, prev: manifestOf(base.files) });
  assert.deepEqual([...r.up].sort(), ["data/agents/kodadjiyata.json", "data/app.json", "data/app/kodadjiyata.json", "data/index.json", "data/persona/kodadjiyata.json"]);
  assert.deepEqual(r.removed, []);
  assert.ok(r.textUp < 100 * 1024, `текст за прочит: ${(r.textUp / 1024).toFixed(1)} KB`);
  assert.equal(r.binUp, 0);
  assert.equal(r.batches.length, 1);
  assert.deepEqual(r.batches[0].paths.slice(-2), ["data/app.json", "data/index.json"], "индексите след файловете по агент");
});

test("тайна в поука на агент → билдът спира и казва файла, не стойността (fail closed)", () => {
  const fake = ["gh", "p_", "A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"].join(""); // сглобена — не литерал
  assert.throws(() => buildDir(readers((r) => {
    r.agents.find((x) => x.id === "seo").recentLessons = [{ date: "2026-12-11", text: `ключ ${fake}`, source: "тест" }];
    return r;
  })), (e) => /шаблон за тайна/.test(e.message) && /data\/agents\/seo\.json|data\/app\/seo\.json|data\/persona\/seo\.json/.test(e.message) && !e.message.includes(fake));
});

test("спрямо живия списък: монолитите и старите файлове отиват в remove; партидите са в безопасен ред", () => {
  const live = parseLive(readFileSync(LIVE, "utf8"));
  assert.equal(live["index.html"], null, "непознат хеш");
  const r = report({ files: base.files, prev: live });
  assert.ok(r.removed.includes("portraits.json") && r.removed.includes("page-1.css") && r.removed.includes("page-2.js"));
  assert.ok(!r.removed.includes("index.html") && !r.removed.includes("galaxy.html"), "обвивките се подменят, не се трият");
  assert.ok(r.added.includes("data/persona/kodadjiyata.json") && r.changed.includes("index.html"));
  for (const b of r.batches) assert.ok(b.text <= BATCH_KB * 1024 || b.paths.length === 1, `партида ${(b.text / 1024).toFixed(0)} KB`);
  const order = r.batches.flatMap((b) => b.paths);
  assert.deepEqual(order.slice(-2), ["galaxy.html", "index.html"], "обвивките последни");
  for (let i = 1; i < order.length; i++) assert.ok(rankOf(order[i - 1]) <= rankOf(order[i]), `ред: ${order[i - 1]} → ${order[i]}`);
  // sha256 в base64 (ако list_files го дава така) = същото като hex
  const h = manifestOf([{ path: "a", data: "x" }]).a;
  assert.equal(parseLive({ files: [{ path: "/a", sha256: Buffer.from(h, "hex").toString("base64") }] }).a, h);
  assert.deepEqual(diffManifest(null, { a: "1" }), { added: ["a"], changed: [], removed: [] });
  assert.throws(() => parseLive("{}"), /формата/);
});

test("planBatches: голям текст се реже на партиди ≤ лимита, обвивките са в последната", () => {
  const f = (path, kb, text = true) => ({ path, data: Buffer.alloc(kb * 1024, 97).toString(), text });
  const files = [f("index.html", 2), f("galaxy.html", 5), f("data/app.json", 10), f("app-2.js", 90), f("mascots/a-icon3d.webp", 40, false),
    ...Array.from({ length: 10 }, (_, i) => f(`data/persona/a${i}.json`, 30))];
  const b = planBatches(files, files.map((x) => x.path), 150);
  assert.ok(b.every((x) => x.text <= 150 * 1024));
  assert.deepEqual(b.at(-1).paths.slice(-2), ["galaxy.html", "index.html"]);
  assert.equal(b[0].paths[0], "mascots/a-icon3d.webp");
});

// ── В браузъра: двете страници от папката ───────────────────────────────────────────────────────────
let server, url, browser, skip = null;
const reqs = [];
const MOCK = `window.__sampled = 0; window.claude = { use: async (cap) => {
  if (cap === "sample") return async () => { window.__sampled++; return { text: "x", truncated: false }; };
  if (cap === "db") return { collection: () => ({ doc: () => ({ get: async () => ({ exists: false }), set: async () => {} }) }) };
  if (cap === "user") return { id: async () => "u1" };
  return null; } };`;
const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css", json: "application/json", webp: "image/webp", jpg: "image/jpeg" };
before(async () => {
  server = createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, "http://x").pathname).slice(1);
    reqs.push(p);
    const f = byPath.get(p);
    if (!f) { res.writeHead(404); res.end(); return; }
    // главната страница — с обвивката, която публикуването слага
    const body = p === "index.html" ? `<!doctype html><html><head><meta charset=utf-8><style>[hidden]{display:none!important}</style></head><body>${f.data}</body></html>` : f.data;
    res.writeHead(200, { "content-type": TYPES[p.split(".").pop()] || "application/octet-stream" }); res.end(body);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  url = `http://127.0.0.1:${server.address().port}/`;
  const r = await launchChromium();
  if (r.error) skip = `няма Chromium: ${r.error}`; else browser = r.browser;
});
after(async () => { await browser?.close(); server?.close(); });

test("в Chromium: „Агентите“ от папката — всички карти, портрет в профила, личността идва чак с чата", async (t) => {
  if (skip) return t.skip(skip);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await p.addInitScript(MOCK);
  reqs.length = 0;
  await p.goto(`${url}index.html#kodadjiyata`);
  await p.waitForSelector(".card");
  assert.equal(await p.$$eval(".card", (n) => n.length), roster.agents.length);
  await p.waitForFunction(() => { const i = document.querySelector(".hero .ava img"); return i && /portrait3d\.webp$/.test(i.getAttribute("src")) && i.naturalWidth > 0; });
  assert.equal(reqs.filter((r) => r.startsWith("data/persona/")).length, 0, "личността не е в първото зареждане");
  await p.click('.tab >> text="Чат"');
  await p.waitForFunction(() => /пази само за теб/.test(document.querySelector(".chat-tools")?.textContent || ""));
  assert.deepEqual(reqs.filter((r) => r.startsWith("data/persona/")), ["data/persona/kodadjiyata.json"]);
  assert.equal(await p.evaluate(() => window.__sampled), 0, "моделът не е викан");
  assert.deepEqual(errors, []);
  await ctx.close();
});

test("в Chromium: галактиката от папката — 35 агента в списъка, индекс на документите, без грешки", async (t) => {
  if (skip) return t.skip(skip);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  const errors = [];
  p.on("pageerror", (e) => errors.push(String(e)));
  p.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await p.goto(`${url}galaxy.html`);
  await p.waitForFunction(() => typeof DATA !== "undefined" && DATA.agents.length > 0, null, { timeout: 15000 });
  assert.equal(await p.evaluate(() => DATA.agents.length), roster.agents.length);
  await p.click('#seg button[data-v="list"]');
  await p.waitForFunction((n) => document.querySelectorAll("#list .rec").length === n, roster.agents.length);
  await p.click('#seg button[data-v="docs"]');
  await p.waitForFunction(() => /github\.com\/stefkostefko92-ux\/Few-few\/blob\/main\//.test(document.getElementById("docsbody")?.textContent || ""));
  assert.deepEqual(errors, []);
  await ctx.close();
});
