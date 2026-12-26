// backend/src/__tests__/premiumRetention.test.js
// „Unlimited transcript retention“ е Premium функция (страницата с цените, таблото).
//
// Ревю на Кодаджията (16.12.2026): колоната `archiveRetentionDays` е с @default(30), а
// безсрочно (null) я правеха само Stripe и ръчната смяна от админ. Discord — основният
// канал от 3.3 — и агенцията я оставяха на 30, нощната метла (scheduler.js) триеше
// транскриптите 30 дни след затварянето. Съобщенията на платените сървъри остават
// (безплатната чистка не ги пипа), затова изтритите транскрипти могат да се генерират наново.
//
// Тук: (1) миграция v63 поправя вече засегнатите сървъри; (2) нощната задача
// възстановява транскриптите само на ефективно платени сървъри с безсрочен срок.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const MIG = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "prisma", "migrations");

describe("миграция v63 — платените сървъри получават безсрочни транскрипти", () => {
  const dir = readdirSync(MIG).find((d) => /_v63_/.test(d));
  const sql = dir ? readFileSync(join(MIG, dir, "migration.sql"), "utf8") : "";
  const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

  it("съществува", () => {
    expect(dir).toBeTruthy();
  });

  it("само UPDATE на срока — без DROP, без DELETE, без смяна на схемата", () => {
    expect(code).toMatch(/UPDATE\s+"servers"\s+SET\s+"archiveRetentionDays"\s*=\s*NULL/i);
    expect(code).not.toMatch(/\b(DROP|DELETE|ALTER|TRUNCATE)\b/i);
  });

  it("пипа само платените със стария срок по подразбиране (30)", () => {
    expect(code).toMatch(/"isPremium"\s*=\s*true/i);
    expect(code).toMatch(/"archiveRetentionDays"\s*=\s*30/);
  });
});

// ─── нощната задача ───────────────────────────────────────────────────────────
const findMany = vi.fn();
const findUnique = vi.fn();
const updateMany = vi.fn(async () => ({ count: 1 }));
const order = [];
const $queryRaw = vi.fn(async () => { order.push("lock"); return [{ ok: 1 }]; });
const $transaction = vi.fn(async (fn) => fn({ ticket: { findUnique: (...a) => { order.push("read"); return findUnique(...a); }, updateMany }, $queryRaw }));
vi.mock("../lib/prisma.js", () => ({ prisma: { ticket: { findMany, findUnique, updateMany }, $transaction } }));
vi.mock("../utils/archive.js", () => ({ generateHtmlTranscript: vi.fn((t) => `<html>${t.id}:${t.messages.length}</html>`) }));
vi.mock("../lib/transcriptAtRest.js", () => ({ sealTranscript: vi.fn((h) => `sealed:${h}`) }));

const { restoreLostPremiumTranscripts } = await import("../lib/transcriptRestore.js");

beforeEach(() => {
  findMany.mockReset();
  findUnique.mockReset();
  updateMany.mockClear();
  order.length = 0;
});

describe("restoreLostPremiumTranscripts", () => {
  it("търси само затворени тикети без транскрипт, със съобщения, на платен сървър с безсрочен срок", async () => {
    findMany.mockResolvedValue([]);
    await restoreLostPremiumTranscripts();
    const { where, take } = findMany.mock.calls[0][0];
    expect(where.status).toEqual({ in: ["CLOSED", "ARCHIVED"] });
    expect(where.archiveHtml).toBeNull();
    expect(where.messages).toEqual({ some: {} });
    const flat = JSON.stringify(where.server);
    expect(flat).toContain("\"archiveRetentionDays\":null");
    expect(flat).toContain("isPremium"); // effectivePremiumWhere
    expect(flat).toContain("grantPlan"); // 3.18.0 — сървър с безплатен грант
    expect(flat).not.toContain("agency");
    expect(take).toBeGreaterThan(0);
    expect(take).toBeLessThanOrEqual(500);
  });

  it("генерира транскрипта от пазените съобщения, шифрира го и пише само ако още е празен", async () => {
    findMany.mockResolvedValue([{ id: "t1" }]);
    findUnique.mockResolvedValue({ id: "t1", messages: [{ id: "m1" }, { id: "m2" }], creator: null, assignee: null, server: { name: "S" } });
    const out = await restoreLostPremiumTranscripts();
    expect(out).toEqual({ restored: 1, failed: 0 });
    expect(updateMany).toHaveBeenCalledWith({ where: { id: "t1", archiveHtml: null }, data: { archiveHtml: "sealed:<html>t1:2</html>" } });
  });

  // Ревю на Разбивача (F3): изтриване по искане (lib/dsr.js), записано между четенето и
  // записа, оставаше в стария прочит — името и текстът на изтрития човек се връщаха в
  // транскрипта. Двете взимат една и съща заключалка в базата ПРЕДИ да четат.
  it("взима общата заключалка за транскриптите преди да чете", async () => {
    findMany.mockResolvedValue([{ id: "t1" }]);
    findUnique.mockResolvedValue({ id: "t1", messages: [{ id: "m1" }], creator: null, assignee: null, server: { name: "S" } });
    await restoreLostPremiumTranscripts();
    // Две заявки на заключалката: границата на чакането (lock_timeout) и самото заключване.
    expect(order).toEqual(["lock", "lock", "read"]);
  });

  it("тикет без съобщения (изтрити междувременно) не получава празен транскрипт", async () => {
    findMany.mockResolvedValue([{ id: "t2" }]);
    findUnique.mockResolvedValue({ id: "t2", messages: [], creator: null, assignee: null, server: { name: "S" } });
    const out = await restoreLostPremiumTranscripts();
    expect(updateMany).not.toHaveBeenCalled();
    expect(out.restored).toBe(0);
  });

  it("провал на един тикет не спира останалите и не пише текста на грешката", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    findMany.mockResolvedValue([{ id: "bad" }, { id: "t3" }]);
    findUnique
      .mockRejectedValueOnce(new Error("SECRET_CONTENT in error"))
      .mockResolvedValueOnce({ id: "t3", messages: [{ id: "m" }], creator: null, assignee: null, server: { name: "S" } });
    const out = await restoreLostPremiumTranscripts();
    expect(out).toEqual({ restored: 1, failed: 1 });
    expect(JSON.stringify(log.mock.calls)).not.toContain("SECRET_CONTENT");
    log.mockRestore();
  });

  // Ревю на Разбивача (F5): неуспешният тикет остава NULL и по реда на затваряне се връщаше
  // начело всяка нощ — 200 такива спираха всичко останало.
  // Ревю на Кодаджията: еднократна грешка (изтекло чакане зад дълго изтриване) не вади
  // тикета — пропуска се едва след 3 провала в същия процес.
  it("еднократен провал се опитва пак; след 3 провала тикетът се пропуска — опашката не се запушва", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    findMany.mockResolvedValue([{ id: "stuck" }]);
    findUnique.mockRejectedValue(new Error("boom"));
    await restoreLostPremiumTranscripts();
    expect(findMany.mock.calls[0][0].where.id).toBeUndefined();
    await restoreLostPremiumTranscripts();
    await restoreLostPremiumTranscripts();
    findMany.mockResolvedValue([]);
    await restoreLostPremiumTranscripts();
    expect(findMany.mock.calls[1][0].where.id?.notIn ?? []).not.toContain("stuck");
    expect(findMany.mock.calls[3][0].where.id).toEqual({ notIn: expect.arrayContaining(["stuck"]) });
    findUnique.mockReset();
    log.mockRestore();
  });

  // Ревю на Кодаджията: без чистене при успех броячът се пълни до тавана и F5 се връща.
  it("успех нулира брояча на провалите", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    findMany.mockResolvedValue([{ id: "flaky" }]);
    findUnique.mockRejectedValueOnce(new Error("x")).mockRejectedValueOnce(new Error("x"))
      .mockResolvedValueOnce({ id: "flaky", messages: [{ id: "m" }], creator: null, assignee: null, server: { name: "S" } })
      .mockRejectedValueOnce(new Error("x")).mockRejectedValueOnce(new Error("x"));
    for (let i = 0; i < 5; i++) await restoreLostPremiumTranscripts();
    findMany.mockResolvedValue([]);
    findMany.mockClear();
    await restoreLostPremiumTranscripts();
    expect(findMany.mock.calls[0][0].where.id?.notIn ?? []).not.toContain("flaky");
    findUnique.mockReset();
    log.mockRestore();
  });
});

describe("задачата е закачена в планировчика", () => {
  it("scheduler.js я пуска всяка нощ", () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "..", "services", "scheduler.js"), "utf8");
    expect(src).toMatch(/import \{ restoreLostPremiumTranscripts \} from "\.\.\/lib\/transcriptRestore\.js"/);
    expect(src).toMatch(/job\("premium-transcript-restore"/);
  });
});
