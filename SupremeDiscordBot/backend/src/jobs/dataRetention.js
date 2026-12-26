// backend/src/jobs/dataRetention.js
// Scheduled job — enforces data retention policy per Privacy Policy commitments.
// Runs daily via node-cron. Anonymizes/deletes data past retention windows.
//
// Retention schedule:
//   Free tier: ticket transcripts 30 days after close
//   Premium tier: indefinite (customer-controlled)
//   Audit logs: 2 years
//   Abuse reports: 1 year after resolution
//   Anonymized users: maintained (for referential integrity)
//   Transaction records: 7 years (legal obligation, NEVER auto-delete)
//   Servers with the bot removed: personal data purged 30 days after removal
//     (the Server row, PaymentLog and AuditLog survive — financial records
//      carry a 7-year legal obligation and cascade off Server)
//
// ON ERROR: logs but does NOT throw. Retention run failure must not crash backend.

import { prisma } from "../lib/prisma.js";
import { effectiveFreeWhere, exportWindowClosedWhere } from "../lib/premium.js";
import { reconcileWhitelabel } from "../services/botNotifier.js";
import { clearExpiredBlocks } from "../lib/blacklist.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
export const COMPANION_BATTLE_RETENTION_DAYS = 30;

export async function runRetentionJob() {
  const startedAt = new Date();
  const results = {
    ticketsAnonymized: 0,
    auditLogsDeleted: 0,
    abuseReportsDeleted: 0,
    removedServersPurged: 0,
    verificationAttemptsDeleted: 0,
    companionBattlesDeleted: 0,
    expiredBlocksCleared: 0,
    errors: [],
  };

  console.log(`[retention] 🕐 Starting retention job at ${startedAt.toISOString()}`);

  // ── 0. Опити за верификация — 90 дни (Discord Developer Terms §5(b): „no
  // longer necessary“). Аналитиката ги обобщава дневно (daily_metrics), одитът
  // за злоупотреби не иска повече от тримесечие. VERIFICATION_ATTEMPT_RETENTION_DAYS.
  try {
    const days = Math.max(7, Number(process.env.VERIFICATION_ATTEMPT_RETENTION_DAYS || 90));
    const r = await prisma.verificationAttempt.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - days * MS_PER_DAY) } } });
    results.verificationAttemptsDeleted = r?.count ?? 0;
  } catch (err) {
    results.errors.push(`verificationAttempts: ${err.message}`);
  }

  // ── 0б. Битките на спътниците (v53) — 30 дни. Охлажданията и лимитите четат
  // само последните 24 ч, а рекордът (победи/загуби) е броячът на спътника —
  // старите редове с двата Discord ID не са нужни на никого.
  try {
    const r = await prisma.companionBattle.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - COMPANION_BATTLE_RETENTION_DAYS * MS_PER_DAY) } } });
    results.companionBattlesDeleted = r?.count ?? 0;
  } catch (err) {
    results.errors.push(`companionBattles: ${err.message}`);
  }

  // ── 0в. Изтекло блокиране (3.19.0): причината и датите се пазят само докато то важи.
  try {
    results.expiredBlocksCleared = (await clearExpiredBlocks(prisma))?.count ?? 0;
  } catch (err) {
    results.errors.push(`expiredBlocks: ${err.message}`);
  }

  // ── 1. Anonymize Free-tier closed tickets older than 30 days ────────────────
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * MS_PER_DAY);
    // Едно условие за избора и за самото чистене: безплатен план и затворен прозорец за износ.
    const stillPurgeable = { AND: [effectiveFreeWhere(), exportWindowClosedWhere()] };

    // Find closed tickets on Free-tier servers past 30 days
    const candidates = await prisma.ticket.findMany({
      where: {
        status: { in: ["CLOSED", "ARCHIVED"] },
        closedAt: { lt: thirtyDaysAgo },
        // Only anonymize if the server is not EFFECTIVELY premium — a free
        // White-label grant (3.18.0) and trials don't set `plan`, the raw
        // isPremium flag can lag, and deleting a covered server's transcripts
        // is irreversible data loss.
        //
        // И НЕ в 30-дневния прозорец за експорт след края на платения период
        // (А1): клиентът има право да си изтегли съдържанието (чл. 16(4) Дир.
        // (ЕС) 2019/770; Условията му го обещават). Метлата на архивите в
        // scheduler.js го зачиташе, тази чистка — не: план, свършил вчера,
        // означаваше всичко по-старо от 30 дни изтрито още същата нощ.
        // Доказано срещу жива база в integration/schema.integration.test.js.
        server: stillPurgeable,
        // Skip already-anonymized.
        //
        // ВНИМАНИЕ — СЪЩИЯТ КЛАС, който вече ни удари в секция 3б:
        // `NOT: { archiveHtml: { startsWith: … } }` в SQL е
        // `NOT (col LIKE '…%')`, което при col IS NULL дава NULL, не TRUE →
        // редът отпада. А scheduler.js (Job 1) вече е занулил archiveHtml за
        // точно тези тикети. Резултат: кандидатите бяха ПРАЗНИ, значи
        // ticketMessage.deleteMany НЕ СЕ ИЗПЪЛНЯВАШЕ никога и съобщенията на
        // Free сървърите живееха вечно — обещанието за 30 дни беше на хартия.
        // (Качествения, 07.08.2026)
        OR: [
          { archiveHtml: null },
          { NOT: { archiveHtml: { startsWith: "<!-- anonymized" } } },
        ],
      },
      select: { id: true, serverId: true },
      take: 500, // batch to avoid locking DB
    });

    for (const ticket of candidates) {
      try {
        // Условно (финално ревю на 3.17.0 — същият клас като K1 в lib/archiveCleanup.js): бутонът
        // „Отвори отново“ в Discord може да отвори тикета между четенето и записа. Първо маркерът
        // САМО ако тикетът е още затворен и още стар; съобщенията — само ако записът е минал.
        const done = await prisma.$transaction(async (tx) => {
          const r = await tx.ticket.updateMany({
            // И планът се проверява пак: партидата е до 500 тикета, а клиентът може да плати, докато върви (Д18.4).
            where: { id: ticket.id, status: { in: ["CLOSED", "ARCHIVED"] }, closedAt: { lt: thirtyDaysAgo }, server: stillPurgeable },
            data: {
              archiveHtml: `<!-- anonymized ${new Date().toISOString()} — 30-day retention for Free tier -->`,
              // Свободният текст по реда — причината за затваряне и коментарът към оценката —
              // е съдържание и си отива със съобщенията. Остават номер, създател, статус и
              // оценка (ревю на Кодаджията 16.12.2026: преди оставаха безсрочно).
              closeReason: null,
              feedbackComment: null,
            },
          });
          if (r.count !== 1) return false; // отворен наново междувременно — нищо не се трие
          await tx.ticketMessage.deleteMany({ where: { ticketId: ticket.id } });
          return true;
        });
        if (done) results.ticketsAnonymized++;
      } catch (err) {
        results.errors.push({ type: "ticket", id: ticket.id, error: err.message });
      }
    }

    console.log(`[retention] ✅ Tickets anonymized: ${results.ticketsAnonymized}`);
  } catch (err) {
    console.error(`[retention] ❌ Ticket retention failed:`, err.message);
    results.errors.push({ type: "tickets", error: err.message });
  }

  // ── 2. Delete audit logs older than 2 years ─────────────────────────────────
  try {
    const twoYearsAgo = new Date(Date.now() - 2 * 365 * MS_PER_DAY);

    const deleted = await prisma.auditLog.deleteMany({
      where: {
        createdAt: { lt: twoYearsAgo },
        // Don't delete records with legal retention implications
        // SERVER_DATA_PURGED е едновременно дедуп ключ за секция 3б И
        // доказателство, че изтриването е извършено — изтрием ли го след 2
        // години, губим и следата, и защитата от повторно пускане.
        action: { notIn: ["GDPR_ACCOUNT_DELETED", "GDPR_DATA_EXPORT", "ABUSE_REPORT", "SERVER_DATA_PURGED"] },
      },
    });
    results.auditLogsDeleted = deleted.count;
    console.log(`[retention] ✅ Audit logs deleted: ${deleted.count}`);
  } catch (err) {
    console.error(`[retention] ❌ Audit log retention failed:`, err.message);
    results.errors.push({ type: "audit", error: err.message });
  }

  // ── 2б. Снимки на роли по-стари от 180 дни (v45 „лепкави роли") ────────────
  // Списъкът с роли на конкретен човек е лични данни. Пази се точно колкото е
  // полезен — за да върнем ролите на върнал се член. Половин година след
  // напускането целта е отпаднала (чл. 5(1)(д) GDPR — ограничение на
  // съхранението), затова снимката се изтрива.
  try {
    const cutoff = new Date(Date.now() - 180 * MS_PER_DAY);
    const deleted = await prisma.memberRoleSnapshot.deleteMany({
      where: { capturedAt: { lt: cutoff } },
    });
    results.roleSnapshotsDeleted = deleted.count;
    console.log(`[retention] ✅ Role snapshots deleted: ${deleted.count}`);
  } catch (err) {
    console.error(`[retention] ❌ Role snapshot retention failed:`, err.message);
    results.errors.push({ type: "roleSnapshots", error: err.message });
  }

  // ── 2в. Временни роли, които не могат да паднат (v72) ──────────────────────
  // Обикновено редът се трие до минута след срока. Остане ли (ролята е над бота, няма право), след 30 дни
  // опитите спират и записът за човека си отива; самата роля вече е работа на екипа на сървъра.
  try {
    const deleted = await prisma.tempRole.deleteMany({ where: { expiresAt: { lt: new Date(Date.now() - 30 * MS_PER_DAY) } } });
    results.tempRolesDeleted = deleted.count;
    console.log(`[retention] ✅ Overdue temporary roles deleted: ${deleted.count}`);
  } catch (err) {
    console.error(`[retention] ❌ Temporary role retention failed:`, err.message);
    results.errors.push({ type: "tempRoles", error: err.message });
  }

  // ── 3. Delete resolved abuse reports older than 1 year ──────────────────────
  try {
    const oneYearAgo = new Date(Date.now() - 365 * MS_PER_DAY);

    const deleted = await prisma.auditLog.deleteMany({
      where: {
        action: "ABUSE_REPORT",
        createdAt: { lt: oneYearAgo },
      },
    });
    results.abuseReportsDeleted = deleted.count;
    console.log(`[retention] ✅ Abuse reports deleted: ${deleted.count}`);
  } catch (err) {
    console.error(`[retention] ❌ Abuse report retention failed:`, err.message);
    results.errors.push({ type: "abuse", error: err.message });
  }

  // ── 3б. Изчисти ЛИЧНИТЕ данни на сървъри без бот от 30+ дни ────────────────
  // Политиката обещава „Until server is removed“ (PrivacyPage), но `botRemovedAt`
  // беше само маркер: единствените консуматори бяха филтър за таблото и
  // изчистване при повторна покана. Данните на клиент, махнал бота, живееха
  // безсрочно — чл. 5(1)(д) и нарушено собствено обещание.
  //
  // ВНИМАНИЕ — първата версия на тази секция триеше самия ред Server. Това е
  // ГРЕШНО: PaymentLog и AuditLog висят на него с onDelete: Cascade, тоест
  // изтриването унищожаваше финансовите записи, за които заглавието на ТОЗИ файл
  // казва „7 години, НИКОГА не се трият автоматично“, плюс GDPR доказателствата,
  // които секция 2 изрично пази. Коментарът в routes/bot.js:134 обяснява същото:
  // мекото изтриване е нарочно, за да оцелеят абонаментът и историята на
  // плащанията при повторна покана.
  //
  // Затова трием ЛИЧНИТЕ данни (тикети и съобщенията в тях, кандидатури, форми,
  // панели, verification, reaction roles, статии, членства), а обвивката Server
  // + PaymentLog + AuditLog остават. Това е и правилният прочит на чл. 17(3)(б):
  // задължението по счетоводното законодателство надделява за финансовите
  // записи, но не оправдава пазенето на чужди разговори.
  //
  // Сървър с ЖИВ платен абонамент се прескача: бот, махнат по погрешка, докато
  // клиентът плаща, не бива да си губи данните — той всеки момент може да върне бота.
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * MS_PER_DAY);
    // „unpaid“ и „incomplete“ не са платени: достъпът вече е отнет или никога не е даван. До 3.19.0 стояха
    // тук и данните на такъв сървър не се чистеха никога (Д14.1). „past_due“ остава — гратисът още тече.
    const ACTIVE_PAID = ["active", "past_due", "trialing"];

    const purgeWhere = () => ({
      AND: [
        { botRemovedAt: { not: null, lt: thirtyDaysAgo } },
        // NULL-БЕЗОПАСНО. `NOT: { stripeStatus: { in: [...] } }` се превежда
        // като `NOT (stripeStatus IN (...))`, което при stripeStatus IS NULL
        // дава NULL, а не TRUE → редът отпада. Тоест БЕЗПЛАТНИТЕ сървъри (най-
        // честият случай, статус никога не е писан) НИКОГА не се чистеха и
        // цялата поправка по чл. 5(1)(д) беше мъртва. Намерено от Кодаджията,
        // доказано срещу реален Prisma 5.22 — тестът ми не го хвана, защото
        // имитираше филтъра с JS `includes` вместо да гледа формата на where.
        { OR: [{ stripeStatus: null }, { stripeStatus: { notIn: ACTIVE_PAID } }] },
        // Покрит по ДРУГ път (активен безплатен грант или течащ trial) също не се
        // пипа — статусът в Stripe не покрива тези случаи.
        effectiveFreeWhere(),
        // И не в прозореца за експорт (А1) — виж секция 1.
        exportWindowClosedWhere(),
      ],
    });
    const found = await prisma.server.findMany({
      where: purgeWhere(),
      select: {
        id: true, botRemovedAt: true,
        auditLogs: { where: { action: "SERVER_DATA_PURGED" }, orderBy: { createdAt: "desc" }, take: 1, select: { createdAt: true } },
      },
    });
    // Изчистен СЛЕД последното махане → не го пипаме пак. По-старият маркер не важи: сървърът е върнал бота
    // и е събрал нови данни (3.19.0, Д14.2). Сравнението е между две таблици, затова е тук, а не в `where`.
    const candidates = found.filter((s) => !(s.auditLogs?.[0]?.createdAt > s.botRemovedAt));

    for (const { id: serverId, botRemovedAt } of candidates) {
      // Всеки сървър е отделен опит: грешка при един не оставя следващите непочистени до утре.
      try {
        const [hadWhitelabelBot] = await prisma.$transaction([
          // KB2 (ревю на 3.18.0): имал ли е бял токен — ПЪРВИ елемент на същата транзакция, преди
          // зануляването. Само `id` се чете — шифрованият токен не излиза от базата.
          prisma.server.findFirst({ where: { id: serverId, customBotToken: { not: null } }, select: { id: true } }),
          // Д18.4 (3.19.0): преди първото триене — същите условия ОТНОВО, върху реда на сървъра. Списъкът горе е
          // прочетен преди минути; клиент, който междувременно е върнал бота или е платил, губеше всичко. Ред,
          // който вече не отговаря, хвърля P2025 и връща цялата транзакция, а намереният остава заключен до края.
          // PR1/К16.1/К1.7: полетата са колони на самия ред Server, който оцелява — списъкът за round-robin
          // (Discord ID-та на екипа), шифрованият бял токен, името и аватарът му, пауза и часовник, посрещането.
          prisma.server.update({
            where: { id: serverId, botRemovedAt, ...purgeWhere() },
            data: {
              roundRobinStaffIds: [],
              customBotToken: null, customBotName: null, customBotAvatar: null,
              customBotPausedAt: null, customBotIdleSince: null,
              welcomerMessage: null, welcomerDmMessage: null,
            },
          }),
          // Ticket трие TicketMessage по каскада; същото за Application/Form полета.
          prisma.ticket.deleteMany({ where: { serverId } }),
          prisma.application.deleteMany({ where: { serverId } }),
          prisma.form.deleteMany({ where: { serverId } }),
          prisma.panel.deleteMany({ where: { serverId } }),
          prisma.verificationPanel.deleteMany({ where: { serverId } }),
          prisma.reactionRoleMessage.deleteMany({ where: { serverId } }),
          prisma.kbArticle.deleteMany({ where: { serverId } }),
          prisma.serverMember.deleteMany({ where: { serverId } }),
          // Р8.2 (3.17.0): снимките на ролите (Discord ID + роли) — лични данни; редът Server
          // нарочно оцелява, затова каскадата не ги стигаше и чакаха 180-дневната чистка.
          prisma.memberRoleSnapshot.deleteMany({ where: { serverId } }),
          prisma.tempRole.deleteMany({ where: { serverId } }), // v72
          // К16.1: API ключовете (userId/createdBy = Discord ID) — без релация към Server, не падат по каскада.
          prisma.apiKey.deleteMany({ where: { serverId } }),
          // ─── Таблици БЕЗ външен ключ към Server ────────────────────────────
          // Тези седем носят `serverId` като гол низ, без релация и без каскада.
          // Затова нищо не ги достигаше: нито тази секция (не бяха изброени),
          // нито изтриване на реда Server (той нарочно оцелява). Резултат — гласове
          // в анкети и участия в томболи (Discord user ID = лични данни), съдържание
          // на планирани/лепкави съобщения и адреси+тайни на webhook-и живееха
          // безсрочно на сървър, махнал бота преди месеци. Точно същият клас
          // пропуск като NULL-филтъра по-горе: правилото беше написано, но не
          // достигаше редовете. (Одит 07.08.2026)
          //
          // Poll → PollVote и Giveaway → GiveawayEntry падат по каскада (там ИМА
          // релация), затова се трият само родителите.
          prisma.poll.deleteMany({ where: { serverId } }),
          prisma.giveaway.deleteMany({ where: { serverId } }),
          prisma.scheduledMessage.deleteMany({ where: { serverId } }),
          prisma.stickyMessage.deleteMany({ where: { serverId } }),
          prisma.cannedResponse.deleteMany({ where: { serverId } }),
          prisma.webhook.deleteMany({ where: { serverId } }),
          // DailyMetric е агрегат (само броячи, нула лични данни), но е безполезен
          // за сървър без бот и расте по ред на ден — чистим го заедно с останалото.
          prisma.dailyMetric.deleteMany({ where: { serverId } }),
          // v50 — Server Season: напредък, покупки, спътници, куестове, trivia
          prisma.memberProgress.deleteMany({ where: { serverId } }),
          prisma.gameXpGrant.deleteMany({ where: { serverId } }),
          prisma.shopPurchase.deleteMany({ where: { serverId } }),
          prisma.shopItem.deleteMany({ where: { serverId } }),
          prisma.memberCompanion.deleteMany({ where: { serverId } }),
          prisma.companionSpawn.deleteMany({ where: { serverId } }),
          prisma.companionTrade.deleteMany({ where: { serverId } }),
          prisma.companionBattle.deleteMany({ where: { serverId } }),
          prisma.serverQuest.deleteMany({ where: { serverId } }),
          prisma.triviaRound.deleteMany({ where: { serverId } }),
          prisma.gameSettings.deleteMany({ where: { serverId } }),
          prisma.auditLog.create({
            data: { actorId: null, actorTag: "SYSTEM", serverId, action: "SERVER_DATA_PURGED", targetId: serverId },
          }),
        ]);
        results.removedServersPurged += 1;
        // KB2: токенът е изтрит (commit) — ботът да свали работещия бял клиент веднага, а не при
        // метлата си (6 ч). Без чакане и без провал: същият помощник като jobs/dunning.js.
        if (hadWhitelabelBot) Promise.resolve().then(() => reconcileWhitelabel(serverId)).catch(() => {});
      } catch (err) {
        if (err?.code === "P2025") { console.log(`[retention] Сървър ${serverId} е върнат или платен междувременно — данните му остават`); continue; }
        console.error(`[retention] ❌ Purge failed for server ${serverId}:`, err.message);
        results.errors.push({ type: "removedServers", serverId, error: err.message });
      }
    }
    console.log(`[retention] ✅ Removed-server data purged: ${results.removedServersPurged}`);
  } catch (err) {
    console.error(`[retention] ❌ Removed-server purge failed:`, err.message);
    results.errors.push({ type: "removedServers", error: err.message });
  }

  // ── 4. Log the run itself for compliance evidence ───────────────────────────
  try {
    await prisma.auditLog.create({
      data: {
        actorId: null,
        actorTag: "SYSTEM_RETENTION_JOB",
        serverId: null,
        action: "RETENTION_JOB_EXECUTED",
        targetId: null,
        metadata: {
          startedAt: startedAt.toISOString(),
          completedAt: new Date().toISOString(),
          ...results,
        },
      },
    });
  } catch (err) {
    console.error(`[retention] ❌ Failed to log retention run:`, err.message);
  }

  const duration = Date.now() - startedAt.getTime();
  console.log(`[retention] 🏁 Completed in ${duration}ms — ${results.ticketsAnonymized} tickets, ${results.auditLogsDeleted} audit logs, ${results.abuseReportsDeleted} abuse reports`);

  return results;
}

// Планирането живее в services/scheduler.js (одит 09.08.2026): там runRetentionJob
// минава през job() — застъпващ lock, Sentry при провал, почасов JOB_OK пулс и
// CRON_TZ. Тази функция е само РАБОТАТА; никой тук не пуска setTimeout.

