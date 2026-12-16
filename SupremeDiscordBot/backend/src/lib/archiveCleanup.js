// backend/src/lib/archiveCleanup.js
// Нощната метла на транскриптите (scheduler.js, Job 1) — по срока, който операторът е избрал.
//
// Р3.5 (3.17.0): до 3.17.0 метлата нулираше само `archiveHtml`, а редовете със съобщенията
// оставаха — тоест „транскриптът се пази N дни“ беше вярно за HTML-а, но не и за текста.
// Сега след срока: съобщенията се трият, HTML-ът става маркер, причината за затваряне и
// коментарът към оценката (свободен текст) се махат. Остават номер, създател, статус и оценка.
//
// Правила:
//   • само сървъри с краен срок (`archiveRetentionDays` не е null) — безсрочните са платени;
//   • сървър в 30-дневния прозорец за експорт след края на платения период се прескача
//     (чл. 16(4) Дир. (ЕС) 2019/770 — клиентът си взема съдържанието ПРЕДИ метлата);
//   • веднъж изчистен тикет не се избира пак (маркерът е изключен в заявката);
//   • условието „затворен и изтекъл“ се проверява пак в самия запис (ревю на Кодаджията,
//     16.12.2026): тикет, отворен наново между избора и чистенето, не губи съобщенията си.
//     Условният `updateMany` взима заключването на реда, затова е ПРЕДИ триенето — отварянето
//     наново (`routes/bot.js`, също условно) чака транзакцията;
//   • по 500 тикета на сървър за обход — натрупаното се изчиства за няколко нощи.
import { prisma } from "./prisma.js";
import { inExportWindow } from "./premium.js";
import { RETENTION_MARKER_PREFIX } from "./transcriptAtRest.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 500;

/** @returns {Promise<{cleaned:number, deferred:number, errors:number}>} */
export async function runArchiveCleanup(now = Date.now()) {
  const servers = await prisma.server.findMany({
    where: { archiveRetentionDays: { not: null } },
    // `paidAccessEndedAt` (v55) е котвата за абонати през Discord: без нея
    // `inExportWindow` връща false и метлата минава преди 30-те дни за експорт.
    select: { id: true, archiveRetentionDays: true, accessUntil: true, trialEndsAt: true, paidAccessEndedAt: true },
  });

  let cleaned = 0;
  let deferred = 0;
  let errors = 0;
  for (const server of servers) {
    if (inExportWindow(server, now)) { deferred += 1; continue; }
    const days = server.archiveRetentionDays;
    const cutoff = new Date(now - days * DAY_MS);
    const tickets = await prisma.ticket.findMany({
      where: {
        serverId: server.id,
        status: { in: ["CLOSED", "ARCHIVED"] },
        closedAt: { lt: cutoff },
        // `NOT (col LIKE '…%')` при col IS NULL дава NULL → редът отпада; затова
        // изрично и `archiveHtml: null` (виж jobs/dataRetention.js, секция 1).
        OR: [
          { archiveHtml: null },
          { NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } },
        ],
      },
      select: { id: true },
      take: BATCH,
    });

    for (const t of tickets) {
      try {
        const done = await prisma.$transaction(async (tx) => {
          const r = await tx.ticket.updateMany({
            where: { id: t.id, status: { in: ["CLOSED", "ARCHIVED"] }, closedAt: { lt: cutoff } },
            data: {
              archiveHtml: `<!-- anonymized ${new Date(now).toISOString()} — retention ${days} days -->`,
              closeReason: null,
              feedbackComment: null,
            },
          });
          if (r.count !== 1) return false; // отворен наново междувременно — нищо не се трие
          await tx.ticketMessage.deleteMany({ where: { ticketId: t.id } });
          return true;
        });
        if (done) cleaned += 1;
      } catch (err) {
        errors += 1;
        console.error(`[archive-cleanup] тикет ${t.id}: ${err?.code || err?.name || "error"}`);
      }
    }
  }
  return { cleaned, deferred, errors };
}
