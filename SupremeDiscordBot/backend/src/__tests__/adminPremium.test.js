// backend/src/__tests__/adminPremium.test.js
// PATCH /api/admin/servers/:serverId/premium — manual grant/revoke, bypassing
// Stripe entirely. Regression coverage for the High finding: REVOKE must drop
// `plan` to "free" (not just flip isPremium=false), because getServerTier() is
// plan-first — leaving a stale `plan` value would let a "revoked" server keep
// its full tier.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));

vi.mock("../middleware/mfa.js", () => ({
  requireMfa: (_req, _res, next) => next(),
  requireFreshMfa: () => (_req, _res, next) => next(),
}));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (req, res, next) => next(),
  loadUser: (req, res, next) => { req.user = { id: "admin1", username: "admin", globalRole: "SUPER_USER" }; next(); },
  requireSuperUser: (req, res, next) => next(),
  requireMainOwner: (req, res, next) => next(),
}));

const adminRouter = (await import("../routes/admin.js")).default;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/admin", adminRouter);
  return app;
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe("PATCH /servers/:serverId/premium", () => {
  it("grant sets isPremium/plan/planSource=manual", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: null, stripeStatus: null });
    prismaMock.server.update.mockResolvedValue({ id: "s1", isPremium: true, plan: "premium" });

    const res = await request(buildApp())
      .patch("/api/admin/servers/s1/premium")
      .send({ enabled: true, reason: "partner gift" });

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: expect.objectContaining({
        isPremium: true,
        plan: "premium",
        planSource: "manual",
      }),
    });
    // K2 (решение на собственика 16.12.2026): ръчното даване пази избрания срок.
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
    expect(prismaMock.paymentLog.create).toHaveBeenCalled();
  });

  it("grant respects an explicit whitelabel plan choice", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: null, stripeStatus: null });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });

    await request(buildApp())
      .patch("/api/admin/servers/s1/premium")
      .send({ enabled: true, plan: "whitelabel" });

    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: expect.objectContaining({ plan: "whitelabel", planSource: "manual" }),
    });
  });

  it("REVOKE drops plan to free and clears planSource — not just isPremium=false", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: new Date(), stripeStatus: "manual", archiveRetentionDays: null });
    prismaMock.server.update.mockResolvedValue({ id: "s1", isPremium: false, plan: "free" });

    const res = await request(buildApp())
      .patch("/api/admin/servers/s1/premium")
      .send({ enabled: false, reason: "chargeback" });

    expect(res.status).toBe(200);
    expect(prismaMock.server.update).toHaveBeenCalledWith({
      where: { id: "s1" },
      data: expect.objectContaining({
        isPremium: false,
        plan: "free",
        planSource: null,
        billingInterval: null,
        archiveRetentionDays: 30,
      }),
    });
  });

  it("3.19.0: отнемане след изтекъл платен остатък пази датата, от която тече износът", async () => {
    const paidUntil = new Date(Date.now() - 86400000);
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", isPremium: false, plan: "free", stripeStatus: "canceled", accessUntil: paidUntil });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    await request(buildApp()).patch("/api/admin/servers/s1/premium").send({ enabled: false });
    expect(prismaMock.server.update.mock.calls[0][0].data).toMatchObject({ accessUntil: null, paidAccessEndedAt: paidUntil });
  });

  // Р3.4 + K2: при отнемане само безсрочен срок или над 30 става 30; избран 7/14/30 остава.
  it.each([[7, undefined], [14, undefined], [30, undefined], [90, 30], [365, 30], [null, 30]])(
    "REVOKE със срок %s → %s",
    async (before, after) => {
      prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: new Date(), stripeStatus: "manual", archiveRetentionDays: before });
      prismaMock.server.update.mockResolvedValue({ id: "s1", isPremium: false, plan: "free" });
      await request(buildApp()).patch("/api/admin/servers/s1/premium").send({ enabled: false });
      const data = prismaMock.server.update.mock.calls[0][0].data;
      if (after === undefined) expect(data).not.toHaveProperty("archiveRetentionDays");
      else expect(data.archiveRetentionDays).toBe(after);
    },
  );

  // В6 (3.18.0): отнемането чисти безплатния грант само ако има такъв — историята
  // `grantUntil` на изтекъл грант (grantPlan вече е NULL) остава, одитът не казва grantCleared.
  it("REVOKE без грант не пише grant* колони и одитът няма grantCleared", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: new Date(), stripeStatus: "manual", grantPlan: null, grantUntil: new Date(Date.now() - 86400000) });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    const res = await request(buildApp()).patch("/api/admin/servers/s1/premium").send({ enabled: false });
    expect(res.status).toBe(200);
    const data = prismaMock.server.update.mock.calls[0][0].data;
    expect(Object.keys(data).filter((k) => k.startsWith("grant"))).toEqual([]);
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.metadata).not.toHaveProperty("grantCleared");
  });

  it("REVOKE с грант пази следата му в одита (grantRef е нужен за спор или refund)", async () => {
    const until = new Date(Date.now() + 10 * 86400000);
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: new Date(), stripeStatus: null, grantPlan: "whitelabel", grantUntil: until, grantReason: "agency_ended", grantRef: "sub_1" });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    await request(buildApp()).patch("/api/admin/servers/s1/premium").send({ enabled: false });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.metadata).toMatchObject({
      grantCleared: true,
      clearedGrant: { plan: "whitelabel", until: until.toISOString(), reason: "agency_ended", ref: "sub_1" },
    });
  });

  it("GRANT с непознат plan → 400, без запис", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ id: "s1", premiumSince: null, stripeStatus: null });
    for (const plan of ["free", "enterprise", 5]) {
      const res = await request(buildApp()).patch("/api/admin/servers/s1/premium").send({ enabled: true, plan });
      expect(res.status).toBe(400);
    }
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("400s when `enabled` is not a boolean", async () => {
    const res = await request(buildApp()).patch("/api/admin/servers/s1/premium").send({ enabled: "yes" });
    expect(res.status).toBe(400);
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });

  it("404s when the server doesn't exist", async () => {
    prismaMock.server.findUnique.mockResolvedValue(null);
    const res = await request(buildApp()).patch("/api/admin/servers/s404/premium").send({ enabled: true });
    expect(res.status).toBe(404);
  });
});

// K2 (решение на собственика 16.12.2026): ръчната смяна на целия план също пази избрания срок;
// при смяна към free само безсрочен или над 30 става 30 (Р3.4).
describe("PATCH /servers/:serverId/plan — срокът за транскриптите", () => {
  const base = { id: "s1", ownerId: "o1", plan: "free", planSource: null, premiumSince: null, stripeStatus: null, stripeSubscriptionId: null, grantPlan: null, grantUntil: null };

  it.each(["premium", "whitelabel"])("ръчен %s пази избрания срок", async (plan) => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base, archiveRetentionDays: 14 });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    const res = await request(buildApp()).patch("/api/admin/servers/s1/plan").send({ plan });
    expect(res.status).toBe(200);
    expect(prismaMock.server.update.mock.calls[0][0].data).not.toHaveProperty("archiveRetentionDays");
  });

  // В3 + В6 (3.18.0): смяна към free не пипа активния грант — сървърът остава
  // isPremium=true, а срокът за транскриптите не се реже на 30.
  it("смяна към free при активен грант пази isPremium и срока", async () => {
    prismaMock.server.findUnique.mockResolvedValue({
      ...base, plan: "premium", planSource: "manual", archiveRetentionDays: null,
      grantPlan: "whitelabel", grantUntil: new Date(Date.now() + 10 * 86400000),
    });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    const res = await request(buildApp()).patch("/api/admin/servers/s1/plan").send({ plan: "free" });
    expect(res.status).toBe(200);
    const data = prismaMock.server.update.mock.calls[0][0].data;
    expect(data).toMatchObject({ plan: "free", isPremium: true });
    expect(data).not.toHaveProperty("archiveRetentionDays");
  });

  it("одитът на смяната няма агенционно поле", async () => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base, archiveRetentionDays: 30 });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    await request(buildApp()).patch("/api/admin/servers/s1/plan").send({ plan: "premium" });
    expect(prismaMock.auditLog.create.mock.calls[0][0].data.metadata).toEqual({
      // 3.18.1 (R3): без потребителското име на админа — той е в actorId.
      from: "free", to: "premium", reason: null,
    });
  });

  it.each([[7, undefined], [30, undefined], [180, 30], [null, 30]])("смяна към free със срок %s → %s", async (before, after) => {
    prismaMock.server.findUnique.mockResolvedValue({ ...base, plan: "premium", planSource: "manual", archiveRetentionDays: before });
    prismaMock.server.update.mockResolvedValue({ id: "s1" });
    const res = await request(buildApp()).patch("/api/admin/servers/s1/plan").send({ plan: "free" });
    expect(res.status).toBe(200);
    const data = prismaMock.server.update.mock.calls[0][0].data;
    if (after === undefined) expect(data).not.toHaveProperty("archiveRetentionDays");
    else expect(data.archiveRetentionDays).toBe(after);
  });
});
