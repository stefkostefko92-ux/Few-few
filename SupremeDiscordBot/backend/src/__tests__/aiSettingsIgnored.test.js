// backend/src/__tests__/aiSettingsIgnored.test.js
// v3.16.0 — AI е махнат (docs/AI_REMOVAL_SPEC.md, критерий 3). Стар клиент или скрипт,
// който още праща `aiRepliesEnabled` / `aiRepliesPrompt`, не бива да стига до Prisma:
// колоните ги няма и записът би гръмнал с 500. Полетата се пренебрегват.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "u1" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));
let PLAN = "free";
vi.mock("../lib/premium.js", () => ({
  getServerTier: vi.fn(async () => ({ isPremium: PLAN !== "free", hasWhiteLabel: false, plan: PLAN, limits: {} })),
  validatePremiumFields: vi.fn(),
  planHasFeature: vi.fn(() => PLAN !== "free"),
}));
vi.mock("../lib/discordRest.js", () => ({ fetchUserGuilds: vi.fn() }));
vi.mock("../lib/memberNames.js", () => ({ fetchMemberNames: vi.fn() }));
vi.mock("../lib/crypto.js", () => ({ encrypt: (x) => x, decrypt: (x) => x, decryptSafe: (x) => x }));
vi.mock("../services/botNotifier.js", () => ({ notifyBot: vi.fn(async () => ({})), notifyBotVerbose: vi.fn(async () => ({})) }));
vi.mock("../services/webhooks.js", () => ({ fireWebhooks: vi.fn(async () => {}), VALID_EVENTS: [] }));

const { default: serversRouter } = await import("../routes/servers.js");

const SID = "222222222222222222";
function app() {
  const a = express();
  a.use(express.json());
  a.use("/api/servers", serversRouter);
  a.use((err, _req, res, _next) => res.status(500).json({ error: err.message }));
  return a;
}

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.server.findUnique.mockResolvedValue({ id: SID });
  prismaMock.server.update.mockImplementation(async ({ data }) => ({ id: SID, ...data }));
});

describe("PATCH /api/servers/:id пренебрегва AI полетата", () => {
  for (const plan of ["free", "premium"]) {
    it(`план ${plan}: AI полетата не стигат до Prisma и не дават 403`, async () => {
      PLAN = plan;
      const res = await request(app()).patch(`/api/servers/${SID}`)
        .send({ aiRepliesEnabled: true, aiRepliesPrompt: "Be nice", language: "en" });
      expect(res.status).toBe(200);
      const data = prismaMock.server.update.mock.calls[0]?.[0]?.data ?? {};
      expect(Object.keys(data).filter((k) => /^ai/i.test(k))).toEqual([]);
      expect(data.language).toBe("en");
    });
  }

  it("дълъг AI промпт вече не е грешка 400 (полето просто не съществува)", async () => {
    PLAN = "premium";
    const res = await request(app()).patch(`/api/servers/${SID}`).send({ aiRepliesPrompt: "x".repeat(5000) });
    expect(res.status).toBe(200);
  });
});
