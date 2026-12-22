// backend/src/lib/transcriptRestore.js
// Възстановява транскриптите, които нощната метла изтри на платени сървъри (3.16.0).
//
// ЗАЩО (ревю на Кодаджията 16.12.2026): „Unlimited transcript retention“ е Premium функция,
// но сървърите с Premium през Discord и покритите от агенция имаха срок 30 дни (колоната е
// с @default(30)) и `archive-cleanup` в scheduler.js триеше `archiveHtml` 30 дни след
// затварянето. Съобщенията на платените сървъри остават (безплатната чистка в
// jobs/dataRetention.js не ги пипа), затова транскриптът може да се генерира наново —
// със същата функция като при затварянето.
//
// Обхват: само ефективно платени сървъри с безсрочен срок (NULL, след миграция v63).
// Сървър с краен срок — избран от оператора или безплатен — НЕ се пипа: там празният
// транскрипт е изпълнено правило за срок, не загуба. Идемпотентно: възстановеният
// транскрипт вече не е NULL и не влиза в следващия обход.
import { prisma } from "./prisma.js";
import { effectivePremiumWhere } from "./premium.js";
import { generateHtmlTranscript } from "../utils/archive.js";
import { sealTranscript } from "./transcriptAtRest.js";
import { openTicket } from "./textAtRest.js";
import { withTranscriptLock } from "./transcriptLock.js";

const BATCH = 200;
// Неуспешните тикети в този процес (ревю на Разбивача, F5): без това неуспешният остава NULL
// и по реда на затваряне се връща начело всяка нощ — 200 такива спираха всичко останало.
// Пропуска се едва след MAX_TRIES провала (ревю на Кодаджията): еднократна грешка — напр.
// изтекло чакане на заключалката зад дълго изтриване — не го вади. Пази се в паметта:
// след рестарт се опитват пак.
const failures = new Map();
const MAX_TRIES = 3;
const MAX_TRACKED = 1000;
const skipped = () => [...failures].filter(([, n]) => n >= MAX_TRIES).map(([id]) => id);

export async function restoreLostPremiumTranscripts({ limit = BATCH } = {}) {
  const tickets = await prisma.ticket.findMany({
    where: {
      ...(skipped().length ? { id: { notIn: skipped() } } : {}),
      status: { in: ["CLOSED", "ARCHIVED"] },
      archiveHtml: null,
      messages: { some: {} },
      server: { AND: [effectivePremiumWhere(), { archiveRetentionDays: null }] },
    },
    select: { id: true },
    orderBy: { closedAt: "asc" },
    take: Math.min(Math.max(1, limit), 500),
  });

  let restored = 0;
  let failed = 0;
  for (const { id } of tickets) {
    try {
      // Четене и запис под общата заключалка с изтриването по искане (ревю на Разбивача,
      // F3, lib/transcriptLock.js). Иначе изтриване, записано между тях, оставаше в стария
      // прочит и името и текстът на изтрития човек се връщаха в транскрипта. Транзакцията
      // остава ReadCommitted — четенето е СЛЕД чакането и вижда вече изтритото.
      const n = await withTranscriptLock(async (tx) => {
        const full = await tx.ticket.findUnique({
          where: { id },
          include: { messages: { orderBy: { createdAt: "asc" } }, creator: true, assignee: true, closedBy: true, server: { select: { name: true, customBotName: true } } },
        });
        if (!full || !full.messages?.length) return 0;
        // Пише само ако още е празен — затварящ се паралелно тикет не се презаписва.
        const r = await tx.ticket.updateMany({
          where: { id, archiveHtml: null },
          // К2.4 — генераторът получава открит текст на съобщенията.
          data: { archiveHtml: sealTranscript(generateHtmlTranscript(openTicket(full))) },
        });
        return r.count;
      });
      restored += n;
      failures.delete(id); // успех нулира брояча — иначе той се пълни до тавана
    } catch (err) {
      failed += 1;
      if (failures.has(id) || failures.size < MAX_TRACKED) failures.set(id, (failures.get(id) || 0) + 1);
      // Без текста на грешката — може да носи съдържание от базата.
      console.error(`[transcript-restore] тикет ${id}: ${err?.code || err?.name || "error"}`);
    }
  }
  return { restored, failed };
}
