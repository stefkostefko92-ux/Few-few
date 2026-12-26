// backend/src/__tests__/adminServerDelete318.test.js
// LR11 (3.18.0) — `DELETE /api/admin/servers/:serverId` не бива да изтрие счетоводната следа.
//
// ДЕФЕКТЪТ: `PaymentLog.server` е `onDelete: Cascade` (prisma/schema.prisma, model PaymentLog),
// значи твърдото триене на сървъра изтрива и редовете за реалните плащания — а те се пазят по
// ЗСч и по чл. 5(2) GDPR (отчетност). Поправката: сървър с платежна история → 409
// `PAYMENT_HISTORY_EXISTS`, без триене и без одит ред „изтрит“.
//
// Кое е „платежна история“: ред със Stripe фактура (`stripeInvoiceId`) ИЛИ ред, който не е
// ръчно дарение (`status !== "manual_grant"`) — checkout редът (`routes/stripe.js`,
// checkout.session.completed) е реално плащане БЕЗ `stripeInvoiceId`. Ръчните дарения
// (amount 0) не са пари и не спират триенето.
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
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "admin1", username: "admin", globalRole: "MAIN_OWNER" }; next(); },
  requireSuperUser: (_req, _res, next) => next(),
  requireMainOwner: (_req, _res, next) => next(),
}));

const adminRouter = (await import("../routes/admin.js")).default;

const app = express();
app.use(express.json());
app.use("/api/admin", adminRouter);

const GUILD = "123456789012345678";
const del = () => request(app).delete(`/api/admin/servers/${GUILD}?confirm=true`);

beforeEach(() => {
  vi.resetAllMocks();
  delete process.env.ADMIN_IP_ALLOWLIST;
  prismaMock.server.findUnique.mockResolvedValue({ id: GUILD, name: "Guild", isPremium: false });
  prismaMock.server.delete.mockResolvedValue({});
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.paymentLog.findFirst.mockResolvedValue(null);
});

describe("LR11 — DELETE /servers/:serverId пази платежната следа", () => {
  it("сървър с платежна история → 409 PAYMENT_HISTORY_EXISTS; нищо не се трие и не се одитира като изтрито", async () => {
    prismaMock.paymentLog.findFirst.mockResolvedValue({ id: "pl1" });

    const res = await del();

    expect(res.status).toBe(409);
    expect(res.body.code).toBe("PAYMENT_HISTORY_EXISTS");
    expect(prismaMock.server.delete).not.toHaveBeenCalled();
    expect(prismaMock.auditLog.create).not.toHaveBeenCalled();
  });

  it("проверката е по сървъра и хваща и Stripe фактура, и реално плащане без фактура (не само ръчни дарения)", async () => {
    prismaMock.paymentLog.findFirst.mockResolvedValue({ id: "pl1" });
    await del();

    const where = prismaMock.paymentLog.findFirst.mock.calls[0][0].where;
    expect(where.serverId).toBe(GUILD);
    expect(where.OR).toEqual(expect.arrayContaining([
      { stripeInvoiceId: { not: null } },
      { status: { not: "manual_grant" } },
    ]));
  });

  it("контрола: без платежна история → изтрива се, както досега", async () => {
    const res = await del();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, deleted: GUILD });
    expect(prismaMock.server.delete).toHaveBeenCalledWith({ where: { id: GUILD } });
  });

  it("контрола: без ?confirm=true → 400, нищо не се чете и трие", async () => {
    const res = await request(app).delete(`/api/admin/servers/${GUILD}`);

    expect(res.status).toBe(400);
    expect(prismaMock.paymentLog.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.server.delete).not.toHaveBeenCalled();
  });
});
