// backend/src/lib/atRestBackfill.js
// Догонване на старите редове в открит текст (К2.7, 3.18.0).
//
// Новите записи минават през lib/textAtRest.js; тук запечатваме заварените:
//   TicketMessage.content / originalContent / attachments[*],
//   Application.answers / reviewNote,
//   Ticket.feedbackComment / closeReason,
//   Ticket.archiveHtml (3.24.1) — преписите отпреди шифроването, с `sealTranscript` от lib/transcriptAtRest.js,
//   Webhook.url (LG8, 3.18.0 — със същия `encrypt` от lib/crypto.js, който ползва routes/webhooks.js;
//   доставката го отваря с `decryptSafe`).
//
// Пуска се като нощна задача ('30 4 * * *', services/scheduler.js) и ръчно през
// scripts/seal-at-rest.mjs, докато не върне sealed = 0. НЕ е стъпка при старта — голяма таблица не бива
// да задържа здравия контейнер.
//
// Правила:
//  * keyset по `id` (`id > последния`), пакети по `batch`; един пуск обхожда цялата таблица. НЕ
//    `cursor`+`skip`: Prisma превежда курсора в подзаявка по реда на курсора и ако паралелна чистка го
//    изтрие между два пакета, страницата е празна и обхождането спира тихо (KB3, доказано срещу Postgres);
//  * четат се САМО редовете, които още имат какво да се запечата (VP6) — иначе всяка нощ завинаги
//    се чете цялата таблица. NULL и "" не се четат (няма какво да се запечата). Две изключения, за
//    които Prisma 5.22 няма честен филтър, четат повече от нужното, но планът в JS пак ги прескача:
//      – TicketMessage.attachments (String[]): няма „елемент, който не започва с enc1:“ → четат се
//        всички редове с непразен списък;
//      – Application.answers (Json): `NOT { path: [], string_starts_with }` в Prisma изключва и
//        обектите (заварените отговори) — проверено срещу Postgres → таблицата се чете цяла;
//  * условен запис `updateMany({ where: { id, <колона>: <старата стойност> } })` — паралелна редакция
//    между четенето и записа печели (count 0 → прескочен, следващият пуск я догонва);
//  * `updatedAt` на Ticket и Application се подава изрично със старата стойност — запечатването не е
//    промяна по същество („кога е решена кандидатурата“ не бива да лъже);
//  * в лога влизат само броячи — нито текст, нито шифротекст, нито текстът на грешка от базата.
import { prisma as defaultPrisma } from "./prisma.js";
import { sealText, sealAnswers, isSealed } from "./textAtRest.js";
import { encrypt } from "./crypto.js";
import { RETENTION_MARKER_PREFIX, sealTranscript } from "./transcriptAtRest.js";

const ERASED = "[erased]";
const MAX_BATCH = 5000;
// Префиксът на запечатания текст (lib/textAtRest.js) — тук само за филтъра в базата.
const SEALED_PREFIX = "enc1:";

const needsSeal = (v) => typeof v === "string" && v !== "" && !isSealed(v);

// Текстова колона, която още не е запечатана: `col NOT LIKE 'enc1:%' AND col <> ''` (NULL отпада).
const unsealedText = (col) => ({ AND: [{ [col]: { not: { startsWith: SEALED_PREFIX } } }, { [col]: { not: "" } }] });

// Открит адрес на уебкук: започва с http(s). Шифротекстът на crypto.js е hex (`iv:tag:тяло`) и
// никога не започва с „h“. Валидаторът пуска само https, но регистърът на схемата е от входа.
const PLAIN_URL = /^https?:\/\//i;

// Маркерът на изтриването (lib/dsr.js) не е съдържание — остава открит, за да го познават задачите.
function isErasedMarker(v) {
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).length === 1 && v[ERASED] === true;
}
const answersNeedSeal = (v) => v !== null && v !== undefined && !isSealed(v) && !isErasedMarker(v);

// Всяка таблица: какво се чете и как се строи условният запис за един ред (null → няма какво).
const TABLES = [
  {
    model: "ticketMessage",
    select: { id: true, content: true, originalContent: true, attachments: true },
    where: { OR: [unsealedText("content"), unsealedText("originalContent"), { attachments: { isEmpty: false } }] },
    plan(row) {
      const where = { id: row.id };
      const data = {};
      for (const col of ["content", "originalContent"]) {
        if (needsSeal(row[col])) { where[col] = row[col]; data[col] = sealText(row[col]); }
      }
      if (Array.isArray(row.attachments) && row.attachments.some(needsSeal)) {
        where.attachments = { equals: row.attachments };
        data.attachments = row.attachments.map((a) => (needsSeal(a) ? sealText(a) : a));
      }
      return Object.keys(data).length ? { where, data } : null;
    },
  },
  {
    model: "application",
    select: { id: true, answers: true, reviewNote: true, updatedAt: true },
    // Без `where`: за answers (Json) няма честен филтър — виж заглавието.
    where: null,
    plan(row) {
      const where = { id: row.id };
      const data = {};
      if (answersNeedSeal(row.answers)) { where.answers = { equals: row.answers }; data.answers = sealAnswers(row.answers); }
      if (needsSeal(row.reviewNote)) { where.reviewNote = row.reviewNote; data.reviewNote = sealText(row.reviewNote); }
      if (!Object.keys(data).length) return null;
      data.updatedAt = row.updatedAt;
      return { where, data };
    },
  },
  {
    model: "ticket",
    select: { id: true, feedbackComment: true, closeReason: true, updatedAt: true },
    where: { OR: [unsealedText("feedbackComment"), unsealedText("closeReason")] },
    plan(row) {
      const where = { id: row.id };
      const data = {};
      for (const col of ["feedbackComment", "closeReason"]) {
        if (needsSeal(row[col])) { where[col] = row[col]; data[col] = sealText(row[col]); }
      }
      if (!Object.keys(data).length) return null;
      data.updatedAt = row.updatedAt;
      return { where, data };
    },
  },
  {
    // Открит препис започва с „<“ (`<!DOCTYPE html>`), шифротекстът е hex. Маркерът на ретенцията не е съдържание.
    // По малко наведнъж: един препис може да е няколко мегабайта.
    model: "ticket",
    take: 20,
    select: { id: true, archiveHtml: true, updatedAt: true },
    where: { AND: [{ archiveHtml: { startsWith: "<" } }, { NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } }] },
    plan(row) {
      const html = row.archiveHtml;
      if (typeof html !== "string" || !html.startsWith("<") || html.startsWith(RETENTION_MARKER_PREFIX)) return null;
      return { where: { id: row.id, archiveHtml: html }, data: { archiveHtml: sealTranscript(html), updatedAt: row.updatedAt } };
    },
  },
  {
    // LG8: адресът на уебкука е тайна (Discord уебкук = право за писане в канала). Формата е на
    // routes/webhooks.js (`encrypt`, без префикс), за да го отваря доставката (`decryptSafe`).
    model: "webhook",
    select: { id: true, url: true, updatedAt: true },
    where: { url: { startsWith: "http", mode: "insensitive" } },
    plan(row) {
      if (typeof row.url !== "string" || !PLAIN_URL.test(row.url)) return null;
      const sealed = encrypt(row.url); // хвърля без ENCRYPTION_KEY → грешка на реда, нищо не се пише
      if (!sealed) return null;
      return { where: { id: row.id, url: row.url }, data: { url: sealed, updatedAt: row.updatedAt } };
    },
  },
];

function clampBatch(batch) {
  const n = Number(batch);
  if (!Number.isInteger(n) || n < 1) return 500;
  return Math.min(n, MAX_BATCH);
}

/**
 * Запечатва заварения открит текст. Връща { sealed, skipped, errors } (броят редове).
 * Не хвърля: грешка на ред или на пакет се брои в errors и обхождането продължава/спира чисто.
 */
export async function runAtRestBackfill({ prisma = defaultPrisma, batch = 500 } = {}) {
  const wanted = clampBatch(batch);
  const totals = { sealed: 0, skipped: 0, errors: 0 };

  for (const table of TABLES) {
    const delegate = prisma[table.model];
    const take = Math.min(wanted, table.take ?? wanted);
    let cursor = null;
    for (;;) {
      const parts = [table.where, cursor !== null ? { id: { gt: cursor } } : null].filter(Boolean);
      let rows;
      try {
        rows = await delegate.findMany({
          ...(parts.length ? { where: parts.length === 1 ? parts[0] : { AND: parts } } : {}),
          select: table.select,
          orderBy: { id: "asc" },
          take,
        });
      } catch {
        // Пакетът не се прочете — таблицата се спира, без текста на грешката (може да носи данни).
        totals.errors++;
        break;
      }
      for (const row of rows) {
        try {
          const plan = table.plan(row);
          if (!plan) { totals.skipped++; continue; }
          const { count } = await delegate.updateMany(plan);
          if (count > 0) totals.sealed++;
          else totals.skipped++; // паралелна редакция — следващият пуск я догонва
        } catch {
          totals.errors++;
        }
      }
      if (rows.length < take) break;
      cursor = rows[rows.length - 1].id;
    }
  }

  if (totals.sealed || totals.errors) {
    console.log(`🔐 atRestBackfill: sealed=${totals.sealed} skipped=${totals.skipped} errors=${totals.errors}`);
  }
  return totals;
}
