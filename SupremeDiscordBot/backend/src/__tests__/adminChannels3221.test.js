// backend/src/__tests__/adminChannels3221.test.js
// 3.22.1 — каналите, редактирани от админ конзолата. Стойност с интервал накрая се записваше, а после
// собственикът на сървъра не можеше да запази страницата си: неговият маршрут приема само Discord ID.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
const pass = vi.hoisted(() => (_req, _res, next) => next());
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../middleware/mfa.js", () => ({ requireMfa: pass, requireFreshMfa: () => pass }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: pass, requireSuperUser: pass, requireMainOwner: pass,
  loadUser: (req, _res, next) => { req.user = { id: "admin1", username: "admin", globalRole: "MAIN_OWNER" }; next(); },
}));

const app = express().use(express.json()).use("/api/admin", (await import("../routes/admin.js")).default);
const GUILD = "123456789012345678", CHANNEL = "323456789012345678";
const patch = (body) => request(app).patch(`/api/admin/servers/${GUILD}`).send(body);
const written = () => prismaMock.server.update.mock.calls.at(-1)[0].data;

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.ADMIN_IP_ALLOWLIST;
  prismaMock.server.update.mockResolvedValue({ id: GUILD, name: "Guild" });
  prismaMock.auditLog.create.mockResolvedValue({});
});

describe("PATCH /api/admin/servers/:serverId — каналите", () => {
  it("интервалите се изрязват; празно изчиства; липсващо поле не се пипа", async () => {
    expect((await patch({ logChannelId: ` ${CHANNEL} `, archiveChannelId: "" })).status).toBe(200);
    expect(written()).toEqual({ logChannelId: CHANNEL, archiveChannelId: null });
    await patch({ archiveChannelId: null });
    expect(written()).toEqual({ archiveChannelId: null });
    await patch({ name: "Ново" });
    expect(written()).toEqual({ name: "Ново" });
  });
  it.each(["#welcome", "123", { x: 1 }, 5])("%j → 400 и нищо не се записва", async (bad) => {
    for (const field of ["logChannelId", "archiveChannelId"]) {
      const res = await patch({ [field]: bad });
      expect(res.status).toBe(400);
      expect(typeof res.body.error).toBe("string");
    }
    expect(prismaMock.server.update).not.toHaveBeenCalled();
  });
});
