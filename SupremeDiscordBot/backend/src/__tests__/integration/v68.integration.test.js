// backend/src/__tests__/integration/v68.integration.test.js
// v68: еднократно чистене на Discord потребителските имена в одита и в описанията на ръчните
// плащания — срещу ЖИВ Postgres. `migrate deploy` (setup.js) вече е приложил v68 върху празни таблици;
// тук се пуска СЪЩИЯТ SQL файл върху редове във формата, който кодът преди 3.18.1 записваше.
// Писан ПРЕДИ разширението на v68 (трето ревю: Кодаджията K2, Разбивача R2).
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

const DIR = fileURLToPath(new URL("../../../prisma/migrations/", import.meta.url));
const V68 = readdirSync(DIR).find((d) => /_v68_/.test(d));
const SQL = readFileSync(`${DIR}${V68}/migration.sql`, "utf8");
const STATEMENTS = SQL.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n")
  .split(";").map((s) => s.trim()).filter((s) => s && !/^(BEGIN|COMMIT)$/i.test(s));
async function applyV68() { for (const s of STATEMENTS) await prisma.$executeRawUnsafe(s); }

const ADMIN = "100000000000000001";
const REVIEWER = "300000000000000003"; // проверяващ без акаунт в таблото
const APPLICANT = "400000000000000004";
let serverId;

const audit = (id, data) => prisma.auditLog.create({ data: { id, ...data } });
const row = (id) => prisma.auditLog.findUnique({ where: { id } });
const pay = (id, description, status = "manual_grant") => prisma.paymentLog.create({ data: { id, serverId, amount: 0, currency: "usd", status, description } });
const desc = async (id) => (await prisma.paymentLog.findUnique({ where: { id } })).description;

beforeEach(async () => {
  await resetDb();
  serverId = (await makeServer()).id;
  await makeUser(ADMIN);
  await makeUser(APPLICANT);
  const form = await prisma.form.create({ data: { serverId, name: "Кандидатура", isApplication: true } });
  const app = await prisma.application.create({ data: { id: "app_1", serverId, formId: form.id, userId: APPLICANT, answers: {}, status: "APPROVED", reviewerId: REVIEWER } });

  // actorTag
  await audit("t_known", { actorId: ADMIN, actorTag: "stefan", action: "APPLICATION_APPROVED", serverId });
  await audit("t_known_sys", { actorId: ADMIN, actorTag: "SYSTEM", action: "X", serverId });
  await audit("t_rev", { actorId: null, actorTag: "alice", action: "APPLICATION_APPROVED", targetId: app.id, serverId });
  await audit("t_unknown", { actorId: null, actorTag: "bob", action: "TICKET_CLOSED", serverId });
  await audit("t_discord", { actorId: null, actorTag: `discord:${REVIEWER}`, action: "APPLICATION_DENIED", serverId });
  await audit("t_stripe", { actorId: null, actorTag: "STRIPE", action: "PREMIUM_REVOKED_REFUND", serverId });

  // metadata — точно ключовете, които admin.js пишеше преди 3.18.1
  await audit("m_grant", { actorId: ADMIN, action: "PREMIUM_GRANTED_MANUAL", serverId, metadata: { reason: "promo", grantedBy: "stefan" } });
  await audit("m_revoke", { actorId: ADMIN, action: "PREMIUM_REVOKED_MANUAL", serverId, metadata: { reason: null, grantedBy: "stefan", grantCleared: true } });
  await audit("m_plan", { actorId: ADMIN, action: "PLAN_CHANGED_MANUAL", serverId, metadata: { from: "free", to: "premium", changedBy: "stefan" } });
  await audit("m_edit", { actorId: ADMIN, action: "SERVER_EDITED_ADMIN", serverId, metadata: { changedBy: "stefan", fields: ["name"] } });
  await audit("m_sdel", { actorId: ADMIN, action: "SERVER_DELETED", metadata: { name: "Сървър", deletedBy: "stefan" } });
  await audit("m_udel", { actorId: ADMIN, action: "USER_DELETED", targetId: "500000000000000005", metadata: { username: "victim", deletedBy: "stefan" } });
  await audit("m_pdel", { actorId: ADMIN, action: "PAYMENT_LOG_DELETED", metadata: { amount: 500, status: "paid", deletedBy: "stefan" } });
  await audit("m_purge", { actorId: ADMIN, action: "AUDIT_LOG_PURGE", metadata: { deleted: 3, olderThanDays: 30, purgedBy: "stefan" } });
  await audit("m_reset", { actorId: ADMIN, action: "SERVER_RESET", serverId, metadata: { resetBy: "stefan", what: "all" } });
  await audit("m_bcast", { actorId: ADMIN, action: "ADMIN_BROADCAST", metadata: { title: "Т", message: "съобщение", sentBy: "stefan" } });
  // не се пипат: друго действие със същия ключ, не-обект, NULL
  await audit("m_otheraction", { actorId: ADMIN, action: "TICKET_DELETED", serverId, metadata: { deletedBy: ADMIN } });
  await audit("m_array", { actorId: ADMIN, action: "SERVER_RESET", serverId, metadata: ["resetBy"] });
  await audit("m_null", { actorId: ADMIN, action: "SERVER_RESET", serverId });

  // Проверка на поправката (Разбивача RR3): известието за адрес извън allowlist-а пазеше целия адрес.
  await audit("ip_q", { actorId: ADMIN, actorTag: null, action: "SECURITY_ADMIN_IP_DENIED", targetId: "admin", metadata: { ip: "198.51.100.7", path: "/api/admin/users?query=victim#x" } });
  await audit("ip_frag", { actorId: null, actorTag: "SYSTEM", action: "SECURITY_ADMIN_IP_DENIED", targetId: "admin", metadata: { ip: "198.51.100.8", path: "/api/admin/stats#top" } });
  await audit("ip_clean", { actorId: ADMIN, actorTag: null, action: "SECURITY_ADMIN_IP_DENIED", targetId: "admin", metadata: { ip: "198.51.100.9", path: "/api/admin/users" } });

  // payment_logs — точно форматите от admin.js преди 3.18.1
  await pay("p_grant_reason", "Manually granted by stefan — promo for a friend");
  await pay("p_grant", "Manually granted by stefan");
  await pay("p_plan_reason", 'Plan "premium" manually set by stefan — reason — with dash');
  await pay("p_plan", 'Plan "whitelabel" manually set by stefan');
  await pay("p_new", "Manually granted by an admin — x");
  await pay("p_legacy_space", "Manually granted by old name");
  await pay("p_paid", "Manually granted by stefan", "paid"); // друг статус — не е от admin.js
  await pay("p_sub", "Premium subscription");
});
afterAll(() => prisma.$disconnect());

describe("v68: имена в одита и в ръчните плащания", () => {
  it("actorTag: познат актьор → NULL; непознат проверяващ → discord:<id>; остатъкът → discord:unknown; системните и discord: остават", async () => {
    await applyV68();
    expect(await row("t_known")).toMatchObject({ actorId: ADMIN, actorTag: null });
    expect((await row("t_known_sys")).actorTag).toBe("SYSTEM");
    expect((await row("t_rev")).actorTag).toBe(`discord:${REVIEWER}`);
    expect((await row("t_unknown")).actorTag).toBe("discord:unknown");
    expect((await row("t_discord")).actorTag).toBe(`discord:${REVIEWER}`);
    expect((await row("t_stripe")).actorTag).toBe("STRIPE");
  });

  it("metadata: *By ключовете и USER_DELETED.username отпадат, другото остава", async () => {
    await applyV68();
    const m = async (id) => (await row(id)).metadata;
    expect(await m("m_grant")).toEqual({ reason: "promo" });
    expect(await m("m_revoke")).toEqual({ reason: null, grantCleared: true });
    expect(await m("m_plan")).toEqual({ from: "free", to: "premium" });
    expect(await m("m_edit")).toEqual({ fields: ["name"] });
    expect(await m("m_sdel")).toEqual({ name: "Сървър" });
    expect(await m("m_udel")).toEqual({});
    expect(await m("m_pdel")).toEqual({ amount: 500, status: "paid" });
    expect(await m("m_purge")).toEqual({ deleted: 3, olderThanDays: 30 });
    expect(await m("m_reset")).toEqual({ what: "all" });
    expect(await m("m_bcast")).toEqual({ title: "Т", message: "съобщение" });
    expect(await m("m_otheraction")).toEqual({ deletedBy: ADMIN });
    expect(await m("m_array")).toEqual(["resetBy"]);
    expect(await m("m_null")).toBeNull();
    const [{ n }] = await prisma.$queryRawUnsafe(`SELECT count(*)::int AS n FROM audit_logs WHERE metadata::text LIKE '%stefan%' OR metadata::text LIKE '%victim%' OR "actorTag" IN ('stefan','alice','bob')`);
    expect(n).toBe(0);
  });

  it("SECURITY_ADMIN_IP_DENIED: path без query и фрагмент; IP-то остава", async () => {
    await applyV68();
    expect((await row("ip_q")).metadata).toEqual({ ip: "198.51.100.7", path: "/api/admin/users" });
    expect((await row("ip_frag")).metadata).toEqual({ ip: "198.51.100.8", path: "/api/admin/stats" });
    expect((await row("ip_clean")).metadata).toEqual({ ip: "198.51.100.9", path: "/api/admin/users" });
  });

  it("payment_logs: името на админа → „an admin“, причината след „ — “ остава", async () => {
    await applyV68();
    expect(await desc("p_grant_reason")).toBe("Manually granted by an admin — promo for a friend");
    expect(await desc("p_grant")).toBe("Manually granted by an admin");
    expect(await desc("p_plan_reason")).toBe('Plan "premium" manually set by an admin — reason — with dash');
    expect(await desc("p_plan")).toBe('Plan "whitelabel" manually set by an admin');
    expect(await desc("p_new")).toBe("Manually granted by an admin — x");
    expect(await desc("p_legacy_space")).toBe("Manually granted by an admin");
    expect(await desc("p_paid")).toBe("Manually granted by stefan");
    expect(await desc("p_sub")).toBe("Premium subscription");
  });

  it("идемпотентна: втори пуск не променя нищо", async () => {
    await applyV68();
    const a1 = await prisma.auditLog.findMany({ orderBy: { id: "asc" } });
    const p1 = await prisma.paymentLog.findMany({ orderBy: { id: "asc" } });
    await applyV68();
    expect(await prisma.auditLog.findMany({ orderBy: { id: "asc" } })).toEqual(a1);
    expect(await prisma.paymentLog.findMany({ orderBy: { id: "asc" } })).toEqual(p1);
  });
});
