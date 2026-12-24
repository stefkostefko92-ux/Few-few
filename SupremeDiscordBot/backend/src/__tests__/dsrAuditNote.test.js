// backend/src/__tests__/dsrAuditNote.test.js
// 3.18.0 — бележката на админа при изтриване по искане (lib/dsr.js) СЕ ПАЗИ, но ЗАПЕЧАТАНА в покой.
// Кръг 2: `note` идва от POST /api/admin/dsr/:id/erase като `z.string().max(500)` — свободен текст, а одитът
// живее 2 години → не бива да е открит. Кръг 3: таблото я показва (AdminOpsTabs) и тя е нужна за отчетност
// по чл. 5(2) ОРЗД → не бива да се губи. Решение (и двете): DSR_ERASED и DSR_ERASE_FAILED са в
// AUDIT_SEALED_TEXT_ACTIONS — в базата `note` е `enc1:…` + флаг hasNote; таблото я отваря с openAuditMetadata.
// Стар ред с открита бележка се чете непроменен. Писан ПРЕДИ кода.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../services/botNotifier.js", () => ({ notifyBot: vi.fn(), reconcileWhitelabel: vi.fn(), dmUser: vi.fn() }));

// Ключът се чете при всяко шифроване — тестов, не тайна.
process.env.ENCRYPTION_KEY = "ab".repeat(32);

const { eraseDiscordUser } = await import("../lib/dsr.js");
const { openAuditMetadata, AUDIT_SEALED_TEXT_ACTIONS } = await import("../lib/auditLog.js");
const { isSealed, openText } = await import("../lib/textAtRest.js");

const UID = "123456789012345678";
const NOTE = ["Иван", "Петров", "ivan.p@example.org", "тел. 0888"].join(" ");
const auditOf = (action) => prismaMock.auditLog.create.mock.calls.map((c) => c[0].data).find((d) => d.action === action);

beforeEach(() => {
  vi.resetAllMocks();
  prismaMock.user.findUnique.mockResolvedValue({ id: UID, username: "x" });
  prismaMock.server.findMany.mockResolvedValue([]);
  prismaMock.ticketMessage.findMany.mockResolvedValue([]);
  prismaMock.ticket.findMany.mockResolvedValue([]);
  prismaMock.shopPurchase.findMany.mockResolvedValue([]);
  prismaMock.giveaway.findMany.mockResolvedValue([]);
  prismaMock.server.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
});

describe("DSR одит — бележката се пази запечатана", () => {
  it("DSR_ERASED и DSR_ERASE_FAILED са сред запечатващите действия", () => {
    expect(AUDIT_SEALED_TEXT_ACTIONS.has("DSR_ERASED")).toBe(true);
    expect(AUDIT_SEALED_TEXT_ACTIONS.has("DSR_ERASE_FAILED")).toBe(true);
  });

  it("DSR_ERASED: note е запечатан (без открития текст), hasNote=true, отваря се до оригинала", async () => {
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "admin", requestedBy: "999", note: NOTE });
    expect(r.ok).toBe(true);
    const a = auditOf("DSR_ERASED");
    expect(isSealed(a.metadata.note)).toBe(true);
    expect(a.metadata.hasNote).toBe(true);
    expect(JSON.stringify(a)).not.toContain("Петров");
    expect(openText(a.metadata.note)).toBe(NOTE);
    expect(openAuditMetadata("DSR_ERASED", a.metadata).note).toBe(NOTE);
  });

  it("DSR_ERASED без бележка: hasNote=false, без ключ note", async () => {
    await eraseDiscordUser(UID, { scope: "identity", via: "privacy" });
    const a = auditOf("DSR_ERASED");
    expect(a.metadata.hasNote).toBe(false);
    expect(a.metadata).not.toHaveProperty("note");
  });

  it("DSR_ERASE_FAILED: note е запечатан, hasNote=true", async () => {
    prismaMock.$transaction.mockRejectedValue(Object.assign(new Error("boom"), { code: "P2034" }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await eraseDiscordUser(UID, { scope: "full", via: "admin", requestedBy: "999", note: NOTE });
    expect(r.ok).toBe(false);
    const a = auditOf("DSR_ERASE_FAILED");
    expect(isSealed(a.metadata.note)).toBe(true);
    expect(a.metadata.hasNote).toBe(true);
    expect(JSON.stringify(a)).not.toContain("Петров");
    expect(openAuditMetadata("DSR_ERASE_FAILED", a.metadata).note).toBe(NOTE);
  });

  it("стар ред с открита бележка се чете непроменен", () => {
    const old = { scope: "full", via: "admin", note: "ticket #7", hasNote: true };
    expect(openAuditMetadata("DSR_ERASED", old)).toEqual(old);
  });
});
