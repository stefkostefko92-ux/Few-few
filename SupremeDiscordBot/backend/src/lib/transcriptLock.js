// backend/src/lib/transcriptLock.js
// Една заключалка в базата за ВСЕКИ път, който пише транскрипт от редовете на тикета
// (ревю на Разбивача F3 и ревю на Кодаджията, 16.12.2026). Гейтът е
// __tests__/transcriptLock.test.js: генериране извън заключена транзакция чупи теста.
//
// Пътищата: изтриването по искане (lib/dsr.js) и регенерирането след него, затварянето
// (lib/ticketClose.js), архивирането и регенерирането по заявка на бота (routes/bot.js),
// първото отваряне на архива (routes/archive.js) и нощното възстановяване
// (lib/transcriptRestore.js).
//
// Без нея: пътят чете тикета, изтриването анонимизира редовете и регенерира
// транскриптите (празните ги пропуска), после пътят пише HTML от стария прочит — името и
// текстът на изтрития човек остават, а одитът казва DSR_ERASED.
//
// Serializable не помага: Postgres засича конфликта само ако И ДВЕТЕ транзакции са
// serializable, а изтриването е ReadCommitted. Затова transaction-scoped advisory lock,
// взет като ПЪРВА заявка в транзакцията; освобождава се сам при COMMIT или ROLLBACK.
// Пътищата, които пишат, взимат СПОДЕЛЕНАТА форма — не се чакат помежду си (иначе всички
// затваряния по всички сървъри минаваха едно по едно). Изтриването взима ИЗКЛЮЧИТЕЛНАТА
// на същия ключ: чака текущите пътища и спира новите, докато трае.
// Транзакциите остават ReadCommitted: при RepeatableRead или Serializable снимката се
// взима на първата заявка (самото заключване), преди чакането, и четенето след него пак
// би било остаряло.
//
// Чакането е ограничено (lock_timeout, само за тази транзакция) под срока на
// транзакцията: при задръстване пада чисто с грешка от Postgres, а не на таймаута на
// Prisma, който може да остави заявката да чака на заета връзка. Срокът на транзакцията е
// под таймаута на бота към бекенда (bot/src/utils/api.js, 10 s) — иначе ботът отчита
// провал, докато бекендът довършва затварянето.
//
// Ключът е постоянен bigint литерал (без параметър — да не зависи от това как драйверът
// типизира числото и коя от двете сигнатури на pg_advisory_xact_lock избира Postgres).

import { prisma } from "./prisma.js";

export const LOCK_WAIT_MS = 4_000;
export const TX_TIMEOUT_MS = 8_000;

/** @param {{ exclusive?: boolean }} [opts] exclusive — само за изтриването по искане (lib/dsr.js). */
export async function lockTranscripts(tx, { exclusive = false } = {}) {
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${LOCK_WAIT_MS}ms`}, true)`;
  if (exclusive) await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(7316402158)`;
  else await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock_shared(7316402158)`;
}

/** Четене и запис на транскрипт в една транзакция под споделената заключалка. */
export function withTranscriptLock(fn) {
  return prisma.$transaction(async (tx) => {
    await lockTranscripts(tx);
    return fn(tx);
  }, { timeout: TX_TIMEOUT_MS });
}

// Формата е проверена на живо (Prisma 5.22 + Postgres 16, 16.12.2026): изтеклото чакане на
// заключалката идва като P2010 с meta.code 55P03, изтеклият срок на транзакцията — P2028.
/** Изтекло чакане на заключалката (lock_timeout) — изтриване по искане я държи. */
export function isLockTimeout(err) {
  return err?.code === "P2010" && err?.meta?.code === "55P03";
}

/** Заключалката е заета: изтекло чакане или изтекъл срок на транзакцията. */
export function isTranscriptBusy(err) {
  return isLockTimeout(err) || err?.code === "P2028";
}
