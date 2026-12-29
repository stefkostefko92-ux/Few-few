// backend/src/__tests__/integration/dsrErase.integration.test.js
// Изтриването на лични данни (чл. 17 GDPR) срещу ЖИВ Postgres.
//
// ЗАЩО е тук, а не при моковете (червен екип + ревю, 13.11.2026): всяка стъпка в
// транзакцията на `eraseDiscordUser` беше обвита в `.catch`. Мокът не знае, че в
// Postgres една грешка прекъсва ЦЯЛАТА транзакция и че COMMIT на прекъсната
// транзакция е тих ROLLBACK. Резултатът беше одит „DSR_ERASED“ при нула изтрити
// реда. Първият тест показва самото свойство на базата; останалите — че
// изтриването минава по ИСТИНСКАТА схема (всяка заявка е валиден SQL) и че е
// всичко или нищо.
import { describe, it, expect, beforeEach, afterAll } from "vitest";
import { prisma, resetDb, makeServer, makeUser } from "./db.js";

const { eraseDiscordUser } = await import("../../lib/dsr.js");

const UID = "123456789012345678";
const OTHER = "223456789012345678";
let serverId;

beforeEach(async () => {
  await resetDb();
  const s = await makeServer();
  serverId = s.id;
  await makeUser(UID);
  await makeUser(OTHER);
});

afterAll(async () => { await prisma.$disconnect(); });

async function seed() {
  await prisma.user.update({ where: { id: UID }, data: { username: "stefan", avatar: "abc", email: "s@example.com" } });
  const ticket = await prisma.ticket.create({ data: { serverId, creatorId: UID, channelId: "900000000000000001", status: "CLOSED" } });
  await prisma.ticketMessage.create({ data: { ticketId: ticket.id, authorId: UID, authorTag: "stefan", content: "личен текст" } });
  const giveaway = await prisma.giveaway.create({
    data: { serverId, channelId: "900000000000000002", prize: "Награда", winnerCount: 1, endsAt: new Date(), endedAt: new Date(), creatorId: OTHER, winnerIds: [OTHER, UID] },
  });
  await prisma.giveawayEntry.create({ data: { giveawayId: giveaway.id, userId: UID } });
  await prisma.memberRoleSnapshot.create({ data: { serverId, userId: UID, roleIds: ["900000000000000003"] } });
  await prisma.server.update({ where: { id: serverId }, data: { roundRobinStaffIds: [OTHER, UID] } });
  return { ticket, giveaway };
}

describe("свойството на базата, заради което грешката не бива да се гълта", () => {
  it("погълната грешка в транзакция → COMMIT е тих ROLLBACK: нищо не се записва и никой не научава", async () => {
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: UID }, data: { username: "променен" } });
      await tx.$executeRawUnsafe("SELECT 1 FROM no_such_table").catch(() => {}); // „безопасно“ погълната
      await tx.user.update({ where: { id: OTHER }, data: { username: "също" } }).catch(() => {});
    }).catch(() => {});
    const u = await prisma.user.findUnique({ where: { id: UID } });
    expect(u.username, "първата промяна НЕ е оцеляла — транзакцията е върната").toBe(UID);
  });
});

describe("eraseDiscordUser по истинската схема", () => {
  it("минава докрай: профилът е анонимизиран, участията и снимките ги няма, победителите са без него", async () => {
    const { giveaway } = await seed();
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "dashboard", requestedBy: UID });
    expect(r.ok, JSON.stringify(r)).toBe(true);

    const u = await prisma.user.findUnique({ where: { id: UID } });
    expect(u.username).not.toBe("stefan");
    expect(u.avatar).toBeNull();
    expect(u.email).toBeNull();
    expect(await prisma.giveawayEntry.count({ where: { userId: UID } })).toBe(0);
    expect(await prisma.memberRoleSnapshot.count({ where: { userId: UID } })).toBe(0);
    expect((await prisma.giveaway.findUnique({ where: { id: giveaway.id } })).winnerIds).toEqual([OTHER]);
    // PR1 (финално ревю): и от списъка за round-robin, чуждите ID-та остават.
    expect((await prisma.server.findUnique({ where: { id: serverId } })).roundRobinStaffIds).toEqual([OTHER]);
    const msg = await prisma.ticketMessage.findFirst({ where: { authorId: UID } });
    expect(msg.authorTag).not.toBe("stefan");
    expect(msg.content, "обхват identity пази текста — той е запис на оператора").toBe("личен текст");

    const audit = await prisma.auditLog.findFirst({ where: { targetId: UID }, orderBy: { createdAt: "desc" } });
    expect(audit.action).toBe("DSR_ERASED");
  });

  it("обхват full трие и текста на съобщенията", async () => {
    await seed();
    const r = await eraseDiscordUser(UID, { scope: "full", via: "admin", requestedBy: OTHER });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const msg = await prisma.ticketMessage.findFirst({ where: { authorId: UID } });
    expect(msg.content).not.toBe("личен текст");
  });

  // 3.25.1 (ТС1.1/ТС1.2): активният абонамент не отлага изтриването; остава само записът му.
  it("платен сървър: самоличността се трие веднага, записът за абонамента оцелява, токенът — не", async () => {
    await seed();
    const paid = { isPremium: true, plan: "whitelabel", planSource: "discord", discordEntitlementId: "900000000000000077" };
    await prisma.server.update({ where: { id: serverId }, data: { ...paid, ownerId: UID, customBotToken: "sealed", customBotName: "Моят бот" } });
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "bot", requestedBy: UID });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.subscriptions).toEqual({ servers: 1 });
    expect(await prisma.server.findUnique({ where: { id: serverId } })).toMatchObject({ ...paid, ownerId: UID, customBotToken: null, customBotName: null });
    expect((await prisma.user.findUnique({ where: { id: UID } })).email).toBeNull();
    const audit = await prisma.auditLog.findFirst({ where: { targetId: UID, action: "DSR_ERASED" } });
    expect(audit.metadata.activeSubscriptions).toBe(1);
  });

  it("стар Stripe абонамент: брои се, записът му оцелява; сървър с безплатен план не се брои", async () => {
    await seed();
    const paid = { isPremium: true, plan: "premium", planSource: null, stripeSubscriptionId: "sub_dsr_3251" };
    await prisma.server.update({ where: { id: serverId }, data: { ...paid, ownerId: UID } });
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "dashboard", requestedBy: UID });
    expect(r.subscriptions).toEqual({ servers: 1 });
    expect(await prisma.server.findUnique({ where: { id: serverId } })).toMatchObject({ ...paid, ownerId: UID });
    await prisma.server.update({ where: { id: serverId }, data: { isPremium: false, plan: "free", stripeSubscriptionId: null } });
    expect((await eraseDiscordUser(UID, { via: "dashboard", requestedBy: UID })).subscriptions).toEqual({ servers: 0 });
  });

  it("чуждите данни не се пипат", async () => {
    await seed();
    await prisma.user.update({ where: { id: OTHER }, data: { username: "друг", email: "o@example.com" } });
    await eraseDiscordUser(UID, { scope: "full", via: "admin", requestedBy: OTHER });
    const o = await prisma.user.findUnique({ where: { id: OTHER } });
    expect(o.username).toBe("друг");
    expect(o.email).toBe("o@example.com");
  });
});

// 3.18.1 (С1, С3) срещу ЖИВА база: заявките са валиден SQL по истинската схема (express_sessions е
// `json`, не `jsonb`; `sess->>'userId'` трябва да работи и там), а стъпките са вътре в транзакцията.
describe("3.18.1 — входът в таблото и името в одита", () => {
  async function sessionsOf(uid) {
    const [{ n }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM express_sessions WHERE sess->>'userId' = ${uid}`;
    return n;
  }
  async function addSession(sid, uid) {
    await prisma.$executeRaw`INSERT INTO express_sessions (sid, sess, expire) VALUES (${sid}, ${JSON.stringify({ cookie: {}, userId: uid })}::json, now() + interval '1 day')`;
  }

  it("identity: бисквитните сесии на човека изчезват, чуждите остават", async () => {
    await seed();
    await addSession("sid_a", UID);
    await addSession("sid_b", UID);
    await addSession("sid_other", OTHER);
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "dashboard", requestedBy: UID });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await sessionsOf(UID)).toBe(0);
    expect(await sessionsOf(OTHER)).toBe(1);
    expect(r.counts.webSessions).toBe(2);
  });

  it("одитът: името на човека като актьор отпада, ID-то и чуждите редове остават", async () => {
    await seed();
    await prisma.auditLog.create({ data: { id: "al_mine", actorId: UID, actorTag: "stefan", action: "APPLICATION_APPROVED", serverId } });
    await prisma.auditLog.create({ data: { id: "al_sys", actorId: UID, actorTag: "BOT", action: "APPLICATION_DENIED", serverId } });
    await prisma.auditLog.create({ data: { id: "al_other", actorId: OTHER, actorTag: "друг", action: "APPLICATION_APPROVED", serverId } });
    const r = await eraseDiscordUser(UID, { scope: "identity", via: "dashboard", requestedBy: UID });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const row = (id) => prisma.auditLog.findUnique({ where: { id } });
    expect(await row("al_mine")).toMatchObject({ actorId: UID, actorTag: null });
    // и системен етикет на ред на човека се чисти — стъпката маха всеки етикет до известното ID
    expect((await row("al_sys")).actorId).toBe(UID);
    expect(await row("al_other")).toMatchObject({ actorId: OTHER, actorTag: "друг" });
  });
});
