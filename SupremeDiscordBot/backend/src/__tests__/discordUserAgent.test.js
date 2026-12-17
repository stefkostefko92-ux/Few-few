// backend/src/__tests__/discordUserAgent.test.js
// К13 (docs/AGENCY_REMOVAL_SPEC.md) — User-Agent към Discord.
//
// Защо: Discord изисква клиентът да се представя с валиден User-Agent
// `DiscordBot ($url, $versionNumber)`; липсващ или невалиден „може да бъде блокиран
// и да върне Cloudflare грешка“ (docs.discord.com → Reference). Axios по подразбиране
// праща `axios/<версия>` и нито едно от нашите повиквания към discord.com не го сменя.
//
// Договорът:
//   К13.1  `lib/discordHttp.js` → `DISCORD_USER_AGENT` и `discordAxios` (axios инстанция
//          с тази заглавка).
//   К13.2  ВСИЧКИ заявки на backend към discord.com минават през `discordAxios`:
//          discordRest.js, middleware/auth.js, routes/auth.js, supportInvite.js (и
//          roundRobin.js през discordRequest). Повторенията при 429 не се менят.
//
// Тестът НЕ чете сорса, за да реши „минава ли през discordAxios“: подменя се адаптерът
// на ИСТИНСКИЯ axios (`axios.defaults.adapter`, преди да се зареди какъвто и да е наш
// модул — инстанциите, направени с `axios.create`, го наследяват), и се чете
// заглавката, която реално излиза към discord.com. Така важи за всеки начин, по
// който кодът вика axios. Без мрежа.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import axios, { AxiosHeaders } from "axios";
import express from "express";
import session from "express-session";
import request from "supertest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, dirname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const SRC = join(dirname(fileURLToPath(import.meta.url)), "..");
const PKG = JSON.parse(readFileSync(join(SRC, "..", "package.json"), "utf8"));

process.env.FRONTEND_URL = "https://app.test";
process.env.DISCORD_CLIENT_ID = "client-id-test";
process.env.DISCORD_CLIENT_SECRET = "client-secret-test";
process.env.DISCORD_REDIRECT_URI = "https://app.test/api/auth/callback";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/crypto.js", () => ({
  encrypt: (v) => `enc(${v})`,
  decrypt: (v) => String(v).replace(/^enc\((.*)\)$/, "$1"),
  decryptSafe: (v) => v,
}));
vi.mock("../lib/premium.js", () => ({
  getServerTier: async () => ({ isPremium: true, hasWhiteLabel: false }),
}));

// ─── Подменен адаптер на истинския axios ─────────────────────────────────────
const seen = [];          // { method, url, ua }
let failures = [];        // опашка от грешки, които адаптерът хвърля преди успеха

function fullUrl(config) {
  const u = String(config.url ?? "");
  return /^https?:\/\//i.test(u) ? u : `${config.baseURL ?? ""}${u}`;
}
function answerFor(url) {
  const path = url.split("?")[0];
  if (/\/oauth2\/token$/.test(path)) return { access_token: "at-new", refresh_token: "rt-new", expires_in: 3600 };
  if (/\/users\/@me\/guilds$/.test(path)) return [{ id: "888888888888888888", permissions: "32" }];
  if (/\/users\/@me$/.test(path)) return { id: "111111111111111111", username: "tester", discriminator: "0", avatar: null, email: "t@example.com", verified: true };
  if (/\/invites\//.test(path)) return { type: 0, guild: { id: "999999999999999999", name: "Гилдия" }, approximate_member_count: 5 };
  if (/\/guilds\/\d+\/members\/\d+$/.test(path)) return { user: { id: "1", bot: false } };
  return {};
}
axios.defaults.adapter = async (config) => {
  const url = fullUrl(config);
  seen.push({ method: String(config.method), url, ua: AxiosHeaders.from(config.headers).get("User-Agent") });
  if (failures.length) throw failures.shift();
  return { data: answerFor(url), status: 200, statusText: "OK", headers: {}, config, request: {} };
};

const discordCalls = () => seen.filter((s) => /discord\.com/i.test(s.url));
const expectEveryDiscordCallCarriesUa = (ua) => {
  const calls = discordCalls();
  expect(calls.length, "очаквана поне една заявка към discord.com").toBeGreaterThan(0);
  for (const c of calls) expect(c.ua, `${c.method} ${c.url}`).toBe(ua);
};

const rate429 = () => Object.assign(new Error("Request failed with status code 429"), {
  response: { status: 429, headers: { "retry-after": "0.01" }, data: { retry_after: 0.01, global: false } },
});

const savedFrontendUrl = process.env.FRONTEND_URL;
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  seen.length = 0;
  failures = [];
  process.env.FRONTEND_URL = savedFrontendUrl;
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  process.env.FRONTEND_URL = savedFrontendUrl;
  vi.restoreAllMocks();
});

const loadHttp = () => import("../lib/discordHttp.js");

// ─── К13.1 ────────────────────────────────────────────────────────────────────
describe("К13.1 — lib/discordHttp.js", () => {
  it("DISCORD_USER_AGENT е във формата „DiscordBot (<url>, <версия>)“ с версията от package.json", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    expect(DISCORD_USER_AGENT).toBe(`DiscordBot (${process.env.FRONTEND_URL}, ${PKG.version})`);
    expect(DISCORD_USER_AGENT).toMatch(/^DiscordBot \(https?:\/\/[^\s,()]+, \d+\.\d+\.\d+[^\s,()]*\)$/);
  });

  it("без FRONTEND_URL адресът е https://supremebot.carbonstealth.eu", async () => {
    delete process.env.FRONTEND_URL;
    const { DISCORD_USER_AGENT } = await loadHttp();
    expect(DISCORD_USER_AGENT).toBe(`DiscordBot (https://supremebot.carbonstealth.eu, ${PKG.version})`);
  });

  it("FRONTEND_URL от средата влиза в заглавката", async () => {
    process.env.FRONTEND_URL = "https://panel.example.test";
    const { DISCORD_USER_AGENT } = await loadHttp();
    expect(DISCORD_USER_AGENT).toContain("(https://panel.example.test, ");
  });

  it("discordAxios праща заглавката на всяка заявка (и get, и post)", async () => {
    const { discordAxios, DISCORD_USER_AGENT } = await loadHttp();
    await discordAxios.get("https://discord.com/api/v10/users/@me");
    await discordAxios.post("https://discord.com/api/v10/oauth2/token", "x=1");
    expect(seen).toHaveLength(2);
    for (const s of seen) expect(s.ua).toBe(DISCORD_USER_AGENT);
  });

  it("discordAxios е отделна инстанция: глобалният axios НЕ получава заглавката на Discord", async () => {
    const { discordAxios, DISCORD_USER_AGENT } = await loadHttp();
    expect(discordAxios).not.toBe(axios);
    await axios.get("https://example.com/other");
    expect(seen.at(-1).ua).not.toBe(DISCORD_USER_AGENT);
  });
});

// ─── К13.2 — всяко място, което вика Discord ────────────────────────────────
describe("К13.2 — заявките към discord.com носят User-Agent на бота", () => {
  it("lib/discordRest.js: discordRequest", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    const { discordRequest } = await import("../lib/discordRest.js");
    await discordRequest({ method: "get", url: "https://discord.com/api/v10/guilds/1/members/2" });
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });

  it("lib/discordRest.js: fetchUserGuilds (/users/@me/guilds)", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    const { fetchUserGuilds } = await import("../lib/discordRest.js");
    await fetchUserGuilds("access-token-ua-1");
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });

  it("повторенията при 429 не се менят: втори опит след Retry-After, и двата с заглавката", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    const { discordRequest } = await import("../lib/discordRest.js");
    failures = [rate429()];
    const res = await discordRequest({ method: "get", url: "https://discord.com/api/v10/users/@me/guilds" });
    expect(res.status).toBe(200);
    expect(discordCalls()).toHaveLength(2);
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });

  it("lib/supportInvite.js: checkInvite", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    const { checkInvite } = await import("../lib/supportInvite.js");
    const r = await checkInvite("abcDEF12");
    expect(r.ok).toBe(true);
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });

  it("services/roundRobin.js: Get Guild Member", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    prismaMock.server.findUnique.mockResolvedValue({
      roundRobinEnabled: true, roundRobinStaffIds: ["222222222222222222"], roundRobinIndex: 0,
      customBotToken: null, customBotPausedAt: null,
    });
    prismaMock.server.update.mockResolvedValue({ roundRobinIndex: 1 });
    const { pickNextAssignee } = await import("../services/roundRobin.js");
    const picked = await pickNextAssignee("888888888888888888", "main-bot-token");
    expect(picked).toBe("222222222222222222");
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });

  it("middleware/auth.js: подновяване на изтекъл токен (oauth2/token) и после /users/@me/guilds", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    prismaMock.session.findFirst.mockResolvedValue({
      id: "sess1", userId: "u1", accessToken: "old-access", refreshToken: "rt-old",
      expiresAt: new Date(Date.now() - 60_000),
    });
    prismaMock.session.update.mockResolvedValue({});
    const { requireServerAdmin } = await import("../middleware/auth.js");
    const outcome = await new Promise((resolve) => {
      const req = { params: { serverId: "888888888888888888" }, user: { id: "u1", globalRole: "USER" }, session: {} };
      const res = { status: (c) => ({ json: (b) => resolve({ status: c, body: b }) }) };
      requireServerAdmin(req, res, () => resolve({ next: true }));
    });
    expect(outcome).toEqual({ next: true });
    const urls = discordCalls().map((c) => c.url.split("?")[0]);
    expect(urls.some((u) => u.endsWith("/oauth2/token"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/users/@me/guilds"))).toBe(true);
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });

  it("routes/auth.js: OAuth callback (oauth2/token и /users/@me)", async () => {
    const { DISCORD_USER_AGENT } = await loadHttp();
    prismaMock.user.upsert.mockResolvedValue({ id: "111111111111111111", isBlacklisted: false, blacklistedUntil: null });
    prismaMock.session.deleteMany.mockResolvedValue({ count: 0 });
    prismaMock.session.create.mockResolvedValue({});
    const { default: authRouter } = await import("../routes/auth.js");
    const app = express();
    app.use(session({ name: "sid", secret: "test-session-secret", resave: false, saveUninitialized: false, cookie: { httpOnly: true, sameSite: "lax" } }));
    app.use("/api/auth", authRouter);

    const login = await request(app).get("/api/auth/login");
    const state = new URL(login.headers.location).searchParams.get("state");
    const cookie = (login.headers["set-cookie"] || []).map((c) => c.split(";")[0]).find((c) => c.startsWith("sid="));
    const cb = await request(app).get(`/api/auth/callback?code=ua-test-code&state=${state}`).set("Cookie", cookie);
    expect(cb.status).toBe(302);

    const urls = discordCalls().map((c) => c.url.split("?")[0]);
    expect(urls.some((u) => u.endsWith("/oauth2/token"))).toBe(true);
    expect(urls.some((u) => u.endsWith("/users/@me"))).toBe(true);
    expectEveryDiscordCallCarriesUa(DISCORD_USER_AGENT);
  });
});

// ─── Допълнителна мрежа: нов файл със суров axios към Discord не се прокрадва ─
describe("К13.2 — никой файл в backend не вика Discord API със суров axios", () => {
  // Махат се коментарите (блокови и редови, но не `://`), после се мачва съдържанието.
  const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
  function sources(dir = SRC, out = []) {
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      if (statSync(p).isDirectory()) { if (name !== "__tests__") sources(p, out); }
      else if (name.endsWith(".js")) out.push(p);
    }
    return out;
  }

  it("файл с адрес на Discord API не внася `axios` директно (само discordHttp/discordRest)", () => {
    const offenders = sources()
      .map((p) => ({ file: relative(SRC, p).split(sep).join("/"), code: stripComments(readFileSync(p, "utf8")) }))
      .filter(({ file }) => file !== "lib/discordHttp.js")
      .filter(({ code }) => /discord(app)?\.com\/api|\bDISCORD_API\b/.test(code))
      .filter(({ code }) => /from\s+["']axios["']/.test(code))
      .map(({ file }) => file);
    expect(offenders).toEqual([]);
  });

  it("lib/discordHttp.js съществува и изнася discordAxios и DISCORD_USER_AGENT", async () => {
    const mod = await loadHttp();
    expect(typeof mod.DISCORD_USER_AGENT).toBe("string");
    expect(typeof mod.discordAxios?.get).toBe("function");
    expect(typeof mod.discordAxios?.post).toBe("function");
  });
});
