// backend/src/__tests__/whitelabelTokenPatch.test.js
// 3.18.0, К1.6 (docs/AGENCY_REMOVAL_SPEC.md) — самообслужване: клиентът може да махне белия токен
// и БЕЗ право на White-label. Досега PATCH /api/servers/:id връщаше 403 за всяко от трите полета
// (customBotToken/Name/Avatar !== undefined) при `!tier.hasWhiteLabel` — правото на изтриване
// се губеше точно когато е нужно. Писани ПРЕДИ кода.
//
//   `customBotToken: ""` или `null` без право → 200, токенът се зачиства, ботът се уведомява;
//   непразен токен без право → 403 PREMIUM_REQUIRED както досега.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

process.env.ENCRYPTION_KEY = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../lib/redisClient.js", () => ({ getRedis: () => null }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "100000000000000009", username: "owner" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));
let HAS_WL = false;
vi.mock("../lib/premium.js", async (orig) => ({
  ...(await orig()),
  getServerTier: vi.fn(async () => ({
    isPremium: HAS_WL, hasWhiteLabel: HAS_WL, plan: HAS_WL ? "whitelabel" : "free", limits: {},
  })),
}));
vi.mock("../lib/discordRest.js", () => ({ fetchUserGuilds: vi.fn(), discordRequest: vi.fn() }));
vi.mock("../lib/memberNames.js", () => ({ fetchMemberNames: vi.fn() }));
vi.mock("../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => ({ ok: true })), notifyBotVerbose: vi.fn(async () => ({})),
  dmUser: vi.fn(), reconcileWhitelabel: vi.fn(),
}));
vi.mock("axios", () => ({ default: Object.assign(vi.fn(), { get: vi.fn(), post: vi.fn() }), __esModule: true }));

const { notifyBot } = await import("../services/botNotifier.js");
const serversRouter = (await import("../routes/servers.js")).default;

const SID = "222222222222222222";
const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/servers", serversRouter);
  a.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  return a;
};
const patch = (body) => request(app()).patch(`/api/servers/${SID}`).send(body);
const written = () => prismaMock.server.update.mock.calls[0]?.[0]?.data ?? {};
const whitelabelNotices = () => notifyBot.mock.calls.filter((c) => c[0] === "WHITELABEL_UPDATE");

beforeEach(() => {
  vi.clearAllMocks();
  HAS_WL = false;
  prismaMock.server.findUnique.mockResolvedValue({ id: SID, customBotToken: "iv:tag:cipher" });
  prismaMock.server.update.mockImplementation(async ({ data }) => ({ id: SID, ...data }));
});

describe("К1.6 — без право на White-label: токенът може да се МАХНЕ", () => {
  it.each([["празен низ", ""], ["null", null]])("customBotToken: %s → 200, токенът е зачистен (null)", async (_n, value) => {
    const r = await patch({ customBotToken: value });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledTimes(1);
    expect(written().customBotToken).toBeNull();
  });

  it("ботът се уведомява да спре белия клиент (WHITELABEL_UPDATE със serverId)", async () => {
    await patch({ customBotToken: "" });
    expect(whitelabelNotices()).toHaveLength(1);
    expect(whitelabelNotices()[0][1]).toMatchObject({ serverId: SID });
  });

  it("отговорът на махането не носи полето customBotToken (write-only)", async () => {
    const r = await patch({ customBotToken: null });
    expect(r.status).toBe(200);
    expect(r.body).not.toHaveProperty("customBotToken");
  });

  it("другите безплатни настройки в същото тяло минават заедно с махането", async () => {
    const r = await patch({ customBotToken: "", language: "en" });
    expect(r.status).toBe(200);
    expect(written()).toMatchObject({ customBotToken: null, language: "en" });
  });
});

describe("К1.6 — без право: непразно остава 403 PREMIUM_REQUIRED, нищо не се пише", () => {
  it("непразен токен → 403, без запис и без уведомление към бота", async () => {
    const r = await patch({ customBotToken: "MTIzNDU2.Nzg5MDEy.fake-token-for-test" });
    expect(r.status).toBe(403);
    expect(r.body).toMatchObject({ code: "PREMIUM_REQUIRED", requiredPlan: "whitelabel" });
    expect(prismaMock.server.update).not.toHaveBeenCalled();
    expect(whitelabelNotices()).toHaveLength(0);
  });

  it.each([
    ["име", { customBotName: "Нов бот" }],
    ["аватар", { customBotAvatar: "https://cdn.example/a.png" }],
  ])("празен токен + непразен %s → 403 (махането не е вратичка за качване)", async (_n, extra) => {
    const r = await patch({ customBotToken: "", ...extra });
    expect(r.status).toBe(403);
    expect(r.body.code).toBe("PREMIUM_REQUIRED");
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("низ само от интервали е непразен → 403 (само точно \"\" и null махат)", async () => {
    // Празният низ и null са единствените „махащи“ входове; всичко друго без право е качване.
    const r = await patch({ customBotToken: "   " });
    expect(r.status).toBe(403);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});

describe("К1.6 — с право поведението е непроменено", () => {
  it("празен токен зачиства и с право; непразният се записва шифрован, не открит", async () => {
    HAS_WL = true;
    expect((await patch({ customBotToken: "" })).status).toBe(200);
    expect(written().customBotToken).toBeNull();

    prismaMock.server.update.mockClear();
    const plain = "MTIzNDU2.Nzg5MDEy.fake-token-for-test";
    const r = await patch({ customBotToken: plain });
    expect(r.status).toBe(200);
    expect(written().customBotToken).toEqual(expect.any(String));
    expect(written().customBotToken).not.toContain(plain);
  });
});
