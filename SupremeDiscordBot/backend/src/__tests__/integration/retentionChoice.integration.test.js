// backend/src/__tests__/integration/retentionChoice.integration.test.js
// 3.17.0 — срокът, избран от оператора, и изтриването на тикет срещу ЖИВ Postgres
// (ревю на Кодаджията, 16.12.2026). Моковете проверяват формата на заявките; тук се доказва,
// че (1) интерактивната транзакция на метлата е валидна по истинската схема и трие само
// затворен и изтекъл тикет, (2) условното изтриване от таблото пада по каскада и не пипа
// отворен тикет, (3) регенерирането след /privacy delete не връща транскрипт, който метлата
// вече е изчистила.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import express from "express";
import request from "supertest";
import { randomBytes } from "node:crypto";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

process.env.ENCRYPTION_KEY ||= randomBytes(32).toString("hex");

vi.mock("../../middleware/auth.js", () => ({
  requireAuth: (req, _res, next) => { req.user = { id: "u_admin", username: "admin" }; next(); },
  loadUser: (_req, _res, next) => next(),
  requireServerAdmin: (_req, _res, next) => next(),
  requireBotSecret: (_req, _res, next) => next(),
}));
vi.mock("../../services/botNotifier.js", () => ({
  notifyBot: vi.fn(async () => null),
  notifyBotVerbose: vi.fn(async () => ({ ok: true })),
  dmUser: vi.fn(async () => ({ ok: true })),
}));

const { runArchiveCleanup } = await import("../../lib/archiveCleanup.js");
const { sealTranscript } = await import("../../lib/transcriptAtRest.js");
const { rewriteTranscriptUnlessCleared } = await import("../../lib/dsr.js");
const tickets = (await import("../../routes/tickets.js")).default;

const app = () => {
  const a = express();
  a.use(express.json());
  a.use("/api/tickets", tickets);
  a.use((e, _q, r, _n) => r.status(500).json({ error: e.message }));
  return a;
};

const UID = "423456789012345678";
const DAY = 86_400_000;
let ch = 0;
async function ticket(serverId, over = {}) {
  ch += 1;
  const t = await prisma.ticket.create({
    data: { serverId, creatorId: UID, channelId: `90000000000000${String(1000 + ch)}`, status: "CLOSED", closedAt: new Date(Date.now() - 10 * DAY), archiveHtml: sealTranscript("<html>стар транскрипт</html>"), closeReason: "причина", ...over },
  });
  await prisma.ticketMessage.create({ data: { ticketId: t.id, authorId: UID, authorTag: "member", content: "текст на член" } });
  return t;
}

beforeEach(async () => {
  await resetDb();
  await makeUser(UID);
});
afterAll(async () => { await prisma.$disconnect(); });

describe("метлата по избрания срок (жив Postgres)", () => {
  it("затворен и изтекъл → съобщенията се трият, HTML става маркер; в срока и отвореният — непокътнати", async () => {
    await makeServer({ id: "s7", archiveRetentionDays: 7 });
    const expired = await ticket("s7");
    const fresh = await ticket("s7", { closedAt: new Date(Date.now() - 2 * DAY) });
    // Отворен с остаряло closedAt (например при отваряне наново, преди 3.17 да нулира полето).
    const open = await ticket("s7", { status: "OPEN" });

    const out = await runArchiveCleanup();
    expect(out.cleaned).toBe(1);

    const e = await prisma.ticket.findUnique({ where: { id: expired.id }, include: { messages: true } });
    expect(e.messages).toHaveLength(0);
    expect(e.archiveHtml.startsWith("<!-- anonymized")).toBe(true);
    expect(e.closeReason).toBeNull();

    for (const id of [fresh.id, open.id]) {
      const t = await prisma.ticket.findUnique({ where: { id }, include: { messages: true } });
      expect(t.messages).toHaveLength(1);
      expect(t.archiveHtml.startsWith("<!-- anonymized")).toBe(false);
    }
  });

  it("безсрочен сървър (null) не се пипа", async () => {
    await makeServer({ id: "sNull", isPremium: true, plan: "premium", archiveRetentionDays: null });
    const t = await ticket("sNull", { closedAt: new Date(Date.now() - 400 * DAY) });
    await runArchiveCleanup();
    expect(await prisma.ticketMessage.count({ where: { ticketId: t.id } })).toBe(1);
  });
});

describe("DELETE на тикет от таблото (жив Postgres)", () => {
  it("затворен → изтрит заедно със съобщенията (каскада)", async () => {
    await makeServer({ id: "sD" });
    const t = await ticket("sD");
    const r = await request(app()).delete(`/api/tickets/sD/${t.id}`);
    expect(r.status).toBe(200);
    expect(await prisma.ticket.count({ where: { id: t.id } })).toBe(0);
    expect(await prisma.ticketMessage.count({ where: { ticketId: t.id } })).toBe(0);
  });

  it("отворен → 409 и нищо не се трие; чужд сървър → 404", async () => {
    await makeServer({ id: "sO" });
    await makeServer({ id: "sX" });
    const open = await ticket("sO", { status: "OPEN", closedAt: null });
    const foreign = await ticket("sX");
    expect((await request(app()).delete(`/api/tickets/sO/${open.id}`)).status).toBe(409);
    expect((await request(app()).delete(`/api/tickets/sO/${foreign.id}`)).status).toBe(404);
    expect(await prisma.ticket.count()).toBe(2);
  });
});

describe("регенерирането след /privacy delete не връща изчистен транскрипт", () => {
  it("маркерът на метлата, записан след прочита, не се презаписва", async () => {
    await makeServer({ id: "sR", archiveRetentionDays: 7 });
    const t = await ticket("sR");
    // Регенерирането е прочело стария HTML; метлата минава междувременно.
    await runArchiveCleanup();
    const wrote = await prisma.$transaction((tx) => rewriteTranscriptUnlessCleared(tx, t.id, "<html>регенериран</html>"));
    expect(wrote).toBe(0);
    const after = await prisma.ticket.findUnique({ where: { id: t.id } });
    expect(after.archiveHtml.startsWith("<!-- anonymized")).toBe(true);
  });

  it("без метла записът минава", async () => {
    await makeServer({ id: "sR2", archiveRetentionDays: 30 });
    const t = await ticket("sR2");
    const wrote = await prisma.$transaction((tx) => rewriteTranscriptUnlessCleared(tx, t.id, "<html>регенериран</html>"));
    expect(wrote).toBe(1);
  });
});
