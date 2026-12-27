// backend/src/__tests__/agencyRoutes.test.js
// 3.18.0 — Agency се маха изцяло, местата стават отделен безплатен White-label грант
// (docs/AGENCY_REMOVAL_SPEC.md). Тук са HTTP/маршрутните критерии: В4, В6, Е1, Е3, Е4, Е5, Е6.
//
// Договорът (спец, „Интерфейси“): грантът живее в `servers.grantPlan/grantUntil/grantReason/grantRef`;
// активен е ⇔ grantPlan не е NULL И grantUntil > сега. Реалният lib/premium.js се ползва
// без мок — тестовете гледат поведението през маршрутите, а Prisma е мокната.
//
// Времето е относително към „сега“ (±10 дни), без sleep и без фиксирани часове.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { existsSync, readFileSync } from "node:fs";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.DISCORD_CLIENT_ID = "app123";
process.env.DISCORD_SKU_PREMIUM = "sku_prem";
process.env.DISCORD_SKU_WHITELABEL = "sku_wl";
process.env.API_SECRET = "bot-secret-test";
process.env.BOT_API_URL = "http://bot.test:3001";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/redisClient.js", () => ({ getRedis: () => null }));
vi.mock("../middleware/mfa.js", () => ({
  requireMfa: (_req, _res, next) => next(),
  requireFreshMfa: () => (_req, _res, next) => next(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "u1", username: "admin", globalRole: "MAIN_OWNER" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
  requireSuperUser: (_req, _res, next) => next(),
  requireMainOwner: (_req, _res, next) => next(),
}));
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(), notifyBotVerbose: vi.fn(), dmUser: vi.fn(), reconcileWhitelabel: vi.fn(),
}));
vi.mock("../lib/discordRest.js", async (orig) => ({ ...(await orig()), fetchUserGuilds: vi.fn() }));
vi.mock("../lib/memberNames.js", () => ({ fetchMemberNames: vi.fn() }));
vi.mock("../services/webhooks.js", async (orig) => ({ ...(await orig()), fireWebhooks: vi.fn().mockResolvedValue(undefined) }));
// Обикновена функция (не vi.fn): vi.resetAllMocks() не бива да я изпразва.
vi.mock("axios", () => ({
  default: Object.assign(async () => ({ data: { ok: true, bots: {} } }), { get: async () => ({ data: { ok: true, bots: {} } }) }),
  __esModule: true,
}));

const { fetchUserGuilds } = await import("../lib/discordRest.js");
const adminModule = await import("../routes/admin.js");
const { calculateMrr, PLAN_PRICES_EUR } = adminModule;
const adminRouter = adminModule.default;
const adminOpsRouter = (await import("../routes/adminOps.js")).default;
const adminManageRouter = (await import("../routes/adminManage.js")).default;
const serversRouter = (await import("../routes/servers.js")).default;
const billingRouter = (await import("../routes/billing.js")).default;
const botRouter = (await import("../routes/bot.js")).default;
const discordEntitlementsRouter = (await import("../routes/discordEntitlements.js")).default;

const app = express();
app.use(express.json());
app.use("/api/servers", serversRouter);
app.use("/api/billing", billingRouter);
app.use("/api/bot", botRouter);
app.use("/api/discord", discordEntitlementsRouter);
app.use("/api/admin", adminRouter);
app.use("/api/admin", adminOpsRouter);
app.use("/api/admin", adminManageRouter);
app.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));

const DAY = 86400000;
const future = () => new Date(Date.now() + 10 * DAY);
const past = () => new Date(Date.now() - 2 * DAY);
const GUILD = "111111111111111111";
const SID = "222222222222222222";

/** Редът на преместен сървър: безплатен собствен план + активен грант. */
const grantedServer = (over = {}) => ({
  id: SID, name: "Moved", isPremium: true, plan: "free", planSource: null,
  stripeStatus: null, stripeSubscriptionId: null, accessUntil: null, gracePlan: null,
  trialEndsAt: null, archiveRetentionDays: 30, premiumSince: null,
  grantPlan: "whitelabel", grantUntil: future(), grantReason: "agency_ended", grantRef: "sub_agency_1",
  ...over,
});

const grantKeysWritten = () =>
  [...prismaMock.server.update.mock.calls, ...prismaMock.server.updateMany.mock.calls].flatMap(([arg]) => Object.keys(arg?.data ?? {})).filter((k) => k.startsWith("grant"));

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.auditLog.findFirst.mockResolvedValue(null);
  prismaMock.paymentLog.create.mockResolvedValue({});
});

// ═══════════════════════════════════════════════════════════════════════════
// Е1 — /api/agency/* не е монтиран
// ═══════════════════════════════════════════════════════════════════════════
// index.js слуша на порт при импорт, затова приложението не се строи от него;
// проверяваме, че маршрутът го няма на диска и не е закачен в index.js (без коментарите).
describe("Е1: маршрутът /api/agency е махнат", () => {
  it("Е1: файлът routes/agency.js не съществува", () => {
    expect(existsSync(new URL("../routes/agency.js", import.meta.url))).toBe(false);
  });

  it("Е1: index.js не внася routes/agency.js и не монтира /api/agency", () => {
    const src = readFileSync(new URL("../index.js", import.meta.url), "utf8");
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
    expect(code).not.toMatch(/routes\/agency\.js/);
    expect(code).not.toMatch(/\/api\/agency/);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// В4 — списъкът на сървърите
// ═══════════════════════════════════════════════════════════════════════════
describe("В4: GET /api/servers — списъкът отчита гранта", () => {
  const guilds = [{ id: GUILD, name: "Guild", icon: null, permissions: "32" }];
  beforeEach(() => {
    prismaMock.session.findFirst.mockResolvedValue({ accessToken: "tok" });
    fetchUserGuilds.mockResolvedValue(guilds);
  });

  it("В4: сървър с активен грант е отбелязан като premium, въпреки собствен isPremium=false", async () => {
    prismaMock.server.findMany.mockResolvedValue([
      { id: GUILD, isPremium: false, stripeStatus: null, trialEndsAt: null, accessUntil: null, grantPlan: "whitelabel", grantUntil: future() },
    ]);
    const res = await request(app).get("/api/servers");
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0].isPremium).toBe(true);
  });

  it("В4: изтекъл грант не прави сървъра premium", async () => {
    prismaMock.server.findMany.mockResolvedValue([
      { id: GUILD, isPremium: false, stripeStatus: null, trialEndsAt: null, accessUntil: null, grantPlan: "whitelabel", grantUntil: past() },
    ]);
    const res = await request(app).get("/api/servers");
    expect(res.status).toBe(200);
    expect(res.body[0].isPremium).toBe(false);
  });

  it("В4: заявката към базата иска grantPlan и grantUntil", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    await request(app).get("/api/servers");
    const select = prismaMock.server.findMany.mock.calls[0][0].select;
    expect(select.grantPlan).toBe(true);
    expect(select.grantUntil).toBe(true);
  });

  it("В4: в заявката към базата няма agency/agencyId", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    await request(app).get("/api/servers");
    const select = prismaMock.server.findMany.mock.calls[0][0].select;
    expect(select).not.toHaveProperty("agency");
    expect(select).not.toHaveProperty("agencyId");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Е4 — GET /api/servers/:id
// ═══════════════════════════════════════════════════════════════════════════
describe("Е4: GET /api/servers/:id — без агенционни полета", () => {
  // agencyId стои в реда нарочно: старият код тръгва по агенционния клон и излъчва полетата.
  const legacyRow = () => ({ ...grantedServer(), agencyId: "ag1", _count: { tickets: 0, panels: 0, forms: 0 } });

  it("Е4: отговорът няма agencyCovered, agencyPlan, agencySeatLimit, agencySeatsUsed", async () => {
    prismaMock.server.findUnique.mockResolvedValue(legacyRow());
    prismaMock.agency.findUnique.mockResolvedValue({ active: true, plan: "agency5", seatLimit: 5 });
    prismaMock.server.count.mockResolvedValue(3);
    const res = await request(app).get(`/api/servers/${SID}`);
    expect(res.status).toBe(200);
    for (const k of ["agencyCovered", "agencyPlan", "agencySeatLimit", "agencySeatsUsed"]) {
      expect(res.body).not.toHaveProperty(k);
    }
  });

  it("Е4: преместеният сървър е на план whitelabel с White-label и isPremium", async () => {
    prismaMock.server.findUnique.mockResolvedValue(legacyRow());
    const res = await request(app).get(`/api/servers/${SID}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ plan: "whitelabel", hasWhiteLabel: true, isPremium: true });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Е5 — GET /api/billing/:serverId
// ═══════════════════════════════════════════════════════════════════════════
describe("Е5: GET /api/billing/:serverId — грантът в таблото", () => {
  const base = {
    isPremium: false, plan: "free", planSource: null, premiumSince: null, billingInterval: null,
    discordEntitlementId: null, discordSkuId: null, discordSubscriptionId: null,
    discordSubscriptionStatus: null, discordCurrentPeriodEnd: null,
    stripeSubscriptionId: null, stripeStatus: null, stripeCustomerId: null,
    accessUntil: null, gracePlan: null, paidAccessEndedAt: null, trialEndsAt: null,
    grantPlan: null, grantUntil: null, grantReason: null, grantRef: null,
  };

  it("Е5: активен грант → grant е { plan, until, reason }", async () => {
    const until = future();
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, isPremium: true, grantPlan: "whitelabel", grantUntil: until, grantReason: "agency_ended", grantRef: "sub_agency_1",
    });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.status).toBe(200);
    expect(res.body.grant).toEqual({ plan: "whitelabel", until: until.toISOString(), reason: "agency_ended" });
  });

  it("Е5: грантът е единственият източник → source е \"grant\"", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, isPremium: true, grantPlan: "whitelabel", grantUntil: future(), grantReason: "agency_ended",
    });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.body.source).toBe("grant");
  });

  it("Е5: активният грант дава план whitelabel на сървър със собствен план free", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, isPremium: true, grantPlan: "whitelabel", grantUntil: future(), grantReason: "agency_ended",
    });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.body).toMatchObject({ plan: "whitelabel", hasWhiteLabel: true, isPremium: true });
  });

  it("Е5: изтекъл грант → grant е null", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, grantPlan: "whitelabel", grantUntil: past(), grantReason: "agency_ended",
    });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.status).toBe(200);
    expect(res.body.grant).toBeNull();
  });

  it("Е5: изтекъл грант не става източник — source остава \"none\"", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, grantPlan: "whitelabel", grantUntil: past(), grantReason: "agency_ended",
    });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.body.source).toBe("none");
  });

  it("Е5: при собствен Discord абонамент source остава \"discord\", а грантът пак се вижда", async () => {
    const until = future();
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, isPremium: true, plan: "premium", planSource: "discord", discordEntitlementId: "ent1", discordSkuId: "sku_prem",
      grantPlan: "whitelabel", grantUntil: until, grantReason: "agency_ended",
    });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.body.source).toBe("discord");
    expect(res.body.grant).toEqual({ plan: "whitelabel", until: until.toISOString(), reason: "agency_ended" });
  });

  it("Е5: отговорът няма agencyCovered и agencyOwnedByMe", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base });
    const res = await request(app).get(`/api/billing/${SID}`);
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("agencyCovered");
    expect(res.body).not.toHaveProperty("agencyOwnedByMe");
  });

  it("Е5: заявката към базата иска грант колоните и няма agency", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base });
    await request(app).get(`/api/billing/${SID}`);
    const select = prismaMock.server.findUnique.mock.calls.map(([q]) => q?.select).find((s) => s && "discordEntitlementId" in s);
    expect(select).toBeDefined();
    expect(select.grantPlan).toBe(true);
    expect(select.grantUntil).toBe(true);
    expect(select.grantReason).toBe(true);
    expect(select).not.toHaveProperty("agency");
    expect(select).not.toHaveProperty("agencyId");
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Е6 + В1 — ботът чете сървъра през GET /api/bot/server/:id
// ═══════════════════════════════════════════════════════════════════════════
describe("Е6: GET /api/bot/server/:id — грантът стига до бота", () => {
  const botRow = (over = {}) => ({ ...grantedServer(over), logChannelId: null, panels: [], forms: [] });

  // Маршрутът връща целия ред (`...server`), затова това може вече да минава: пази от по-късно
  // стесняване на отговора до списък от полета, което би скрило гранта от бота.
  it("Е6: отговорът носи grantPlan, grantUntil и grantReason", async () => {
    const until = future();
    prismaMock.server.findUnique.mockResolvedValue(botRow({ grantUntil: until }));
    const res = await request(app).get(`/api/bot/server/${SID}`);
    expect(res.status).toBe(200);
    expect(res.body.grantPlan).toBe("whitelabel");
    expect(res.body.grantUntil).toBe(until.toISOString());
    expect(res.body.grantReason).toBe("agency_ended");
  });

  it("В1: ботът получава ефективен план whitelabel за сървър само с активен грант", async () => {
    prismaMock.server.findUnique.mockResolvedValue(botRow());
    const res = await request(app).get(`/api/bot/server/${SID}`);
    expect(res.body).toMatchObject({ plan: "whitelabel", hasWhiteLabel: true, isPremium: true });
  });

  it("В1: ботът получава план free за сървър с изтекъл грант и без собствен план", async () => {
    prismaMock.server.findUnique.mockResolvedValue(botRow({ isPremium: false, grantUntil: past() }));
    const res = await request(app).get(`/api/bot/server/${SID}`);
    expect(res.body).toMatchObject({ plan: "free", hasWhiteLabel: false, isPremium: false });
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// В6 — кой пипа гранта и кой не
// ═══════════════════════════════════════════════════════════════════════════
describe("В6: админското „отнеми Premium“ чисти гранта", () => {
  it("В6: PATCH /premium с enabled:false зануляват grantPlan, grantUntil, grantReason и grantRef", async () => {
    prismaMock.server.findUnique.mockResolvedValue(grantedServer({ premiumSince: new Date(), stripeStatus: "manual" }));
    prismaMock.server.update.mockResolvedValue({ id: SID });
    const res = await request(app).patch(`/api/admin/servers/${SID}/premium`).send({ enabled: false, reason: "chargeback" });
    expect(res.status).toBe(200);
    expect(prismaMock.server.update.mock.calls[0][0].data).toMatchObject({
      grantPlan: null, grantUntil: null, grantReason: null, grantRef: null,
    });
  });

  it("В6: одитът на отнемането казва grantCleared: true", async () => {
    prismaMock.server.findUnique.mockResolvedValue(grantedServer({ premiumSince: new Date(), stripeStatus: "manual" }));
    prismaMock.server.update.mockResolvedValue({ id: SID });
    await request(app).patch(`/api/admin/servers/${SID}/premium`).send({ enabled: false, reason: "chargeback" });
    expect(prismaMock.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: "PREMIUM_REVOKED_MANUAL",
        metadata: expect.objectContaining({ grantCleared: true }),
      }),
    });
  });
});

describe("В6: другите админски и платежни действия не пипат гранта", () => {
  it("В6: PATCH /premium с enabled:true не пише grant* колони", async () => {
    prismaMock.server.findUnique.mockResolvedValue(grantedServer());
    prismaMock.server.update.mockResolvedValue({ id: SID });
    const res = await request(app).patch(`/api/admin/servers/${SID}/premium`).send({ enabled: true, plan: "premium" });
    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    expect(grantKeysWritten()).toEqual([]);
  });

  it.each(["premium", "whitelabel", "free"])("В6: PATCH /plan към %s не пише grant* колони", async (plan) => {
    prismaMock.server.findUnique.mockResolvedValue(grantedServer({ ownerId: "o1" }));
    prismaMock.server.update.mockResolvedValue({ id: SID });
    const res = await request(app).patch(`/api/admin/servers/${SID}/plan`).send({ plan });
    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    expect(grantKeysWritten()).toEqual([]);
  });

  // Стейтфул мок (както в discordEntitlements.test.js): реалният Prisma чете обновения ред в транзакцията.
  function stateful() {
    let row = grantedServer({
      id: "g1", isPremium: true, plan: "premium", planSource: "discord",
      discordEntitlementId: "ent1", discordSkuId: "sku_prem",
    });
    prismaMock.server.findUnique.mockImplementation(async () => ({ ...row }));
    prismaMock.server.update.mockImplementation(async ({ data }) => { row = { ...row, ...data }; return row; });
    prismaMock.server.updateMany.mockImplementation(async ({ data }) => { row = { ...row, ...data }; return { count: 1 }; });
    return () => row;
  }
  const revoke = () => request(app).post("/api/discord/entitlement").set("x-bot-secret", "bot-secret-test")
    .send({ type: "delete", entitlement: { id: "ent1", skuId: "sku_prem", guildId: "g1" } });

  it("В6: край на собствения Discord план не пише grant* колони", async () => {
    const getRow = stateful();
    const res = await revoke();
    expect(res.status).toBe(200);
    expect(res.body.revoked).toBe(true);
    expect(getRow().plan).toBe("free"); // отмяната наистина е станала
    expect(grantKeysWritten()).toEqual([]);
    expect(getRow().grantPlan).toBe("whitelabel");
  });

  it("В3: след край на собствения Discord план сървърът с активен грант остава isPremium=true", async () => {
    const getRow = stateful();
    const res = await revoke();
    expect(res.body.revoked).toBe(true);
    expect(getRow().isPremium).toBe(true);
  });
});

// ═══════════════════════════════════════════════════════════════════════════
// Е3 — админ: планове, приход, билинг, флота
// ═══════════════════════════════════════════════════════════════════════════
describe("Е3: админските планове са само free | premium | whitelabel", () => {
  it.each(["agency5", "agency10"])("Е3: PATCH /plan с %s → 400 и нищо не се записва", async (plan) => {
    prismaMock.server.findUnique.mockResolvedValue(grantedServer({ ownerId: "o1", grantPlan: null, grantUntil: null }));
    prismaMock.agency.findFirst.mockResolvedValue(null);
    prismaMock.agency.create.mockResolvedValue({ id: "ag1" });
    prismaMock.server.update.mockResolvedValue({ id: SID });
    const res = await request(app).patch(`/api/admin/servers/${SID}/plan`).send({ plan });
    expect(res.status).toBe(400);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it.each(["agency5", "agency10"])("Е3: PATCH /premium с plan %s → 400 и нищо не се записва", async (plan) => {
    prismaMock.server.findUnique.mockResolvedValue(grantedServer({ grantPlan: null, grantUntil: null }));
    prismaMock.server.update.mockResolvedValue({ id: SID });
    const res = await request(app).patch(`/api/admin/servers/${SID}/premium`).send({ enabled: true, plan });
    expect(res.status).toBe(400);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("Е3: ценовата таблица няма agency5 и agency10", () => {
    expect(Object.keys(PLAN_PRICES_EUR)).toEqual(["premium", "whitelabel"]);
  });
});

describe("Е3: приход и MRR — грантът е извън MRR, в excluded.transition", () => {
  const NOW = new Date("2026-12-20T12:00:00Z");
  const granted = (over = {}) => ({
    plan: "free", isPremium: true, planSource: null, stripeStatus: null, billingInterval: null,
    grantPlan: "whitelabel", grantUntil: new Date(NOW.getTime() + 10 * DAY), ...over,
  });

  it("Е3: сървър с активен грант не влиза в MRR", () => {
    const r = calculateMrr({ now: NOW, servers: [granted()] });
    expect(r.mrrGross).toBe(0);
    expect(r.paidSubscriptions).toBe(0);
  });

  it("Е3: сървър с активен грант е в excluded.transition с брой и листова стойност по цената на White-label", () => {
    const r = calculateMrr({ now: NOW, servers: [granted(), granted()] });
    expect(r.excluded.transition).toEqual({ count: 2, listValue: 19.98 });
  });

  it("Е3: сървър с изтекъл грант не е в excluded.transition", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [granted({ isPremium: false, grantUntil: new Date(NOW.getTime() - DAY) })],
    });
    expect(r.excluded.transition).toEqual({ count: 0, listValue: 0 });
  });

  it("Е3: подадени агенции вече не носят приход и няма paidAgencies", () => {
    const r = calculateMrr({
      now: NOW,
      servers: [],
      agencies: [{ plan: "agency10", billingInterval: "month", planSource: "stripe", stripeStatus: "active", active: true }],
    });
    expect(r.mrrGross).toBe(0);
    expect(r).not.toHaveProperty("paidAgencies");
  });

  it("Е3: GET /api/admin/revenue отчита сървъра с грант в excluded.transition и не го брои в MRR", async () => {
    prismaMock.server.findMany.mockResolvedValue([
      { plan: "free", isPremium: true, planSource: null, stripeStatus: null, billingInterval: null, updatedAt: new Date(), grantPlan: "whitelabel", grantUntil: future() },
    ]);
    prismaMock.agency.findMany.mockResolvedValue([]);
    prismaMock.paymentLog.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    const res = await request(app).get("/api/admin/revenue");
    expect(res.status).toBe(200);
    expect(res.body.mrrGross).toBe(0);
    expect(res.body.excluded.transition).toEqual({ count: 1, listValue: 9.99 });
  });

  it("Е3: заявката на /api/admin/revenue иска grantPlan и grantUntil", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    prismaMock.agency.findMany.mockResolvedValue([]);
    prismaMock.paymentLog.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    await request(app).get("/api/admin/revenue");
    const select = prismaMock.server.findMany.mock.calls[0][0].select;
    expect(select.grantPlan).toBe(true);
    expect(select.grantUntil).toBe(true);
  });

  it("Е3: GET /api/admin/revenue без агенции — няма paidAgencies дори ако в базата има стар ред", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    prismaMock.agency.findMany.mockResolvedValue([
      { plan: "agency10", billingInterval: "month", planSource: "stripe", stripeStatus: "active", active: true, seatLimit: 10, updatedAt: new Date() },
    ]);
    prismaMock.paymentLog.aggregate.mockResolvedValue({ _sum: { amount: 0 } });
    const res = await request(app).get("/api/admin/revenue");
    expect(res.status).toBe(200);
    expect(res.body.mrrGross).toBe(0);
    expect(res.body).not.toHaveProperty("paidAgencies");
  });
});

describe("Е3: админ билинг и флот без агенции", () => {
  it("Е3: GET /api/admin/billing няма списък agencies", async () => {
    prismaMock.server.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    prismaMock.agency.findMany.mockResolvedValue([{ id: "ag1", plan: "agency5", active: true }]);
    prismaMock.server.count.mockResolvedValue(0);
    const res = await request(app).get("/api/admin/billing");
    expect(res.status).toBe(200);
    expect(res.body).not.toHaveProperty("agencies");
  });

  it("Е3: GET /api/admin/fleet не иска agencyId", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    const res = await request(app).get("/api/admin/fleet");
    expect(res.status).toBe(200);
    expect(prismaMock.server.findMany.mock.calls[0][0].select).not.toHaveProperty("agencyId");
  });

  it("Е3: GET /api/admin/fleet/bots не иска agencyId", async () => {
    prismaMock.server.findMany.mockResolvedValue([]);
    const res = await request(app).get("/api/admin/fleet/bots");
    expect(res.status).toBe(200);
    expect(prismaMock.server.findMany.mock.calls[0][0].select).not.toHaveProperty("agencyId");
  });
});
