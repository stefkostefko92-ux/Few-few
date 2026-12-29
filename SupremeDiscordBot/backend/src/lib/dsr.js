// backend/src/lib/dsr.js
// Заявки на субекти на данни (DSR) по Discord ID — ЕДНО определение за
// „какво пазим за този човек“ и „как го изтриваме“.
//
// Защо съществува (Discord Developer Terms §5(b), сверено 13.09.2026): „you will
// promptly delete the API Data when … the applicable user requests you delete
// it“ и „You will give users an easily accessible way to ask for their API Data
// to be modified and deleted“. Досега това го можеше само влязъл в таблото
// потребител (routes/gdpr.js). Огромната част от хората, чиито данни пазим
// (създатели на тикети, кандидати, членове със снимки на роли), НИКОГА не влизат
// в таблото — за тях път нямаше. Сега има два: `/privacy delete` в Discord
// (самообслужване) и админ конзолата (обработка на заявка, дошла по друг канал).
//
// Два обхвата:
//   identity — анонимизира ИДЕНТИФИКАТОРИТЕ (профил, подпис на съобщенията, името на
//              актьора в одита), трие сесиите (OAuth и бисквитните за таблото), снимките
//              на роли, опитите за верификация и членството, отменя API ключовете.
//              Съдържанието на тикетите остава: то е запис на сървърния
//              оператор (контролър по чл. 28), а ние сме обработващ.
//   full     — и съдържанието на съобщенията/отговорите в кандидатури се
//              заменя с „[erased]“: вторият бутон на /privacy delete и админ
//              конзолата. Операторът губи текста.
//
// Никога не хвърля заради липсващ модел (Promise.resolve().then), за да не може
// едно ново поле да счупи правото на изтриване (урок от routes/gdpr.js).

import { gameEraseSteps } from "./game/privacy.js";
import { prisma } from "./prisma.js";
import { clearExpiredBlocks } from "./blacklist.js";
import { writeAudit } from "./auditLog.js";
import { generateHtmlTranscript } from "../utils/archive.js";
import { sealTranscript, RETENTION_MARKER_PREFIX } from "./transcriptAtRest.js";
import { openTicket } from "./textAtRest.js";
import { TRANSCRIPT_INCLUDE } from "./transcriptInclude.js";
import { lockTranscripts, withTranscriptLock, TX_TIMEOUT_MS } from "./transcriptLock.js";
import { notifyBot, reconcileWhitelabel } from "../services/botNotifier.js";

export const STAFF_ROLES = ["MAIN_OWNER", "SUPER_USER", "SUPPORT_STAFF"];
const ERASED = "[erased]";
const label = (id) => `[deleted-user-${String(id).slice(-6)}]`;

const safeCount = (fn) => Promise.resolve().then(fn).catch(() => 0);

/** Какво пазим за този Discord ID — само бройки, без съдържание. */
export async function summarizeDiscordUser(userId) {
  const uid = String(userId);
  const [user, tickets, messages, applications, roleSnapshots, verificationAttempts, memberships, sessions, apiKeys, auditRows, ownedServers, gameProfiles, companions, purchases, questContributions, triviaAnswers, roundRobinLists, tempRoles, pollVotes, giveawayEntries, formCooldowns] =
    await Promise.all([
      prisma.user.findUnique({ where: { id: uid }, select: { id: true, username: true, globalRole: true, isBlacklisted: true, createdAt: true, email: true, mfaEnabledAt: true } }).catch(() => null),
      safeCount(() => prisma.ticket.count({ where: { creatorId: uid } })),
      safeCount(() => prisma.ticketMessage.count({ where: { authorId: uid } })),
      safeCount(() => prisma.application.count({ where: { userId: uid } })),
      safeCount(() => prisma.memberRoleSnapshot.count({ where: { userId: uid } })),
      safeCount(() => prisma.verificationAttempt.count({ where: { userId: uid } })),
      safeCount(() => prisma.serverMember.count({ where: { userId: uid } })),
      safeCount(() => prisma.session.count({ where: { userId: uid } })),
      safeCount(() => prisma.apiKey.count({ where: { userId: uid, revokedAt: null } })),
      safeCount(() => prisma.auditLog.count({ where: { OR: [{ actorId: uid }, { targetId: uid }] } })),
      safeCount(() => prisma.server.count({ where: { ownerId: uid } })),
      // v50 — Server Season
      safeCount(() => prisma.memberProgress.count({ where: { userId: uid } })),
      safeCount(() => prisma.memberCompanion.count({ where: { userId: uid } })),
      safeCount(() => prisma.shopPurchase.count({ where: { userId: uid } })),
      safeCount(() => prisma.questContribution.count({ where: { userId: uid } })),
      safeCount(() => prisma.triviaAnswer.count({ where: { userId: uid } })),
      // v64 — списъкът за разпределяне по ред (LG1, финално ревю на 3.17.0): трие се при
      // /privacy delete, затова се и показва.
      safeCount(() => prisma.server.count({ where: { roundRobinStaffIds: { has: uid } } })),
      safeCount(() => prisma.tempRole.count({ where: { userId: uid } })), // v72 (3.20.0)
      // 3.25.1 (ТС2.1): гласове в анкети, участия в томболи, броячи „колко пъти е пратил формата“ — трият се, значи и се показват.
      safeCount(() => prisma.pollVote.count({ where: { userId: uid } })),
      safeCount(() => prisma.giveawayEntry.count({ where: { userId: uid } })),
      safeCount(() => prisma.formCooldown.count({ where: { userId: uid } })),
    ]);
  return {
    userId: uid,
    registered: !!user,
    user: user ? { username: user.username, globalRole: user.globalRole, isBlacklisted: user.isBlacklisted, createdAt: user.createdAt, hasEmail: !!user.email, mfaEnabled: !!user.mfaEnabledAt } : null,
    counts: { tickets, messages, applications, roleSnapshots, verificationAttempts, memberships, sessions, apiKeys, auditRows, ownedServers, gameProfiles, companions, purchases, questContributions, triviaAnswers, roundRobinLists, tempRoles, pollVotes, giveawayEntries, formCooldowns },
  };
}

/**
 * Записва регенерирания транскрипт САМО ако метлата за срока не го е изчистила междувременно
 * (3.17.0, ревю на сесията 16.12.2026). Метлата (lib/archiveCleanup.js) не взима заключалката за
 * транскриптите (финално ревю на 3.17.0 — по-ранният коментар твърдеше друго), затова не чака
 * регенерирането: то може да прочете стария HTML, метлата да запише маркера, а регенерирането да
 * го презапише — транскриптът на изтекъл тикет се връща. Същото условие пазят и пътищата в
 * routes/bot.js (`notClearedByRetention`). Условният UPDATE чака заключването на реда и проверява условието срещу
 * последната версия (ReadCommitted), затова маркерът печели.
 * @returns {Promise<number>} 1 = записано, 0 = тикетът вече е изчистен (или изчезнал)
 */
export async function rewriteTranscriptUnlessCleared(tx, ticketId, html) {
  const r = await tx.ticket.updateMany({
    where: { id: ticketId, NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } },
    data: { archiveHtml: sealTranscript(html) },
  });
  return r.count;
}

/**
 * Транскриптът на тикет, който не успя да се направи наново, се маха: стар HTML с името или отговорите на
 * изтрития човек е по-лош от липсващ — за затворен тикет се прави пак при първо отваряне, вече без него.
 */
async function dropTranscript(ticketId) {
  const r = await prisma.ticket.updateMany({
    where: { id: ticketId, archiveHtml: { not: null }, NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } },
    data: { archiveHtml: null },
  });
  return r.count;
}

/** Тикетите, чиито транскрипти носят следи от този човек. Броячите влизат в одита на изтриването. */
async function regenerateTranscriptsFor(uid) {
  const out = { transcriptsRegenerated: 0, transcriptsCleared: 0, transcriptsFailed: 0 };
  try {
    const authored = await prisma.ticketMessage.findMany({ where: { authorId: uid }, select: { ticketId: true }, distinct: ["ticketId"] });
    const created = await prisma.ticket.findMany({ where: { creatorId: uid, archiveHtml: { not: null } }, select: { id: true } });
    // 3.18.1 (K1/R2): транскриптът печата и назначения („Handled by“, utils/archive.js). Назначен човек,
    // който не е писал и не е отворил тикета, иначе оставаше с името си в стария HTML.
    const assigned = await prisma.ticket.findMany({ where: { assigneeId: uid, archiveHtml: { not: null } }, select: { id: true } });
    // 3.18.4: и затворилия („Closed by“) — същата причина.
    const closed = await prisma.ticket.findMany({ where: { closedById: uid, archiveHtml: { not: null } }, select: { id: true } });
    // 3.19.0 (Д6): транскриптът носи и отговорите на кандидатурата — тикетът може да е отворен от друг.
    const applied = await prisma.ticket.findMany({ where: { application: { userId: uid }, archiveHtml: { not: null } }, select: { id: true } });
    const ids = [...new Set([...authored.map((m) => m.ticketId), ...created.map((t) => t.id), ...assigned.map((t) => t.id), ...closed.map((t) => t.id), ...applied.map((t) => t.id)])];
    for (const id of ids) {
      // Под общата заключалка (lib/transcriptLock.js), тикет по тикет: път, който е прочел
      // стария текст, не може да го запише върху регенерирания. Провал на един тикет не
      // спира останалите.
      try {
        out.transcriptsRegenerated += await withTranscriptLock(async (tx) => {
          const full = await tx.ticket.findUnique({
            where: { id },
            include: TRANSCRIPT_INCLUDE,
          });
          if (!full || !full.archiveHtml) return 0;
          if (String(full.archiveHtml).startsWith(RETENTION_MARKER_PREFIX)) return 0; // вече изчистен от ретенцията
          // К2.4 — генераторът получава открит текст на съобщенията.
          return rewriteTranscriptUnlessCleared(tx, id, generateHtmlTranscript(openTicket(full)));
        });
      } catch (err) {
        console.error(`[dsr] транскриптът на тикет ${id} не е регенериран: ${err?.code || err?.name || "error"}`);
        try { out.transcriptsCleared += await dropTranscript(id); } catch { out.transcriptsFailed += 1; }
      }
    }
  } catch (err) {
    console.error(`[dsr] списъкът с транскрипти не се прочете: ${err?.code || err?.name || "error"}`);
    out.transcriptsFailed += 1;
  }
  return out;
}

/**
 * И4: временната роля от магазина се сваля ПРЕДИ редът на покупката да изчезне.
 * Иначе `expireShopPurchases` няма какво да намери и ролята остава в Discord
 * завинаги. Best effort: недостъпен бот не блокира правото на изтриване (чл. 17),
 * но провалът се отчита в броячите на одита.
 */
async function revokeTemporaryShopRoles(uid) {
  const out = { roleRevoked: 0, roleRevokeFailed: 0 };
  let purchases = [];
  try {
    purchases = await prisma.shopPurchase.findMany({
      where: { userId: uid, itemType: "ROLE", revokedAt: null, expiresAt: { not: null }, roleId: { not: null } },
      select: { id: true, serverId: true, userId: true, roleId: true },
      take: 500,
    }) ?? [];
  } catch { return out; }
  for (const p of purchases) {
    const r = await notifyBot("GAME_ROLE_REVOKE", { serverId: p.serverId, userId: p.userId, roleId: p.roleId, purchaseId: p.id }).catch(() => null);
    if (r?.ok) out.roleRevoked++; else out.roleRevokeFailed++;
  }
  return out;
}

/**
 * v72 (3.20.0, ВР6.2): същото за временните роли от /tr — първо ролята, после редът, защото без реда никой
 * няма да я махне. Недостъпен бот не блокира изтриването; провалът остава в броячите на одита.
 */
async function revokeTempRoles(rows, counts) {
  for (const { serverId, userId, roleId } of rows) {
    const r = await notifyBot("TEMP_ROLE_EXPIRE", { serverId, userId, roleId }).catch(() => null);
    counts[r?.ok ? "tempRoleRevoked" : "tempRoleRevokeFailed"]++;
  }
}
const tempRolesOf = async (db, uid) => (await db.tempRole.findMany({
  where: { userId: uid }, select: { id: true, serverId: true, userId: true, roleId: true, expiresAt: true },
})) ?? [];

/**
 * Платените планове на притежаваните сървъри. НЕ спират изтриването (3.25.1, ТС1, решение на собственика:
 * Developer Terms §5(b) — данните се трият, когато човекът поиска). Остава само записът за абонамента, а
 * човекът научава, че таксуването продължава, докато не го спре в Discord (старият Stripe — от страницата Premium).
 */
export async function activeSubscriptionsFor(userId) {
  const uid = String(userId);
  // null = не успяхме да проверим; нула би значело „няма абонамент“ и човекът няма да научи, че още го таксуват.
  const servers = await Promise.resolve().then(() => prisma.server.count({
    where: { ownerId: uid, isPremium: true, OR: [{ stripeSubscriptionId: { not: null } }, { planSource: "discord" }] },
  })).catch(() => null);
  return { servers };
}

/**
 * Изтрива/анонимизира данните за Discord ID. Връща { ok, counts, subscriptions } или
 * { ok:false, code, error }. `subscriptions.servers` — на колко негови сървъра остава платен план (null = не е проверено).
 * @param {object} o
 * @param {"identity"|"full"} o.scope
 * @param {"bot"|"admin"|"dashboard"} o.via
 * @param {string|null} o.requestedBy   Discord ID на заявителя (актьор в одита)
 * @param {string|null} o.guildId       откъде е дошла заявката (информативно)
 * @param {string|null} o.note          бележка на админа (напр. номер на заявка)
 */
export async function eraseDiscordUser(userId, { scope = "identity", via = "admin", requestedBy = null, guildId = null, note = null } = {}) {
  const uid = String(userId);
  if (!/^\d{5,25}$/.test(uid)) return { ok: false, code: "INVALID_ID", error: "Invalid Discord user id" };

  const user = await prisma.user.findUnique({ where: { id: uid }, select: { id: true, globalRole: true } }).catch(() => null);
  if (user && STAFF_ROLES.includes(user.globalRole)) {
    return { ok: false, code: "STAFF_ACCOUNT", error: "Staff accounts cannot be erased while they hold a staff role. Demote first." };
  }
  const subscriptions = await activeSubscriptionsFor(uid);

  const counts = {};
  const tag = label(uid);
  // И4 — преди транзакцията (мрежа) и преди изтриването на покупките.
  Object.assign(counts, await revokeTemporaryShopRoles(uid));
  Object.assign(counts, { tempRoleRevoked: 0, tempRoleRevokeFailed: 0 });
  const tempRolesBefore = await tempRolesOf(prisma, uid).catch(() => []);
  await revokeTempRoles(tempRolesBefore, counts);
  let tempRolesErased = [];
  // Всичко или нищо. Грешка в стъпка НЕ се гълта: в Postgres тя прекъсва цялата
  // транзакция, следващите заявки падат, а COMMIT на прекъсната транзакция е тих
  // ROLLBACK. Преди всяка стъпка беше обвита в `.catch(() => counts[x] = 0)` —
  // одитът записваше „DSR_ERASED“, а не беше изтрит нито един ред (червен екип +
  // ревю, 13.11.2026; доказано в integration/dsrErase.integration.test.js).
  let failedStep = null;
  // KB2/DC1: сървърите, чийто бял клиент трябва да слезе след commit (взети в транзакцията).
  let ownedBotServerIds = [];
  try {
  await prisma.$transaction(async (tx) => {
    // Първа заявка: ИЗКЛЮЧИТЕЛНАТА заключалка на транскриптите (lib/transcriptLock.js) —
    // чака пътищата, които в момента пишат транскрипт, и спира новите до края на изтриването.
    // Иначе път, прочел стария текст, го записваше след анонимизацията.
    await lockTranscripts(tx, { exclusive: true });
    const c = async (name, p) => {
      try {
        const r = await p();
        counts[name] = typeof r === "number" ? r : (r?.count ?? 1);
      } catch (err) {
        failedStep = failedStep || name;
        throw err;
      }
    };

    if (user) {
      // 3.19.0 (Д18.3): и вътрешната бележка на екипа за човека. Действащото блокиране остава с причината
      // си: още е нужно за целта, за която е събрано (чл. 17(1)(a) ОРЗД не важи), а възражение (чл. 21(1))
      // решава екипът; изтеклото се маха цялото.
      await c("user", () => tx.user.update({
        where: { id: uid },
        data: { username: tag, discriminator: "0", avatar: null, email: null, adminNote: null, mfaSecret: null, mfaEnabledAt: null, mfaBackupCodes: null, mfaLastUsedStep: null },
      }));
      await c("expiredBlock", () => clearExpiredBlocks(tx, uid));
      await c("sessions", () => tx.session.deleteMany({ where: { userId: uid } }));
      // 3.18.1 (K2/R1): и бисквитните сесии за таблото (connect-pg-simple, `sess->>'userId'`) — иначе
      // човекът оставаше влязъл на другите си устройства до 7 дни, а текстът казва „deletes your sessions“.
      // Същата заявка като при нулирането на втория фактор (routes/adminOps.js).
      await c("webSessions", () => tx.$executeRaw`DELETE FROM express_sessions WHERE sess->>'userId' = ${uid}`);
      // 3.18.1 (R3): потребителското име в Discord на актьора в одита (стари записи на проверяващ
      // кандидатури) — в одита остава само числото. writeAudit вече не записва име при известно ID.
      await c("auditActorTags", () => tx.auditLog.updateMany({ where: { actorId: uid, actorTag: { not: null } }, data: { actorTag: null } }));
      await c("apiKeys", () => tx.apiKey.updateMany({ where: { userId: uid, revokedAt: null }, data: { revokedAt: new Date() } }));
    }
    await c("messageTags", () => tx.ticketMessage.updateMany({ where: { authorId: uid }, data: { authorTag: tag } }));
    await c("roleSnapshots", () => tx.memberRoleSnapshot.deleteMany({ where: { userId: uid } }));
    // v72: своите временни роли — редът се трие; в чуждите ID-то му излиза от „дал я“, срокът остава.
    await c("tempRoles", async () => {
      tempRolesErased = await tempRolesOf(tx, uid);
      return tx.tempRole.deleteMany({ where: { userId: uid } });
    });
    await c("tempRolesGranted", () => tx.tempRole.updateMany({ where: { grantedById: uid }, data: { grantedById: null } }));
    await c("verificationAttempts", () => tx.verificationAttempt.deleteMany({ where: { userId: uid } }));
    await c("memberships", () => tx.serverMember.deleteMany({ where: { userId: uid } }));
    // А7 — анкети, раздавания, формуляри: гласове, участия, cooldown.
    await c("pollVotes", () => tx.pollVote.deleteMany({ where: { userId: uid } }));
    await c("giveawayEntries", () => tx.giveawayEntry.deleteMany({ where: { userId: uid } }));
    await c("formCooldowns", () => tx.formCooldown.deleteMany({ where: { userId: uid } }));
    // v57 (Б18) — резервните копия са на общността (сървъра), не на човека: копието остава,
    // а неговият Discord ID излиза. Без собственик копието вече не може да се върне в ДРУГ сървър.
    await c("backupOwner", () => tx.serverBackup.updateMany({ where: { ownerId: uid }, data: { ownerId: null } }));
    await c("backupCreator", () => tx.serverBackup.updateMany({ where: { createdBy: uid }, data: { createdBy: null } }));
    await c("restoreRequester", () => tx.backupRestore.updateMany({ where: { requestedBy: uid }, data: { requestedBy: null } }));
    await c("giveawayWinners", async () => {
      const won = await tx.giveaway.findMany({ where: { winnerIds: { has: uid } }, select: { id: true, winnerIds: true } });
      for (const g of won ?? []) {
        await tx.giveaway.update({ where: { id: g.id }, data: { winnerIds: g.winnerIds.filter((w) => w !== uid) } });
      }
      return (won ?? []).length;
    });
    // PR1 (финално ревю на 3.17.0): Discord ID в изричния списък за round-robin (Р5) на всеки
    // сървър — същият подход като победителите: махаме само него, чуждите ID-та остават.
    await c("roundRobinStaff", async () => {
      const listed = await tx.server.findMany({ where: { roundRobinStaffIds: { has: uid } }, select: { id: true, roundRobinStaffIds: true } });
      for (const s of listed ?? []) {
        await tx.server.update({ where: { id: s.id }, data: { roundRobinStaffIds: s.roundRobinStaffIds.filter((x) => x !== uid) } });
      }
      return (listed ?? []).length;
    });
    // К16.2 — белият бот на притежаваните сървъри: токенът, името и аватарът са на клиента, който
    // се изтрива; без това ботът продължава да тръгва с неговия токен. Само по собственик.
    // KB2/DC1: първо кои от тях имат бял токен (в същата транзакция, без прозорец) — след commit
    // ботът трябва да свали работещия клиент, иначе той стои логнат до метлата си (6 ч).
    await c("ownedCustomBots", async () => {
      const owned = await tx.server.findMany({ where: { ownerId: uid, customBotToken: { not: null } }, select: { id: true } });
      ownedBotServerIds = (owned ?? []).map((s) => s.id);
      await tx.server.updateMany({
        where: { ownerId: uid },
        data: { customBotToken: null, customBotName: null, customBotAvatar: null },
      });
      // LR10: броят е на белите ботове (сървъри с токен), не на всички притежавани сървъри.
      return ownedBotServerIds.length;
    });
    // v50 — Server Season: общите стъпки (lib/game/privacy.js) — същите и за
    // изтриването от таблото (routes/gdpr.js).
    for (const [name, step] of gameEraseSteps(tx, uid)) await c(name, step);

    if (scope === "full") {
      await c("messageContent", () => tx.ticketMessage.updateMany({
        where: { authorId: uid },
        data: { content: ERASED, originalContent: null, attachments: [] },
      }));
      await c("applicationAnswers", () => tx.application.updateMany({
        where: { userId: uid },
        data: { answers: { [ERASED]: true }, reviewNote: null },
      }));
      // 3.19.0 (Д4): коментарът към оценката е негов текст, а причината за затваряне е свободен текст за
      // него. Самата оценка (1–5) остава — число без текст, част от статистиката на сървъра.
      await c("ticketFreeText", () => tx.ticket.updateMany({
        where: { creatorId: uid, OR: [{ feedbackComment: { not: null } }, { closeReason: { not: null } }] },
        data: { feedbackComment: null, closeReason: null },
      }));
    }
  }, { timeout: TX_TIMEOUT_MS });
  } catch (err) {
    // Нищо не е изтрито (транзакцията е върната). Одитът го казва честно, с името
    // на стъпката — без текста на грешката от базата, който може да носи данни.
    console.error(`[dsr] изтриването за ${tag} се провали на стъпка „${failedStep || "transaction"}“: ${err?.code || err?.name || "error"}`);
    await writeAudit({
      actorId: requestedBy || null,
      actorTag: requestedBy ? undefined : "SYSTEM",
      action: "DSR_ERASE_FAILED",
      targetId: uid,
      // F2: бележката е текст на НАШИЯ админ (z.string().max(500), routes/adminOps.js) — нужна за отчетност
      // по чл. 5(2) ОРЗД (кое искане е изпълнено); таблото я показва (AdminOpsTabs). В одита влиза САМО
      // запечатана: DSR_ERASE_FAILED е в AUDIT_SEALED_TEXT_KEYS и writeAudit → scrubAuditMetadata я прави
      // `enc1:…` вътре в своя try (sealText тук би хвърлил извън него при липсващ ключ). hasNote — за филтри.
      metadata: { scope, via, guildId, note: note || null, hasNote: Boolean(note), step: failedStep || "transaction", registered: !!user },
    });
    return { ok: false, code: "ERASE_FAILED", error: "The erasure could not be completed. Nothing was deleted — please try again in a few minutes." };
  }

  // Временна роля, дадена или подновена, докато горното вървеше: редът ѝ вече го няма, значи и тя пада сега.
  const revoked = new Set(tempRolesBefore.map((r) => `${r.id}:${+r.expiresAt}`));
  await revokeTempRoles(tempRolesErased.filter((r) => !revoked.has(`${r.id}:${+r.expiresAt}`)), counts);

  // KB2/DC1: токенът вече е изтрит (commit) — казваме на бота да свали белия клиент на всеки такъв
  // сървър (WHITELABEL_UPDATE → bootCustomClient вижда празен токен). Без чакане и без провал: същият
  // път като jobs/dunning.js; при недостъпен бот остава периодичната му метла.
  for (const serverId of ownedBotServerIds) {
    Promise.resolve().then(() => reconcileWhitelabel(serverId)).catch(() => {});
  }

  // Транскриптите (archiveHtml) са ГОТОВ HTML със снимка на подписите и
  // текста от момента на затваряне — анонимизацията на редовете не ги
  // променя. Регенерираме ги от вече анонимизираните съобщения за всеки
  // тикет, в който човекът е писал, който е отворил или на който е бил назначен. Извън транзакцията:
  // много редове, а провал тук не бива да връща анонимизацията назад.
  Object.assign(counts, await regenerateTranscriptsFor(uid));

  await writeAudit({
    actorId: requestedBy || null,
    actorTag: requestedBy ? undefined : "SYSTEM",
    action: "DSR_ERASED",
    targetId: uid,
    // F2: бележката е текст на НАШИЯ админ (номер на заявка и т.н.) — нужна за отчетност по чл. 5(2) ОРЗД;
    // таблото я показва отворена (AdminOpsTabs ← openAuditMetadata). В одита е САМО запечатана: DSR_ERASED е в
    // AUDIT_SEALED_TEXT_KEYS и writeAudit → scrubAuditMetadata я прави `enc1:…`. Без лични данни на субекта в нея.
    metadata: { scope, via, guildId, note: note || null, hasNote: Boolean(note), counts, activeSubscriptions: subscriptions.servers, registered: !!user },
  });

  return { ok: true, scope, counts, registered: !!user, subscriptions };
}
