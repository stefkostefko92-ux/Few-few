// backend/src/__tests__/stripePortalConfig.test.js
// 3.18.0 — К14 „Stripe портал само за управление“ (docs/AGENCY_REMOVAL_SPEC.md).
//
// Договорът:
//   • lib/stripePortal.js е единственото място с `billingPortal.sessions.create`;
//     всяка сесия носи `configuration`, което минава isManageOnly();
//   • конфигурацията се намира или създава от кода и се кешира 15 минути;
//     не може да се провери → POST /api/stripe/portal/:serverId → 503
//     PORTAL_UNAVAILABLE, без сесия, без кеш на грешката;
//   • STRIPE_PORTAL_CONFIGURATION_ID вече не решава нищо;
//   • scripts/stripe-setup.sh няма `subscription_update][enabled]=true` и
//     деактивира `supreme_v3_portal`;
//   • порталът НЕ зависи от BILLING_PROVIDER (наследените клиенти винаги могат
//     да отменят и да сменят карта).
//
// Тестовете са написани ПРЕДИ кода. lib/stripePortal.js се зарежда с
// `await import()` вътре във всеки тест, за да пада всеки поотделно.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import request from "supertest";
import { readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.STRIPE_SECRET_KEY = "sk_test_fake";
process.env.STRIPE_WEBHOOK_SECRET = "whsec_test_fake";
process.env.FRONTEND_URL = "https://supreme.example.com";
process.env.STRIPE_PRICE_PREMIUM_MONTH = "price_pm";
process.env.DISCORD_CLIENT_ID = "app123";
process.env.DISCORD_SKU_PREMIUM = "sku_prem";
process.env.DISCORD_SKU_WHITELABEL = "sku_wl";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

const stripeInstance = {
  webhooks: { constructEvent: vi.fn() },
  customers: { create: vi.fn() },
  checkout: { sessions: { create: vi.fn() } },
  billingPortal: {
    sessions: { create: vi.fn() },
    configurations: { list: vi.fn(), create: vi.fn() },
  },
  subscriptions: { retrieve: vi.fn(), cancel: vi.fn() },
};
vi.mock("stripe", () => ({ default: vi.fn(function () { return stripeInstance; }) })); // function, не arrow: vitest ≥4 строи мока с `new`
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(), dmUser: vi.fn(), reconcileWhitelabel: vi.fn(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.session = { userId: "u1" }; next(); },
  loadUser: (req, _res, next) => { req.user = { id: "u1", globalRole: "USER" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = join(HERE, "..");
const SCRIPT = join(HERE, "..", "..", "..", "scripts", "stripe-setup.sh");

const MARKER = "supreme_manage_only_v1";

// ─── Фикстури ─────────────────────────────────────────────────────────────────
/** Конфигурация така, както я връща Stripe: всички функции са изброени. */
function manageOnlyCfg(over = {}, featureOver = {}) {
  return {
    id: "bpc_ok",
    object: "billing_portal.configuration",
    active: true,
    metadata: { marker: MARKER },
    features: {
      invoice_history: { enabled: true },
      payment_method_update: { enabled: true },
      subscription_cancel: { enabled: true, mode: "at_period_end", cancellation_reason: { enabled: false, options: [] } },
      subscription_update: { enabled: false, products: null },
      subscription_pause: { enabled: false },
      customer_update: { enabled: false, allowed_updates: [] },
      ...featureOver,
    },
    ...over,
  };
}

/** Тампърирана: някой е включил смяна на план в Dashboard-а. */
const tamperedCfg = (id = "bpc_bad") => manageOnlyCfg({ id }, { subscription_update: { enabled: true } });

/**
 * Резултат от `configurations.list`: чете се и като Promise (`await …`, `.data`),
 * и като асинхронен итератор (`for await`) — тестът не гадае кой от двата ползва кодът.
 */
function stripeList(items) {
  const page = { object: "list", data: items, has_more: false };
  const p = Promise.resolve(page);
  p.data = items;
  p.autoPagingToArray = async () => items;
  p[Symbol.asyncIterator] = async function* () { for (const item of items) yield item; };
  return p;
}
function stripeListFails(err) {
  const p = Promise.reject(err);
  p.catch(() => {}); // без „unhandled rejection“, ако кодът ползва само итератора
  p[Symbol.asyncIterator] = async function* () { throw err; }; // eslint-disable-line require-yield
  return p;
}
const connectionError = () => Object.assign(new Error("An error occurred with our connection to Stripe."), { type: "StripeConnectionError" });

const idOf = (r) => (typeof r === "string" ? r : r?.id);
const portalList = () => stripeInstance.billingPortal.configurations.list;
const portalCreate = () => stripeInstance.billingPortal.configurations.create;
const sessionCreate = () => stripeInstance.billingPortal.sessions.create;

async function loadLib() {
  vi.resetModules(); // кешът на модула е част от поведението — всеки тест започва студен
  return import("../lib/stripePortal.js");
}
async function loadApp() {
  vi.resetModules();
  const router = (await import("../routes/stripe.js")).default;
  const app = express();
  app.use(express.json());
  app.use("/api/stripe", router);
  return app;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useRealTimers();
  delete process.env.BILLING_PROVIDER;
  delete process.env.STRIPE_PORTAL_CONFIGURATION_ID;
  prismaMock.server.findUnique.mockResolvedValue({ id: "s1", stripeCustomerId: "cus_1" });
  sessionCreate().mockResolvedValue({ id: "bps_1", url: "https://billing.stripe.com/session/x" });
});
afterEach(() => {
  vi.useRealTimers();
  delete process.env.BILLING_PROVIDER;
  delete process.env.STRIPE_PORTAL_CONFIGURATION_ID;
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К14.1 — isManageOnly()", () => {
  it("маркерът е supreme_manage_only_v1", async () => {
    const { PORTAL_MARKER } = await loadLib();
    expect(PORTAL_MARKER).toBe(MARKER);
  });

  it("валидна конфигурация (всички функции изброени, изключените неизвестни са ОК) → true", async () => {
    const { isManageOnly } = await loadLib();
    expect(isManageOnly(manageOnlyCfg())).toBe(true);
  });

  it("позволените четири функции могат да са включени (customer_update)", async () => {
    const { isManageOnly } = await loadLib();
    expect(isManageOnly(manageOnlyCfg({}, { customer_update: { enabled: true, allowed_updates: ["email"] } }))).toBe(true);
  });

  const violations = [
    ["subscription_update е включена", manageOnlyCfg({}, { subscription_update: { enabled: true } })],
    ["subscription_update липсва (трябва изрично false)", (() => { const c = manageOnlyCfg(); delete c.features.subscription_update; return c; })()],
    ["непозната/бъдеща включена функция (subscription_pause)", manageOnlyCfg({}, { subscription_pause: { enabled: true } })],
    ["отказът не е в края на периода", manageOnlyCfg({}, { subscription_cancel: { enabled: true, mode: "immediately" } })],
    ["друг маркер", manageOnlyCfg({ metadata: { marker: "supreme_v3_portal" } })],
    ["без маркер", manageOnlyCfg({ metadata: {} })],
    ["неактивна", manageOnlyCfg({ active: false })],
  ];
  it.each(violations)("%s → false", async (_name, cfg) => {
    const { isManageOnly } = await loadLib();
    expect(isManageOnly(cfg)).toBe(false);
  });

  it.each([null, undefined, {}])("празна конфигурация (%j) → false", async (cfg) => {
    const { isManageOnly } = await loadLib();
    expect(isManageOnly(cfg)).toBe(false);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К14.2 — ensureManageOnlyConfiguration(stripe)", () => {
  it("има валидна в списъка → ползва нея, нищо не създава", async () => {
    portalList().mockImplementation(() => stripeList([tamperedCfg("bpc_bad"), manageOnlyCfg({ id: "bpc_ok" })]));
    const { ensureManageOnlyConfiguration } = await loadLib();
    const r = await ensureManageOnlyConfiguration(stripeInstance);
    expect(idOf(r)).toBe("bpc_ok");
    expect(portalCreate()).not.toHaveBeenCalled();
  });

  it("няма никаква → създава една, изключена за смяна на план, без продукти и с маркер", async () => {
    portalList().mockImplementation(() => stripeList([]));
    portalCreate().mockImplementation(async (params) => ({ ...manageOnlyCfg({ id: "bpc_new" }), ...params, id: "bpc_new", active: true }));
    const { ensureManageOnlyConfiguration, isManageOnly } = await loadLib();
    const r = await ensureManageOnlyConfiguration(stripeInstance);
    expect(idOf(r)).toBe("bpc_new");
    expect(portalCreate()).toHaveBeenCalledTimes(1);
    const params = portalCreate().mock.calls[0][0];
    expect(params.features.subscription_update.enabled).toBe(false);
    expect(params.features.invoice_history.enabled).toBe(true);
    expect(params.features.payment_method_update.enabled).toBe(true);
    expect(params.features.subscription_cancel).toMatchObject({ enabled: true, mode: "at_period_end" });
    expect(params.metadata.marker).toBe(MARKER);
    expect(JSON.stringify(params)).not.toContain("products"); // никакви цени за смяна
    // каквото кодът създава, самият той го приема за „само за управление“
    expect(isManageOnly({ ...params, active: true })).toBe(true);
  });

  it("конфигурация с маркера, но с върната смяна на план (тампър) → пропуска се и се създава нова", async () => {
    portalList().mockImplementation(() => stripeList([tamperedCfg("bpc_bad")]));
    portalCreate().mockImplementation(async (params) => ({ ...params, id: "bpc_new", active: true }));
    const { ensureManageOnlyConfiguration } = await loadLib();
    const r = await ensureManageOnlyConfiguration(stripeInstance);
    expect(idOf(r)).toBe("bpc_new");
    expect(portalCreate()).toHaveBeenCalledTimes(1);
  });

  it("създаденото не минава isManageOnly → PortalUnavailableError (не се връща като годно)", async () => {
    portalList().mockImplementation(() => stripeList([]));
    portalCreate().mockResolvedValue(tamperedCfg("bpc_weird"));
    const { ensureManageOnlyConfiguration, PortalUnavailableError } = await loadLib();
    await expect(ensureManageOnlyConfiguration(stripeInstance)).rejects.toBeInstanceOf(PortalUnavailableError);
  });

  it("списъкът не може да се прочете → PortalUnavailableError, а грешката НЕ се кешира", async () => {
    portalList().mockImplementationOnce(() => stripeListFails(connectionError()));
    portalList().mockImplementation(() => stripeList([manageOnlyCfg({ id: "bpc_ok" })]));
    const { ensureManageOnlyConfiguration, PortalUnavailableError } = await loadLib();
    await expect(ensureManageOnlyConfiguration(stripeInstance)).rejects.toBeInstanceOf(PortalUnavailableError);
    // следващият опит пак пита Stripe и успява
    const r = await ensureManageOnlyConfiguration(stripeInstance);
    expect(idOf(r)).toBe("bpc_ok");
    expect(portalList()).toHaveBeenCalledTimes(2);
  });

  it("кеш 15 минути: втори опит след 14 мин не пита Stripe, след 16 мин пита пак", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-17T10:00:00Z") });
    portalList().mockImplementation(() => stripeList([manageOnlyCfg({ id: "bpc_ok" })]));
    const { ensureManageOnlyConfiguration } = await loadLib();
    await ensureManageOnlyConfiguration(stripeInstance);
    vi.setSystemTime(new Date("2026-12-17T10:14:00Z"));
    await ensureManageOnlyConfiguration(stripeInstance);
    expect(portalList()).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-17T10:16:00Z"));
    await ensureManageOnlyConfiguration(stripeInstance);
    expect(portalList()).toHaveBeenCalledTimes(2);
  });

  it("след изтичане на кеша изгубила годността си конфигурация се заменя", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-17T10:00:00Z") });
    portalList().mockImplementationOnce(() => stripeList([manageOnlyCfg({ id: "bpc_a" })]));
    const { ensureManageOnlyConfiguration } = await loadLib();
    expect(idOf(await ensureManageOnlyConfiguration(stripeInstance))).toBe("bpc_a");
    // някой в Dashboard-а връща смяната на план на bpc_a; има и друга годна
    portalList().mockImplementation(() => stripeList([tamperedCfg("bpc_a"), manageOnlyCfg({ id: "bpc_b" })]));
    vi.setSystemTime(new Date("2026-12-17T10:16:00Z"));
    expect(idOf(await ensureManageOnlyConfiguration(stripeInstance))).toBe("bpc_b");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К14.1 — createPortalSession(stripe, { customer, return_url })", () => {
  it("сесията носи конфигурацията, клиента и адреса за връщане", async () => {
    portalList().mockImplementation(() => stripeList([manageOnlyCfg({ id: "bpc_ok" })]));
    const { createPortalSession } = await loadLib();
    const session = await createPortalSession(stripeInstance, { customer: "cus_1", return_url: "https://supreme.example.com/dashboard/s1" });
    expect(session.url).toBe("https://billing.stripe.com/session/x");
    expect(sessionCreate()).toHaveBeenCalledTimes(1);
    expect(sessionCreate().mock.calls[0][0]).toMatchObject({
      customer: "cus_1", return_url: "https://supreme.example.com/dashboard/s1", configuration: "bpc_ok",
    });
  });

  it("конфигурация не може да се провери → хвърля PortalUnavailableError и НЕ създава сесия", async () => {
    portalList().mockImplementation(() => stripeListFails(connectionError()));
    const { createPortalSession, PortalUnavailableError } = await loadLib();
    await expect(createPortalSession(stripeInstance, { customer: "cus_1", return_url: "https://x.test" }))
      .rejects.toBeInstanceOf(PortalUnavailableError);
    expect(sessionCreate()).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
describe("К14.2/К14.4 — POST /api/stripe/portal/:serverId", () => {
  it("отваря сесия САМО с годна конфигурация — и при BILLING_PROVIDER по подразбиране (discord)", async () => {
    portalList().mockImplementation(() => stripeList([manageOnlyCfg({ id: "bpc_ok" })]));
    const app = await loadApp();
    const res = await request(app).post("/api/stripe/portal/s1").send({});
    expect(res.status).toBe(200);
    expect(res.body.url).toBe("https://billing.stripe.com/session/x");
    expect(sessionCreate()).toHaveBeenCalledTimes(1);
    expect(sessionCreate().mock.calls[0][0]).toMatchObject({ customer: "cus_1", configuration: "bpc_ok" });
    expect(sessionCreate().mock.calls[0][0].return_url).toContain("https://supreme.example.com");
  });

  it("STRIPE_PORTAL_CONFIGURATION_ID не решава нищо: старата (с upgrade) конфигурация не се подава", async () => {
    process.env.STRIPE_PORTAL_CONFIGURATION_ID = "bpc_old_with_upgrade";
    portalList().mockImplementation(() => stripeList([manageOnlyCfg({ id: "bpc_ok" })]));
    const app = await loadApp();
    const res = await request(app).post("/api/stripe/portal/s1").send({});
    expect(res.status).toBe(200);
    expect(sessionCreate().mock.calls[0][0].configuration).toBe("bpc_ok");
    expect(JSON.stringify(sessionCreate().mock.calls)).not.toContain("bpc_old_with_upgrade");
  });

  it("STRIPE_PORTAL_CONFIGURATION_ID не спасява и при провал: 503, без сесия", async () => {
    process.env.STRIPE_PORTAL_CONFIGURATION_ID = "bpc_old_with_upgrade";
    portalList().mockImplementation(() => stripeListFails(connectionError()));
    const app = await loadApp();
    const res = await request(app).post("/api/stripe/portal/s1").send({});
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("PORTAL_UNAVAILABLE");
    expect(sessionCreate()).not.toHaveBeenCalled();
  });

  it("не може да се провери → 503 PORTAL_UNAVAILABLE, без сесия; провалът не се кешира", async () => {
    portalList().mockImplementationOnce(() => stripeListFails(connectionError()));
    portalList().mockImplementation(() => stripeList([manageOnlyCfg({ id: "bpc_ok" })]));
    const app = await loadApp();
    const first = await request(app).post("/api/stripe/portal/s1").send({});
    expect(first.status).toBe(503);
    expect(first.body.code).toBe("PORTAL_UNAVAILABLE");
    expect(sessionCreate()).not.toHaveBeenCalled();
    // втори клик: пита се пак и този път минава
    const second = await request(app).post("/api/stripe/portal/s1").send({});
    expect(second.status).toBe(200);
    expect(portalList()).toHaveBeenCalledTimes(2);
    expect(sessionCreate()).toHaveBeenCalledTimes(1);
  });

  it("създадената конфигурация не е годна → 503, без сесия", async () => {
    portalList().mockImplementation(() => stripeList([]));
    portalCreate().mockResolvedValue(tamperedCfg("bpc_weird"));
    const app = await loadApp();
    const res = await request(app).post("/api/stripe/portal/s1").send({});
    expect(res.status).toBe(503);
    expect(res.body.code).toBe("PORTAL_UNAVAILABLE");
    expect(sessionCreate()).not.toHaveBeenCalled();
  });

  it("сървър без Stripe клиент → 404 и Stripe изобщо не се пита", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", stripeCustomerId: null });
    const app = await loadApp();
    const res = await request(app).post("/api/stripe/portal/s1").send({});
    expect(res.status).toBe(404);
    expect(portalList()).not.toHaveBeenCalled();
    expect(sessionCreate()).not.toHaveBeenCalled();
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Статични врати. Коментарите се махат ПРЕДИ търсенето: обяснение, което
// споменава `billingPortal.sessions.create(`, не е повикване.
function stripJs(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((l) => l.replace(/(^|[^:"'`])\/\/.*$/, "$1"))
    .join("\n");
}
function stripSh(src) {
  return src.split("\n").map((l) => l.replace(/(^|\s)#.*$/, "$1")).join("\n");
}
function walkJs(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (name === "__tests__" || name === "node_modules") continue;
      walkJs(p, out);
    } else if (name.endsWith(".js") || name.endsWith(".mjs")) out.push(p);
  }
  return out;
}

describe("К14.1/К14.3 — статични врати", () => {
  it("`billingPortal.sessions.create(` стои само в lib/stripePortal.js", () => {
    const hits = walkJs(SRC)
      .filter((f) => /billingPortal\s*\.\s*sessions\s*\.\s*create\s*\(/.test(stripJs(readFileSync(f, "utf8"))))
      .map((f) => relative(SRC, f).split(sep).join("/"));
    expect(hits).toEqual(["lib/stripePortal.js"]);
  });

  it("stripe-setup.sh няма `subscription_update][enabled]=true` (извън коментарите)", () => {
    const code = stripSh(readFileSync(SCRIPT, "utf8"));
    expect(code).not.toMatch(/subscription_update\]\[enabled\]=true/);
  });

  it("stripe-setup.sh деактивира `supreme_v3_portal` (active=false върху тази конфигурация)", () => {
    const code = stripSh(readFileSync(SCRIPT, "utf8"));
    expect(code).toContain("supreme_v3_portal");
    expect(code).toMatch(/active=false/);
  });

  // Пазач срещу счупен синтаксис при преписването на блока (минава и днес).
  it("stripe-setup.sh е синтактично верен bash (`bash -n`)", () => {
    const r = spawnSync("bash", ["-n", SCRIPT], { encoding: "utf8" });
    expect(r.stderr).toBe("");
    expect(r.status).toBe(0);
  });
});

// ─── MO5 — блокът за стария портал не спира скрипта, когато няма какво да спре ──
// Под `set -euo pipefail` присвояването `ID=$(… | grep -o … | …)` без съвпадение
// излизаше с 1 и скриптът никога не стигаше до webhook стъпката. Тук пускаме
// ИСТИНСКИЯ блок от скрипта (от OLD_PORTAL_MARKER= до реда „Деактивирани…“) със
// заглушен curl — без мрежа и без ключ.
describe("MO5 — stripe-setup.sh: блокът за стария портал под set -euo pipefail", () => {
  function portalBlock() {
    const lines = readFileSync(SCRIPT, "utf8").split("\n");
    const start = lines.findIndex((l) => l.startsWith("OLD_PORTAL_MARKER="));
    const end = lines.findIndex((l, i) => i > start && l.includes("Деактивирани стари портал конфигурации"));
    expect(start, "няма OLD_PORTAL_MARKER= в скрипта").toBeGreaterThan(-1);
    expect(end, "няма реда „Деактивирани…“").toBeGreaterThan(start);
    return lines.slice(start, end + 1).join("\n");
  }

  // curl-ът е bash функция: списъкът връща $LIST (или празен след деактивиране),
  // `-d active=false` отбелязва деактивиране; CURL_FAIL=1 симулира мрежова грешка.
  function runBlock({ list, curlFail = false }) {
    const dir = mkdtempSync(join(tmpdir(), "mo5-"));
    try {
      writeFileSync(join(dir, "list.json"), list);
      const harness = [
        "set -euo pipefail",
        `STATE=${JSON.stringify(dir)}`,
        "API=https://api.invalid/v1",
        "AUTH=()",
        "curl() {",
        '  for a in "$@"; do',
        '    case "$a" in',
        '      *"configurations?active=true"*)',
        '        if [ "${CURL_FAIL:-0}" = 1 ]; then echo "curl: (6) Could not resolve host" >&2; return 6; fi',
        '        if [ -f "$STATE/off" ]; then printf \'{"object": "list", "data": []}\'; else cat "$STATE/list.json"; fi',
        "        return 0;;",
        '      active=false) touch "$STATE/off"; return 0;;',
        "    esac",
        "  done",
        "  return 0",
        "}",
        portalBlock(),
        'echo "REACHED_WEBHOOK_STEP OLD=${OLD_PORTALS_OFF}"',
      ].join("\n");
      return spawnSync("bash", ["-c", harness], {
        encoding: "utf8",
        env: { PATH: process.env.PATH, CURL_FAIL: curlFail ? "1" : "0" },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  const OLD_PORTAL = JSON.stringify({
    object: "list",
    data: [{ id: "bpc_old1", object: "billing_portal.configuration", active: true, metadata: { marker: "supreme_v3_portal" } }],
  }, null, 2);
  const OTHER_ONLY = JSON.stringify({
    object: "list",
    data: [{ id: "bpc_mgr", object: "billing_portal.configuration", active: true, metadata: { marker: "supreme_manage_only_v1" } }],
  }, null, 2);

  it("няма стара конфигурация → скриптът продължава към webhook стъпката (изход 0)", () => {
    const r = runBlock({ list: OTHER_ONLY });
    expect(r.stdout).toContain("REACHED_WEBHOOK_STEP OLD=0");
    expect(r.status).toBe(0);
  });

  it("празен списък → пак продължава", () => {
    const r = runBlock({ list: JSON.stringify({ object: "list", data: [] }) });
    expect(r.stdout).toContain("REACHED_WEBHOOK_STEP OLD=0");
    expect(r.status).toBe(0);
  });

  it("има стара конфигурация → деактивира я точно веднъж и продължава", () => {
    const r = runBlock({ list: OLD_PORTAL });
    expect(r.stdout).toContain("bpc_old1");
    expect(r.stdout).toContain("REACHED_WEBHOOK_STEP OLD=1");
    expect(r.status).toBe(0);
  });

  it("мрежова грешка на curl при списъка → скриптът спира (fail-closed), не стига до webhook", () => {
    const r = runBlock({ list: OLD_PORTAL, curlFail: true });
    expect(r.stdout).not.toContain("REACHED_WEBHOOK_STEP");
    expect(r.status).not.toBe(0);
  });
});

