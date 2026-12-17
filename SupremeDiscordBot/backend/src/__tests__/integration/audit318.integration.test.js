// backend/src/__tests__/integration/audit318.integration.test.js
// v67: еднократно чистене на открития свободен текст в audit_logs — срещу ЖИВ Postgres.
// `migrate deploy` (setup.js) вече е приложил v67 върху празна таблица; тук се пуска СЪЩИЯТ SQL
// файл върху редове с текст, NULL, празен низ и друго действие.
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prisma, resetDb } from "./db.js";

const SQL = readFileSync(
  fileURLToPath(new URL("../../../prisma/migrations/20261223000000_v67_audit_free_text/migration.sql", import.meta.url)),
  "utf8",
);
// само изпълнимите команди (без коментари и BEGIN/COMMIT — всеки тест е в чиста база)
const STATEMENTS = SQL.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")
  .split(";").map((s) => s.trim()).filter((s) => s && !/^(BEGIN|COMMIT)$/i.test(s));
async function applyV67() { for (const s of STATEMENTS) await prisma.$executeRawUnsafe(s); }

const T = "тайна причина на човек";
const row = (id, action, metadata) => prisma.auditLog.create({ data: { id, action, ...(metadata === undefined ? {} : { metadata }) } });
const meta = async (id) => (await prisma.auditLog.findUnique({ where: { id } })).metadata;

beforeEach(async () => {
  await resetDb();
  await row("c1", "TICKET_CLOSED", { reason: T, source: "bot" });
  await row("c2", "TICKET_AUTO_CLOSED", { reason: "", source: "inactivity" });
  await row("c3", "TICKET_CLOSED", { reason: null });
  await row("c4", "TICKET_CLOSED", { source: "bot" }); // без ключ
  await row("c5", "TICKET_CLOSED"); // metadata = NULL
  await row("a1", "APPLICATION_APPROVED", { note: T });
  await row("a2", "APPLICATION_DENIED", { note: "", via: "discord_button" });
  await row("e1", "TICKET_ESCALATED", { reason: T, toPanelId: "p2" }); // не се пипа от v67
  await row("o1", "PREMIUM_REVOKED_REFUND", { reason: "requested_by_customer", note: "x" }); // друго действие
  await row("x1", "TICKET_CLOSED", ["reason"]); // не-обект
});
afterAll(() => prisma.$disconnect());

describe("v67: чистене на текст в одита", () => {
  it("заменя текста с флаг; празен/null → false; друго не се пипа", async () => {
    await applyV67();
    expect(await meta("c1")).toEqual({ hasReason: true, source: "bot" });
    expect(await meta("c2")).toEqual({ hasReason: false, source: "inactivity" });
    expect(await meta("c3")).toEqual({ hasReason: false });
    expect(await meta("c4")).toEqual({ source: "bot" });
    expect(await meta("c5")).toBeNull();
    expect(await meta("a1")).toEqual({ hasNote: true });
    expect(await meta("a2")).toEqual({ hasNote: false, via: "discord_button" });
    expect(await meta("e1")).toEqual({ reason: T, toPanelId: "p2" });
    expect(await meta("o1")).toEqual({ reason: "requested_by_customer", note: "x" });
    expect(await meta("x1")).toEqual(["reason"]);
    const left = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM audit_logs WHERE action IN ('TICKET_CLOSED','TICKET_AUTO_CLOSED','APPLICATION_APPROVED','APPLICATION_DENIED') AND metadata::text LIKE '%${T}%'`);
    expect(left[0].n).toBe(0);
  });

  it("идемпотентна: втори пуск не променя нищо", async () => {
    await applyV67();
    const before = await prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    await applyV67();
    expect(await prisma.auditLog.findMany({ orderBy: { id: "asc" } })).toEqual(before);
  });
});
