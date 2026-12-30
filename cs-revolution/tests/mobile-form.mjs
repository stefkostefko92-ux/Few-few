// Формата за контакт на телефон: докосване по докосване, в истински Chromium. Пази грешката от 12.2026 —
// затвореното меню беше невидимо, но подменюто му лежеше над страницата и ловеше докосванията.
//   NODE_PATH=$(npm root -g) node tests/mobile-form.mjs [папка=public]        (иска playwright; ~30 s)
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const root = path.resolve(process.argv[2] || "public");
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".webp": "image/webp", ".woff2": "font/woff2", ".png": "image/png", ".jpg": "image/jpeg" };
const SIZES = [[320, 568], [360, 640], [390, 844], [412, 915], [768, 1024], [844, 390]];
const PAGES = ["/", "/en/", "/bg/", "/contatti/", "/en/contact/", "/bg/kontakti/"];
const fails = [], talk = {};   // talk[език] = { reply, posts }: трите попълвания вървят успоредно
const check = (ok, what) => { if (!ok) fails.push(what); };

const server = http.createServer((q, r) => {
  if (q.method === "POST") {
    let b = ""; q.on("data", (d) => (b += d));
    return q.on("end", () => { const v = q.url.includes("contact") ? JSON.parse(b) : null, k = v && talk[v.lang]; if (k) k.posts.push(v); r.writeHead(k ? k.reply[0] : 204, { "content-type": "application/json" }); r.end(k ? k.reply[1] : undefined); });
  }
  let p = path.join(root, decodeURIComponent(q.url.split("?")[0])); if (p.endsWith("/")) p += "index.html";
  fs.readFile(p, (e, d) => { r.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "application/octet-stream" }); r.end(d); });
}).listen(0);
await new Promise((ok) => server.once("listening", ok));
const base = `http://127.0.0.1:${server.address().port}`, browser = await chromium.launch();
const open = async (url, w, h) => {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: true, hasTouch: true, serviceWorkers: "block", reducedMotion: "reduce" });
  const g = await c.newPage(); g.on("pageerror", (e) => check(false, `${url} ${w}: ${e.message}`));
  await g.route((u) => !u.href.startsWith(base), (r) => r.abort()); await g.goto(base + url, { waitUntil: "load" }); return g;
};

// 1. пръстът стига до всяко поле: трите места на екрана, левия и десния край
let taps = 0;
const reach = async ([url, w, h]) => {
  const g = await open(url, w, h);
  for (const at of [0.25, 0.5, 0.8]) {
    const r = await g.evaluate(async ([a, vh]) => {
      const out = [], wait = () => new Promise((ok) => setTimeout(ok, 60)); let n = 0;
      for (const e of document.querySelectorAll("#form input,#form select,#form textarea,#form button")) {
        const b0 = e.getBoundingClientRect(); scrollBy({ top: b0.top + b0.height / 2 - vh * a, behavior: "instant" }); await wait();
        const b = e.getBoundingClientRect(); if (b.top < 62 || b.bottom > vh) continue;
        for (const x of [0.1, 0.92]) { n++; const t = document.elementFromPoint(b.left + b.width * x, b.top + b.height / 2); if (t !== e && !e.contains(t)) out.push(`${e.name || e.type}@${a} → ${t ? t.tagName + "." + t.className : "нищо"}`); }
      }
      return [n, out];
    }, [at, h]);
    taps += r[0]; for (const x of r[1]) fails.push(`${url} ${w}×${h}: ${x}`);
  }
  await g.context().close();
};
const jobs = PAGES.flatMap((u) => SIZES.map(([w, h]) => [u, w, h]));
await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await reach(jobs.shift()); }));

// 2. менюто се отваря, подменюто е за докосване; затворено — нищо от него не се хваща
{
  const g = await open("/bg/kontakti/", 390, 844), link = g.locator(".nav-dd-m a").first();
  check(!(await link.isVisible()), "затвореното меню има видими връзки");
  await g.locator(".nav-toggle").tap(); await g.waitForTimeout(450); check(await link.isVisible(), "отвореното меню не показва подменюто");
  await g.locator(".nav-toggle").tap(); await g.waitForTimeout(450); check(!(await link.isVisible()), "след затваряне подменюто остава");
  await g.context().close();
}

// 3. попълване с пръст: грешка до полето, данните стигат, отговорът се вижда на екрана
const fill = async ([url, lang, name, text]) => {
  const k = (talk[lang] = { reply: [200, '{"ok":true}'], posts: [] });
  const g = await open(url, 390, 844), f = g.locator("#form"), send = f.locator("button[type=submit]"), seen = (s) => g.evaluate((q) => { const e = document.querySelector(q), r = e && e.getBoundingClientRect(); return !!r && r.height > 0 && r.top >= 62 && r.bottom <= innerHeight; }, s);
  const answered = async () => { await g.waitForFunction(() => { const m = document.querySelector("#form .msg"); return !m.hidden && !document.querySelector("#form button[type=submit]").disabled; }, null, { timeout: 8000 }).catch(() => check(false, `${url}: няма отговор до 8 s`)); await g.waitForTimeout(150); };
  const near = (n) => `#form label:has([name=${n}]) .bad`;
  await send.tap(); await g.waitForTimeout(300);
  check(k.posts.length === 0, `${url}: празна форма тръгна`); check(await seen(near("name")), `${url}: грешката за името не се вижда`);
  for (const [n, t] of [["name", name], ["email", "proba@example"], ["message", text]]) {
    await f.locator(`[name=${n}]`).tap(); await g.waitForTimeout(700);   // човешка пауза: две докосвания на едно място до ~0,5 s браузърът брои за двойно
    await g.keyboard.type(t); check((await f.locator(`[name=${n}]`).inputValue()) === t, `${url}: написаното в ${n} се губи`);
  }
  await f.locator("[name=solution]").selectOption("web"); await send.tap(); await g.waitForTimeout(300);
  check(k.posts.length === 0, `${url}: сбъркан имейл тръгна`); check(await seen(near("email")), `${url}: грешката за имейла не се вижда`); check(!(await f.locator("label:has([name=name]) .bad").count()), `${url}: грешката за името остана`);
  await f.locator("[name=email]").fill("proba@example.com"); k.reply = [500, "<html>"]; await send.tap(); await g.waitForFunction(() => document.querySelector("#form .msg").textContent === document.querySelector("#form .msg").dataset.err, null, { timeout: 8000 }).catch(() => {}); await answered();
  check(await seen("#form .msg.err"), `${url}: неуспехът не се вижда`); check((await f.locator("[name=name]").inputValue()) === name, `${url}: неуспехът изтри написаното`);
  k.posts.length = 0; k.reply = [200, '{"ok":true}']; await send.tap(); await g.waitForFunction(() => document.querySelector("#form .msg").textContent === document.querySelector("#form .msg").dataset.ok, null, { timeout: 8000 }).catch(() => {}); await answered();
  check(k.posts.length === 1 && k.posts[0].name === name && k.posts[0].message === text && k.posts[0].solution === "web", `${url}: данните не стигнаха`); check(await seen("#form .msg:not(.err)"), `${url}: „изпратено“ не се вижда`);
  await g.context().close();
};
await Promise.all([["/bg/kontakti/", "bg", "Проба Пробова", "Искам сайт за сервиз."], ["/contatti/", "it", "Prova Prova", "Vorrei un sito."], ["/en/", "en", "Test Person", "I need a website."]].map(fill));
await browser.close(); server.close();
console.log(`Докосвания: ${taps}, грешки: ${fails.length}`); for (const f of fails.slice(0, 25)) console.log("  ✗ " + f);
process.exit(fails.length ? 1 : 0);
