// backend/src/lib/blacklist.js
// v51 — ЕДНО определение за „в черния списък ли е потребителят“. Досега бяха
// три проверки на един булев флаг (middleware, входът, ботът); със срока
// (blacklistedUntil) три копия биха дрейфнали — изтекъл срок трябва да пуска
// човека навсякъде едновременно.

/** Активен ли е черният списък: флагът е вдигнат и срокът (ако има) не е изтекъл. */
export function isBlacklistActive(user, now = new Date()) {
  if (!user?.isBlacklisted) return false;
  if (!user.blacklistedUntil) return true;
  return new Date(user.blacklistedUntil) > now;
}

/** Полетата, които isBlacklistActive чете — за изричен Prisma select. */
export const BLACKLIST_SELECT = Object.freeze({ isBlacklisted: true, blacklistedUntil: true });

/**
 * Изтекло блокиране се маха цялото — флаг, причина и дати (3.19.0, Д18.3): политиката обещава, че причината
 * се пази само докато блокирането важи. Условието е в самата заявка: блокиране, подновено междувременно от
 * админ, не се пипа. Без `userId` — всички изтекли (нощната задача).
 */
export function clearExpiredBlocks(db, userId = null, now = new Date()) {
  return db.user.updateMany({
    where: { ...(userId && { id: userId }), isBlacklisted: true, blacklistedUntil: { lte: now } },
    data: { isBlacklisted: false, blacklistReason: null, blacklistedAt: null, blacklistedUntil: null },
  });
}
