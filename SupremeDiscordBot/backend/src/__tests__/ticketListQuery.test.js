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

  it("твърде дълго търсене се отрязва до 100 знака, не стига цяло до базата", async () => {
    const res = await request(app).get(`/api/tickets/${SID}?search=${"x".repeat(500)}`);
    expect(res.status).toBe(200);
    const where = prismaMock.ticket.findMany.mock.calls[0][0].where;
    expect(where.OR[0].id.contains).toHaveLength(100);
  });
});
