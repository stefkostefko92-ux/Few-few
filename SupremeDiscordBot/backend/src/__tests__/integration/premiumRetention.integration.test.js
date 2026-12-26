// backend/src/__tests__/integration/premiumRetention.integration.test.js
// Безсрочните транскрипти на Premium срещу ЖИВ Postgres (ревю на Кодаджията 16.12.2026).
//
// Моковете в premiumRetention.test.js проверяват формата на заявката; тук се доказва,
// че (1) SQL-ът на миграция v63 пипа само платените със стария срок 30 и (2) заявката на
// нощната задача е валидна по истинската схема (`messages: { some: {} }`, филтърът за
// ефективно платен сървър) и връща транскрипт, който се отваря.
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

// Транскриптите се шифрират (AES-256-GCM); в продукция ключът е задължителен при старт.
process.env.ENCRYPTION_KEY ||= randomBytes(32).toString("hex");

const { restoreLostPremiumTranscripts } = await import("../../lib/transcriptRestore.js");
const { openTranscript } = await import("../../lib/transcriptAtRest.js");
const { lockTranscripts } = await import("../../lib/transcriptLock.js");
const { closeTicketIfOpen } = await import("../../lib/ticketClose.js");

const MIG = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "prisma", "migrations");
const v63 = readdirSync(MIG).find((d) => /_v63_/.test(d));
const SQL = readFileSync(join(MIG, v63, "migration.sql"), "utf8");

const UID = "323456789012345678";
const closedLongAgo = new Date(Date.now() - 90 * 86_400_000);

beforeEach(async () => {
  await resetDb();
  await makeUser(UID);
});

afterAll(async () => { await prisma.$disconnect(); });

describe("миграция v63", () => {
  it("платен със срок 30 → безсрочно; безплатен и платен с друг срок — непокътнати", async () => {
    await makeServer({ id: "p30", isPremium: true, plan: "premium", planSource: "discord", archiveRetentionDays: 30 });
    await makeServer({ id: "f30", isPremium: false, archiveRetentionDays: 30 });
    await makeServer({ id: "p90", isPremium: true, plan: "premium", archiveRetentionDays: 90 });
    await prisma.$executeRawUnsafe(SQL);
    const rows = Object.fromEntries((await prisma.server.findMany({ select: { id: true, archiveRetentionDays: true } })).map((s) => [s.id, s.archiveRetentionDays]));
    expect(rows).toEqual({ p30: null, f30: 30, p90: 90 });
  });
});

describe("restoreLostPremiumTranscripts", () => {
  async function lostTicket(serverId, content) {
    const t = await prisma.ticket.create({ data: { serverId, creatorId: UID, channelId: "900000000000000011", status: "CLOSED", closedAt: closedLongAgo, archiveHtml: null } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, authorId: UID, authorTag: "member", content } });
    return t;
  }

  it("връща транскрипта на платен сървър с безсрочен срок; безплатният не се пипа", async () => {
    await makeServer({ id: "paid", isPremium: true, plan: "premium", planSource: "discord", archiveRetentionDays: null });
    await makeServer({ id: "free", isPremium: false, archiveRetentionDays: 30 });
    const paid = await lostTicket("paid", "поръчката ми не дойде");
    const free = await lostTicket("free", "безплатен текст");

    const out = await restoreLostPremiumTranscripts();
    expect(out).toEqual({ restored: 1, failed: 0 });

    const p = await prisma.ticket.findUnique({ where: { id: paid.id } });
    expect(p.archiveHtml).toBeTruthy();
    expect(openTranscript(p.archiveHtml)).toContain("поръчката ми не дойде");
    expect((await prisma.ticket.findUnique({ where: { id: free.id } })).archiveHtml).toBeNull();

    // Идемпотентно: втори обход не намира нищо.
    expect(await restoreLostPremiumTranscripts()).toEqual({ restored: 0, failed: 0 });
  });

  // F3 срещу жива база: изтриване по искане, което държи заключалката, докато
  // възстановяването тръгва. Без заключалката възстановяването чете стария текст (изтриването
  // още не е записано) и го пише в транскрипта след него.
  it("възстановяването чака изтриването и пише вече анонимизирания текст", async () => {
    await makeServer({ id: "paidL", isPremium: true, plan: "premium", planSource: "discord", archiveRetentionDays: null });
    const t = await lostTicket("paidL", "SECRET_NAME пише тук");
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let locked;
    const lockedP = new Promise((r) => { locked = r; });
    const erase = prisma.$transaction(async (tx) => {
      await lockTranscripts(tx, { exclusive: true }); // като lib/dsr.js
      locked();
      await tx.ticketMessage.updateMany({ where: { ticketId: t.id }, data: { content: "[erased]" } });
      await sleep(400);
    }, { timeout: 10_000 });
    await lockedP;
    const restore = restoreLostPremiumTranscripts();
    await Promise.all([erase, restore]);
    const html = openTranscript((await prisma.ticket.findUnique({ where: { id: t.id } })).archiveHtml);
    expect(html).toContain("[erased]");
    expect(html).not.toContain("SECRET_NAME");
  });

  // Ревю на Кодаджията: същото състезание при затваряне на тикет (ticketClose.js).
  // Без заключалката затварянето чете стария текст и го пише в транскрипта, а
  // регенерирането на изтриването е пропуснало тикета, защото транскриптът е бил празен.
  it("затварянето чака изтриването и пише вече анонимизирания текст", async () => {
    await makeServer({ id: "srvC" });
    const t = await prisma.ticket.create({ data: { serverId: "srvC", creatorId: UID, channelId: "900000000000000012", status: "OPEN" } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, authorId: UID, authorTag: "member", content: "SECRET_NAME пише тук" } });
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    let locked;
    const lockedP = new Promise((r) => { locked = r; });
    const erase = prisma.$transaction(async (tx) => {
      await lockTranscripts(tx, { exclusive: true }); // като lib/dsr.js
      locked();
      await tx.ticketMessage.updateMany({ where: { ticketId: t.id }, data: { content: "[erased]" } });
      await sleep(400);
    }, { timeout: 10_000 });
    await lockedP;
    const close = closeTicketIfOpen(t.id, { source: "manual" });
    const [, out] = await Promise.all([erase, close]);
    expect(out.ok).toBe(true);
    const html = openTranscript((await prisma.ticket.findUnique({ where: { id: t.id } })).archiveHtml);
    expect(html).toContain("[erased]");
    expect(html).not.toContain("SECRET_NAME");
  });

  // Пътищата, които пишат, взимат СПОДЕЛЕНАТА заключалка: едно затваряне не чака друго
  // (иначе всички затваряния по всички сървъри минаваха едно по едно).
  it("пътищата, които пишат, не се чакат помежду си", async () => {
    await makeServer({ id: "srvS" });
    const t = await prisma.ticket.create({ data: { serverId: "srvS", creatorId: UID, channelId: "900000000000000013", status: "OPEN" } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, authorId: UID, authorTag: "member", content: "здравей" } });
    let held;
    const heldP = new Promise((r) => { held = r; });
    let release;
    const releaseP = new Promise((r) => { release = r; });
    const other = prisma.$transaction(async (tx) => { await lockTranscripts(tx); held(); await releaseP; }, { timeout: 10_000 });
    await heldP;
    const started = Date.now();
    let out;
    try {
      out = await closeTicketIfOpen(t.id, { source: "manual" });
    } finally {
      release(); // и при провал — иначе държаната заключалка замърсява следващите тестове
      await other;
    }
    const took = Date.now() - started;
    expect(out.ok).toBe(true);
    expect(took).toBeLessThan(2000);
  });

  // Ревю на Кодаджията: при изтекло чакане (изтриване по искане държи заключалката) затварянето
  // не пада — тикетът се затваря без транскрипт, с одит; транскриптът се генерира по-късно под
  // заключалката. Иначе тикет с изтрит канал оставаше OPEN (Discord праща събитието веднъж).
  it("изтекло чакане при затваряне: затворен, с одит, без транскрипт от стария текст", async () => {
    const { LOCK_WAIT_MS } = await import("../../lib/transcriptLock.js");
    await makeServer({ id: "srvT" });
    const t = await prisma.ticket.create({ data: { serverId: "srvT", creatorId: UID, channelId: "900000000000000014", status: "OPEN" } });
    await prisma.ticketMessage.create({ data: { ticketId: t.id, authorId: UID, authorTag: "member", content: "SECRET_NAME пише тук" } });
    let held;
    const heldP = new Promise((r) => { held = r; });
    const erase = prisma.$transaction(async (tx) => {
      await lockTranscripts(tx, { exclusive: true });
      await tx.ticketMessage.updateMany({ where: { ticketId: t.id }, data: { content: "[erased]" } });
      held();
      await new Promise((r) => setTimeout(r, LOCK_WAIT_MS + 1500));
    }, { timeout: LOCK_WAIT_MS + 10_000 });
    await heldP;
    const log = vi.spyOn(console, "warn").mockImplementation(() => {});
    const out = await closeTicketIfOpen(t.id, { source: "channel_deleted" });
    log.mockRestore();
    await erase;
    expect(out.ok).toBe(true);
    expect(out.archiveUrl).toMatch(/^\/archive\//);
    const after = await prisma.ticket.findUnique({ where: { id: t.id } });
    expect(after.status).toBe("CLOSED");
    expect(after.archiveHtml).toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { targetId: t.id, action: "TICKET_CLOSED" } });
    expect(audit).not.toBeNull();
  }, 30_000);

  it("платен сървър с краен срок (избор на оператора) не се възстановява", async () => {
    await makeServer({ id: "paid90", isPremium: true, plan: "premium", archiveRetentionDays: 90 });
    const t = await lostTicket("paid90", "текст");
    expect(await restoreLostPremiumTranscripts()).toEqual({ restored: 0, failed: 0 });
    expect((await prisma.ticket.findUnique({ where: { id: t.id } })).archiveHtml).toBeNull();
  });
});
