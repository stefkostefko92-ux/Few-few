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
// Транзакциите остават ReadCommitted: при RepeatableRead или Serializable снимката се
// взима на първата заявка (самото заключване), преди чакането, и четенето след него пак
// би било остаряло.
//
// Чакането е ограничено (lock_timeout, само за тази транзакция) под срока на
// транзакцията: при задръстване пада чисто с грешка от Postgres, а не на таймаута на
// Prisma, който може да остави заявката да чака на заета връзка.
//
// Ключът е постоянен bigint литерал (без параметър — да не зависи от това как драйверът
// типизира числото и коя от двете сигнатури на pg_advisory_xact_lock избира Postgres).

import { prisma } from "./prisma.js";

export const LOCK_WAIT_MS = 10_000;
export const TX_TIMEOUT_MS = 15_000;

export async function lockTranscripts(tx) {
  await tx.$queryRaw`SELECT set_config('lock_timeout', ${`${LOCK_WAIT_MS}ms`}, true)`;
  await tx.$queryRaw`SELECT 1 AS ok FROM pg_advisory_xact_lock(7316402158)`;
}

/** Четене и запис на транскрипт в една транзакция под общата заключалка. */
export function withTranscriptLock(fn) {
  return prisma.$transaction(async (tx) => {
    await lockTranscripts(tx);
    return fn(tx);
  }, { timeout: TX_TIMEOUT_MS });
}
