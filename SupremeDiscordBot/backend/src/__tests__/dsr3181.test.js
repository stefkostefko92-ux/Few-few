// backend/src/__tests__/dsr3181.test.js
// 3.18.1 — находки от ревюто на отговорите за прегледа в Discord (Кодаджията K1, K2; Разбивача R1–R3),
// потвърдени кръстосано. Писани ПРЕДИ кода.
//
//   С1 (K2/R1) — `/privacy delete` казва „deletes your sessions“, а трие само OAuth токените (`sessions`).
//        Бисквитните сесии за таблото (`express_sessions`, `sess->>'userId'`) оставаха: човекът
//        оставаше влязъл на другите устройства до 7 дни. Стъпката трябва да ги трие в транзакцията.
//   С2 (K1/R2) — транскриптите се регенерираха само за тикети, които човекът е отворил или в които е
//        писал. Тикет, на който е бил само назначен, пазеше името му в „Handled by“.
//   С3 (R3) — `audit_logs.actorTag` пазеше потребителското име в Discord на проверяващия кандидатури
//        (routes/bot.js → reviewerTag). Текстовете казват, че в одита остава само числото.
//        writeAudit не пише човешко име, когато има ID; изтриването зачиства старите редове;
//        миграция v68 чисти записаното преди 3.18.1.
import { describe, it, expect, vi, beforeEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createPrismaMock } from "./testUtils/prismaMock.js";

const prismaMock = createPrismaMock();
vi.mock("../lib/prisma.js", () => ({ prisma: prismaMock }));
vi.mock("../services/botNotifier.js", () => ({ notifyBot: vi.fn(), reconcileWhitelabel: vi.fn(), dmUser: vi.fn() }));

const { eraseDiscordUser } = await import("../lib/dsr.js");
const { writeAudit } = await import("../lib/auditLog.js");

const UID = "123456789012345678";
const USER = { id: UID, username: "stefan", discriminator: "0", globalRole: "USER" };

beforeEach(() => {
  vi.clearAllMocks();
  prismaMock.user.findUnique.mockResolvedValue({ ...USER });
  prismaMock.server.count.mockResolvedValue(0);
  prismaMock.server.findMany.mockResolvedValue([]);
  prismaMock.ticketMessage.findMany.mockResolvedValue([]);
  prismaMock.ticket.findMany.mockResolvedValue([]);
  prismaMock.shopPurchase.findMany.mockResolvedValue([]);
  prismaMock.giveaway.findMany.mockResolvedValue([]);
  prismaMock.server.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.auditLog.updateMany.mockResolvedValue({ count: 0 });
  prismaMock.auditLog.create.mockResolvedValue({});
  prismaMock.$executeRaw.mockResolvedValue(0);
  prismaMock.$transaction.mockImplementation(async (arg) => (typeof arg === "function" ? arg(prismaMock) : Promise.all(arg)));
});

/** Извикванията на $executeRaw като SQL текст (шаблонът, без стойностите) + стойностите. */
const rawCalls = () => prismaMock.$executeRaw.mock.calls.map(([strings, ...values]) => ({
  sql: Array.isArray(strings) ? strings.join("?") : String(strings),
  values,
}));

describe("С1 — /privacy delete трие и бисквитните сесии за таблото", () => {
  it.each(["identity", "full"])("обхват %s: DELETE FROM express_sessions по sess->>'userId' = uid", async (scope) => {
    const r = await eraseDiscordUser(UID, { scope, via: "bot", requestedBy: UID });
    expect(r.ok).toBe(true);
    const del = rawCalls().filter((c) => /DELETE FROM express_sessions WHERE sess->>'userId' = \?/.test(c.sql));
    expect(del, "няма изтриване на express_sessions").toHaveLength(1);
    expect(del[0].values).toEqual([UID]);
    expect(r.counts).toHaveProperty("webSessions");
  });

  it("стъпката е вътре в транзакцията: провалът ѝ връща всичко назад (ERASE_FAILED, одит със стъпката)", async () => {
    prismaMock.$executeRaw.mockImplementation(async (strings) => {
      if (Array.isArray(strings) && strings.join("?").includes("express_sessions")) throw Object.assign(new Error("boom"), { code: "P2010" });
      return 0;
    });
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "bot", requestedBy: UID });
    expect(r).toMatchObject({ ok: false, code: "ERASE_FAILED" });
    const failed = prismaMock.auditLog.create.mock.calls.map((c) => c[0].data).find((d) => d.action === "DSR_ERASE_FAILED");
    expect(failed.metadata.step).toBe("webSessions");
  });
});

describe("С2 — транскриптите на тикетите, на които човекът е бил назначен, се регенерират", () => {
  it("търси и по assigneeId (само с транскрипт)", async () => {
    await eraseDiscordUser(UID, { scope: "identity", via: "bot", requestedBy: UID });
    const wheres = prismaMock.ticket.findMany.mock.calls.map((c) => c[0]?.where);
    expect(wheres).toContainEqual({ assigneeId: UID, archiveHtml: { not: null } });
  });

  it("назначен, но мълчал човек: тикетът му влиза в регенерирането", async () => {
    prismaMock.ticket.findMany.mockImplementation(async ({ where }) => (where?.assigneeId === UID ? [{ id: "t-assigned" }] : []));
    prismaMock.ticket.findUnique.mockResolvedValue(null); // тикетът е изчезнал — важно е само, че е потърсен
    await eraseDiscordUser(UID, { scope: "identity", via: "bot", requestedBy: UID });
    const looked = prismaMock.ticket.findUnique.mock.calls.map((c) => c[0]?.where?.id);
    expect(looked).toContain("t-assigned");
  });
});

describe("С3 — одитът не пази Discord потребителски имена", () => {
  it("изтриването зачиства actorTag на редовете, където човекът е актьор", async () => {
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "bot", requestedBy: UID });
    const calls = prismaMock.auditLog.updateMany.mock.calls.map((c) => c[0]);
    expect(calls).toContainEqual({ where: { actorId: UID, actorTag: { not: null } }, data: { actorTag: null } });
    expect(r.counts).toHaveProperty("auditActorTags");
  });

  it("writeAudit: познат актьор + човешко име → actorTag null (името не се записва)", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ id: UID });
    await writeAudit({ actorId: UID, actorTag: "stefan", action: "APPLICATION_APPROVED", serverId: "s" });
    const data = prismaMock.auditLog.create.mock.calls.at(-1)[0].data;
    expect(data.actorId).toBe(UID);
    expect(data.actorTag).toBeNull();
  });

  it("writeAudit: непознат актьор + човешко име → discord:<id>, не името", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await writeAudit({ actorId: UID, actorTag: "stefan", action: "APPLICATION_DENIED", serverId: "s" });
    const data = prismaMock.auditLog.create.mock.calls.at(-1)[0].data;
    expect(data.actorId).toBeNull();
    expect(data.actorTag).toBe(`discord:${UID}`);
  });

  it("writeAudit: системните етикети (BOT, SYSTEM, STRIPE …) остават", async () => {
    prismaMock.user.findUnique.mockResolvedValue(null);
    await writeAudit({ actorId: "999", actorTag: "BOT", action: "APPLICATION_APPROVED" });
    expect(prismaMock.auditLog.create.mock.calls.at(-1)[0].data.actorTag).toBe("BOT");
    await writeAudit({ actorTag: "SYSTEM_DUNNING_JOB", action: "X" });
    expect(prismaMock.auditLog.create.mock.calls.at(-1)[0].data.actorTag).toBe("SYSTEM_DUNNING_JOB");
  });

  // 3.18.1, трето ревю: човешко име БЕЗ ID (ботът подава reviewerTag, ако някога липсва reviewerId)
  // се пазеше открито. Същото правило като v68, стъпка 3. Писан ПРЕДИ кода.
  it("writeAudit: човешко име без ID → discord:unknown; discord:<id> и системните остават", async () => {
    await writeAudit({ actorTag: "stefan", action: "APPLICATION_APPROVED", serverId: "s" });
    expect(prismaMock.auditLog.create.mock.calls.at(-1)[0].data.actorTag).toBe("discord:unknown");
    await writeAudit({ actorTag: `discord:${UID}`, action: "APPLICATION_APPROVED", serverId: "s" });
    expect(prismaMock.auditLog.create.mock.calls.at(-1)[0].data.actorTag).toBe(`discord:${UID}`);
    await writeAudit({ actorTag: "BOT", action: "APPLICATION_APPROVED", serverId: "s" });
    expect(prismaMock.auditLog.create.mock.calls.at(-1)[0].data.actorTag).toBe("BOT");
  });
});

describe("С3 — миграция v68 чисти имената, записани преди 3.18.1", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const dir = join(here, "..", "..", "prisma", "migrations");
  const v68 = readdirSync(dir).find((d) => /_v68_/.test(d));

  it("v68 съществува (v69 и следващите са само след нея)", () => {
    expect(v68, "няма миграция v68").toBeTruthy();
    const all = readdirSync(dir).filter((d) => /^\d{14}_/.test(d)).sort();
    expect(all.indexOf(v68)).toBeGreaterThan(-1);
    expect(all.slice(all.indexOf(v68) + 1).every((d) => d > v68)).toBe(true);
  });

  it("само данни: без ALTER/DROP/CREATE; зачиства actorTag и при познат, и при непознат актьор", () => {
    const sql = readFileSync(join(dir, v68, "migration.sql"), "utf8");
    const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    expect(code).not.toMatch(/\b(ALTER|DROP|CREATE)\b/i);
    // познат актьор: името отпада
    expect(code).toMatch(/UPDATE "audit_logs"\s+SET "actorTag" = NULL\s+WHERE "actorId" IS NOT NULL/);
    // непознат проверяващ: ID-то от кандидатурата, иначе discord:unknown
    expect(code).toMatch(/'discord:' \|\| ap\."reviewerId"/);
    expect(code).toMatch(/SET "actorTag" = 'discord:unknown'/);
    // системните етикети и вече записаните discord:<id> не се пипат
    expect(code).toMatch(/!~ '\^\[A-Z\]\[A-Z0-9_\]\*\$'/);
    expect(code).toMatch(/NOT LIKE 'discord:%'/);
  });

  // 3.18.1, трето ревю (Кодаджията K2, Разбивача R2): преди 3.18.1 админ конзолата пишеше
  // потребителски имена и в metadata на одита (grantedBy … sentBy, USER_DELETED.username), и в
  // описанията на ръчните плащания. v68 чистеше само actorTag. Поведението се доказва срещу ЖИВ
  // Postgres в integration/v68.integration.test.js; тук — че всеки ключ и описанието са покрити.
  it("чисти и имената в metadata (всички *By ключове, USER_DELETED.username) и в payment_logs.description", () => {
    const sql = readFileSync(join(dir, v68, "migration.sql"), "utf8");
    const code = sql.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");
    for (const k of ["grantedBy", "changedBy", "deletedBy", "purgedBy", "resetBy", "sentBy"]) expect(code).toContain(`'${k}'`);
    expect(code).toMatch(/"action" = 'USER_DELETED'/);
    expect(code).toMatch(/UPDATE "payment_logs"/);
    expect(code).toMatch(/'manual_grant'/);
  });
});

describe("С3 — изтриването на потребител от админ конзолата не пише имена в одита", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(join(here, "..", "routes", "admin.js"), "utf8");
  const block = src.slice(src.indexOf('action: "USER_DELETED"') - 200, src.indexOf('action: "USER_DELETED"') + 300);
  it("USER_DELETED: без actorTag с името на админа и без username в metadata", () => {
    expect(block).toContain('action: "USER_DELETED"');
    expect(block).not.toMatch(/actorTag: req\.user\.username/);
    expect(block).not.toMatch(/username: user\.username/);
    expect(block).not.toMatch(/deletedBy: req\.user\.username/);
  });
});

describe("С3 — одитът на админ конзолата пази актьора по ID, не по име", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  it("в routes/ няма metadata с req.user.username (changedBy, deletedBy, purgedBy, sentBy …)", () => {
    const dir = join(here, "..", "routes");
    const hits = readdirSync(dir).filter((f) => f.endsWith(".js")).flatMap((f) =>
      readFileSync(join(dir, f), "utf8").split("\n").map((l, i) => ({ f, i: i + 1, l }))
        .filter(({ l }) => /metadata:\s*\{[^}]*req\.user\.username/.test(l)));
    expect(hits.map((h) => `${h.f}:${h.i}`)).toEqual([]);
  });

  it("и в многоредовите metadata (grantedBy, changedBy, deletedBy, resetBy) и в описанията на плащанията", () => {
    const src = readFileSync(join(here, "..", "routes", "admin.js"), "utf8");
    expect(src).not.toMatch(/^\s+\w+By: req\.user\.username,?$/m);
    expect(src).not.toMatch(/(?:granted|set) by \$\{req\.user\.username\}/);
  });
});
