// backend/src/jobs/whitelabelToken.js
// 3.18.0, К1 (docs/AGENCY_REMOVAL_SPEC.md) — метла за белия токен.
//
// ЗАЩО: EULA 8.4/8.6 обещава, че съхраненото копие на токена на белия бот се унищожава до 30 дни след
// края на правото на White-label или след махане на бота. Нищо не го правеше — шифрованият токен
// живееше безсрочно. Задачата върви нощем (scheduler.js, '50 3 * * *', след дунинга).
//
// Часовникът е `servers.customBotIdleSince`:
//   • първо виждане БЕЗ право (или с махнат бот) → idleSince = botRemovedAt ?? now (по-ранният остава);
//   • правото се върне преди срока → idleSince = null, токенът остава;
//   • idleSince <= now − срока → унищожаваме токен, име, аватар, пауза и часовник, пишем одит
//     (без токен и шифротекст) и казваме на бота да спре белия клиент.
// „Без право“ = !getServerTier(id).hasWhiteLabel || botRemovedAt != null. Спрян бот С право не е „без право“.
// Грешка от getServerTier → редът не се пипа (fail-safe: не унищожаваме по предположение), брои се в errors.

import { prisma } from "../lib/prisma.js";
import { getServerTier } from "../lib/premium.js";
import { reconcileWhitelabel } from "../services/botNotifier.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const PAGE = 500;
const DEFAULT_DAYS = 28;
// LG9 (ревю на 3.18.0): обещанието е „no later than 30 days“, а метлата върви веднъж на 24 ч — при
// срок 30 унищожаването ставаше на ден 30–31. Таван 28 → най-късно ден 28–29, в рамките на обещанието.
const MAX_DAYS = 28;

/** Срокът в дни: подразбиране 28, нечислов → 28, затиснат в [1, 28]. Чете се при всяко извикване. */
export function retentionDays() {
  const raw = process.env.WHITELABEL_TOKEN_RETENTION_DAYS;
  const n = raw === undefined || String(raw).trim() === "" ? DEFAULT_DAYS : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_DAYS;
  return Math.min(MAX_DAYS, Math.max(1, n));
}

/**
 * @param {{ now?: Date }} [opts]
 * @returns {Promise<{ marked: number, cleared: number, destroyed: number, errors: number }>}
 */
export async function runWhitelabelTokenSweep({ now = new Date() } = {}) {
  const result = { marked: 0, cleared: 0, destroyed: 0, errors: 0 };
  const cutoff = new Date(now.getTime() - retentionDays() * MS_PER_DAY);
  let last = null;

  for (;;) {
    const rows = await prisma.server.findMany({
      where: {
        ...(last !== null && { id: { gt: last } }),
        OR: [{ customBotToken: { not: null } }, { customBotName: { not: null } }, { customBotAvatar: { not: null } }],
      },
      select: { id: true, botRemovedAt: true, customBotIdleSince: true },
      orderBy: { id: "asc" },
      take: PAGE,
    });
    if (!rows.length) break;
    last = rows[rows.length - 1].id;

    for (const row of rows) {
      try {
        await sweepOne(row, { now, cutoff, result });
      } catch (err) {
        // Само съобщението — Prisma грешките не носят токена, но не логваме обекта на реда.
        result.errors += 1;
        console.error(`[whitelabel-token] ${row.id}:`, err?.message);
      }
    }
    if (rows.length < PAGE) break;
  }
  return result;
}

const withoutRight = (tier, row) => !tier.hasWhiteLabel || row.botRemovedAt != null;

async function sweepOne(row, { now, cutoff, result }) {
  const tier = await getServerTier(row.id); // грешка → хвърля, редът не се пипа
  let idleSince = row.customBotIdleSince ?? null;

  if (!withoutRight(tier, row)) {
    if (idleSince) {
      // Правото се върна преди срока: часовникът спира, токенът остава.
      const r = await prisma.server.updateMany({
        where: { id: row.id, customBotIdleSince: { not: null } },
        data: { customBotIdleSince: null },
      });
      if (r.count) result.cleared += 1;
    }
    return;
  }

  if (!idleSince) {
    idleSince = row.botRemovedAt ?? now;
    const r = await prisma.server.updateMany({
      where: { id: row.id, customBotIdleSince: null },
      data: { customBotIdleSince: idleSince },
    });
    if (r.count) result.marked += 1;
  }

  if (idleSince.getTime() > cutoff.getTime()) return; // срокът още тече

  // Покупка в последния момент: пак getServerTier точно преди записа.
  const fresh = await getServerTier(row.id);
  if (!withoutRight(fresh, row)) return;

  // Условен запис: ако междувременно часовникът е нулиран, не улучва и нищо не се пише.
  const del = await prisma.server.updateMany({
    where: { id: row.id, customBotIdleSince: { lte: cutoff } },
    data: {
      customBotToken: null, customBotName: null, customBotAvatar: null,
      customBotPausedAt: null, customBotIdleSince: null,
    },
  });
  if (!del.count) return;
  result.destroyed += 1;

  // Одитът е без токен и шифротекст.
  try {
    await prisma.auditLog.create({
      data: {
        actorId: null, actorTag: "SYSTEM", serverId: row.id, action: "WHITELABEL_TOKEN_DESTROYED",
        targetId: row.id, metadata: { idleSince: idleSince.toISOString(), retentionDays: retentionDays() },
      },
    });
  } catch (err) {
    result.errors += 1;
    console.error(`[whitelabel-token] одитът за ${row.id} не се записа:`, err?.message);
  }
  // Ботът да спре белия клиент; провал тук не връща токена (записът вече е изтрит).
  try { await reconcileWhitelabel(row.id); } catch (err) {
    console.warn(`[whitelabel-token] reconcile ${row.id}:`, err?.message);
  }
}
