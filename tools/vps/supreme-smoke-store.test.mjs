// supreme-smoke-store.test.mjs — деплой на Supreme Bot, докато магазинът в Discord не е отворен.
//
// Инцидент (22.12.2026): собственикът пусна деплой от vpsdash. Панелът вика същия fetch-deploy.sh,
// но няма как да подаде SMOKE_ALLOW_BILLING_UNCONFIGURED=1 → smoke.sh падаше само на магазина,
// autodeploy.sh обявяваше провал и `current` не мърдаше, макар всичко друго да работи.
// Решение на собственика: без магазин деплоят минава, без флаг, откъдето и да е пуснат.
//
// Правилото: НИТО ЕДНО SKU = магазинът не е отворен → бележка. Всичко друго е грешка в настройката
// и спира деплоя: половин магазин, липсващо приложение, отговор с непозната форма.
//
// Тестът е ИЗПЪЛНИМ: истинският smoke.sh срещу локален сървър, който отговаря като здрав продукт.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SMOKE = join(root, "SupremeDiscordBot", "deploy", "smoke.sh");

const billing = ({ app = "1495342622670323743", premium = null, whitelabel = null } = {}) => ({
  provider: "discord",
  discord: {
    enabled: true,
    configured: Boolean(app && premium && whitelabel),
    applicationId: app,
    storeUrl: app ? `https://discord.com/application-directory/${app}/store` : null,
    plans: {
      premium: { label: "Premium", monthlyEur: "4.99", skuId: premium, url: null },
      whitelabel: { label: "White-label", monthlyEur: "9.99", skuId: whitelabel, url: null },
    },
  },
  stripe: { purchasesEnabled: false, legacyManagement: true },
});

const page = (path) => `<link rel="canonical" href="https://x.test${path}"><div id="root"></div>`;
const PAGES = ["/", "/terms", "/dashboard", "/privacy", "/cookies", "/eula", "/accessibility", "/features/discord-leveling-game"];

// Първият сегмент на адреса избира състоянието (/<случай>/api/…) — случаите вървят едновременно.
const cases = new Map();
let server, port;
before(async () => {
  server = createServer((req, res) => {
    const [, key, rest] = /^\/([^/]+)(\/.*)?$/.exec(req.url) || [];
    const path = rest || "/";
    const c = cases.get(key);
    const send = (code, type, body = "", headers = {}) => { res.writeHead(code, { "content-type": type, ...headers }); res.end(body); };
    if (!c) return send(500, "text/plain");
    if (path === "/api/billing/config") return send(200, "application/json", JSON.stringify(c.billing));
    if (path === "/api/health") return send(200, "application/json", '{"status":"ok","database":"up"}');
    if (path === "/api/status/probe") return send(200, "text/plain");
    if (path === "/api/servers") return send(c.guard ?? 401, "application/json", "{}");
    if (path.startsWith("/api/stripe/status/")) return send(401, "application/json", "{}");
    if (path === "/robots.txt") return send(200, "text/plain", "User-agent: *\n");
    if (path === "/sitemap.xml") return send(200, "application/xml", "<urlset></urlset>");
    if (path === "/llms.txt") return send(200, "text/plain", "# Supreme Bot\n");
    if (path === "/game/companions/lime-blip-1.jpg") return send(200, "image/jpeg", "x");
    if (path === "/support") return send(302, "text/plain", "", { location: "https://discord.gg/test" });
    if (PAGES.includes(path)) return send(200, "text/html", page(path));
    return send(404, "text/html", "404");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});
after(() => server.close());

let n = 0;
function smoke(state, env = {}) {
  const key = `c${++n}`;
  cases.set(key, state);
  const { SMOKE_ALLOW_BILLING_UNCONFIGURED: _drop, ...clean } = process.env;
  return new Promise((resolve, reject) => {
    const p = spawn("bash", [SMOKE], {
      env: { ...clean, NO_PROXY: "127.0.0.1", no_proxy: "127.0.0.1", BASE: `http://127.0.0.1:${port}/${key}`, COMPOSE_DIR: "/nonexistent", ...env },
    });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("error", reject);
    p.on("close", (code) => resolve({ code, out }));
  });
}
const failures = (out) => out.split("\n").filter((l) => l.includes("✗") && !l.includes("Smoke падна"));

test("без нито едно SKU деплоят минава БЕЗ флаг, а липсата на магазин се казва", async () => {
  const r = await smoke({ billing: billing() });
  assert.deepEqual(failures(r.out), []);
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /·.*магазин.*не е отворен/i);
});

test("отворен магазин (двете SKU) минава като проверка, не като бележка", async () => {
  const r = await smoke({ billing: billing({ premium: "111", whitelabel: "222" }) });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /✓.*магазинът е конфигуриран/);
});

test("половин магазин спира деплоя — в двете посоки", async () => {
  const rs = await Promise.all([smoke({ billing: billing({ premium: "111" }) }), smoke({ billing: billing({ whitelabel: "222" }) })]);
  for (const r of rs) {
    assert.equal(r.code, 1, r.out);
    assert.equal(failures(r.out).length, 1, r.out);
    assert.match(r.out, /DISCORD_SKU_PREMIUM.*DISCORD_SKU_WHITELABEL/);
  }
});

test("липсващо приложение (DISCORD_CLIENT_ID) спира деплоя и без SKU", async () => {
  const r = await smoke({ billing: billing({ app: null }) });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /✗.*DISCORD_CLIENT_ID/);
});

test("отговор без планове не се чете като „няма магазин“", async () => {
  const r = await smoke({ billing: { provider: "discord", discord: { configured: false, applicationId: "1" } } });
  assert.equal(r.code, 1, r.out);
});

test("старият флаг още работи — командите по бележките остават верни", async () => {
  const r = await smoke({ billing: billing({ premium: "111" }) }, { SMOKE_ALLOW_BILLING_UNCONFIGURED: "1" });
  assert.equal(r.code, 0, r.out);
});

test("без магазин другите проверки пак спират деплоя (гардът за вход е паднал)", async () => {
  const r = await smoke({ billing: billing(), guard: 200 });
  assert.equal(r.code, 1, r.out);
  assert.equal(failures(r.out).length, 1, r.out);
});
