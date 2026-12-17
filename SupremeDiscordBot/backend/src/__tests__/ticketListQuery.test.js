// backend/src/__tests__/ticketListQuery.test.js
// 3.18.1, трето ревю (Разбивача R1): `GET /api/tickets/:serverId` подаваше `status`, `priority` и `search`
// от query частта на Prisma без проверка. Невалиден статус (`?status=BOGUS`) или масив (`?status=a&status=b`)
// стигаше до двигателя → PrismaClientValidationError → 500, а съобщението на грешката носи аргументите
// на заявката (и търсеното име) към лога и Sentry. Проверката е тук, преди Prisma: 400 с ясно съобщение.
// Писан ПРЕДИ кода.
import { describe, it, expect, vi, beforeEach } from "vitest";
import express from "express";
import request from "supertest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../middleware/auth.js", () => ({
  requireAuth: (_req, _res, next) => next(),
  loadUser: (req, _res, next) => { req.user = { id: "111111111111111111" }; next(); },
  requireServerAdmin: (_req, _res, next) => next(),
}));

const router = (await import("../routes/tickets.js")).default;
const app = express();
app.use(express.json());
app.use("/api/tickets", router);

const SID = "222222222222222222";

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.ticket.findMany.mockResolvedValue([]);
  prismaMock.ticket.count.mockResolvedValue(0);
  prismaMock.ticket.groupBy.mockResolvedValue([]);
});

describe("GET /api/tickets/:serverId — филтрите се проверяват преди Prisma", () => {
  it.each([
    ["невалиден статус", "status=BOGUS"],
    ["статус с малки букви", "status=open"],
    ["масив от статуси", "status=OPEN&status=CLOSED"],
    ["невалиден приоритет", "priority=EXTREME"],
    ["масив за търсене", "search=a&search=b"],
    ["обект за търсене", "search[contains]=x"],
  ])("%s → 400 и Prisma изобщо не се вика", async (_name, qs) => {
    const res = await request(app).get(`/api/tickets/${SID}?${qs}`);
    expect(res.status).toBe(400);
    expect(prismaMock.ticket.findMany).not.toHaveBeenCalled();
    expect(prismaMock.ticket.groupBy).not.toHaveBeenCalled();
  });

  it("валидните стойности минават непроменени", async () => {
    const res = await request(app).get(`/api/tickets/${SID}?status=CLAIMED&priority=URGENT&search=abc`);
    expect(res.status).toBe(200);
    const where = prismaMock.ticket.findMany.mock.calls[0][0].where;
    expect(where).toMatchObject({ serverId: SID, status: "CLAIMED", priority: "URGENT" });
    expect(JSON.stringify(where.OR)).toContain("abc");
  });

  it("без филтри — както досега", async () => {
    const res = await request(app).get(`/api/tickets/${SID}`);
    expect(res.status).toBe(200);
    const where = prismaMock.ticket.findMany.mock.calls[0][0].where;
    expect(where).not.toHaveProperty("status");
    expect(where).not.toHaveProperty("priority");
    expect(where).not.toHaveProperty("OR");
  });

  // Проверка на поправката (Разбивача RR2): NUL стигаше до Postgres (22021) → 500.
  it("NUL в търсенето → 400, Prisma не се вика", async () => {
    const res = await request(app).get(`/api/tickets/${SID}?search=%00x`);
    expect(res.status).toBe(400);
    expect(prismaMock.ticket.findMany).not.toHaveBeenCalled();
  });

  // RR2: page=1e400 → Infinity → skip: Infinity → PrismaClientValidationError → 500; дробни page/limit — също.
  it.each([["page=1e400", 10_000 - 1], ["page=1.3", 0], ["page=-5", 0], ["page=abc", 0]])("%s → цели, крайни skip/take", async (qs, pagesBack) => {
    const res = await request(app).get(`/api/tickets/${SID}?${qs}&limit=2.5`);
    expect(res.status).toBe(200);
    const args = prismaMock.ticket.findMany.mock.calls[0][0];
    expect(Number.isInteger(args.skip) && Number.isFinite(args.skip)).toBe(true);
    expect(Number.isInteger(args.take)).toBe(true);
    expect(args.take).toBe(2);
    expect(args.skip).toBe(pagesBack * 2);
  });

  // RR1: slice по UTF-16 единици разполовяваше емоджи на позиция 100 → самотен сурогат → Prisma 500.
  it("отрязването не разполовява емоджи (без самотен сурогат)", async () => {
    const res = await request(app).get(`/api/tickets/${SID}?search=${"a".repeat(99)}%F0%9F%98%80tail`);
    expect(res.status).toBe(200);
    const s = prismaMock.ticket.findMany.mock.calls[0][0].where.OR[0].id.contains;
    expect(s.isWellFormed()).toBe(true);
    expect(Array.from(s)).toHaveLength(100);
  });

  it("твърде дълго търсене се отрязва до 100 знака, не стига цяло до базата", async () => {
    const res = await request(app).get(`/api/tickets/${SID}?search=${"x".repeat(500)}`);
    expect(res.status).toBe(200);
    const where = prismaMock.ticket.findMany.mock.calls[0][0].where;
    expect(where.OR[0].id.contains).toHaveLength(100);
  });
});
