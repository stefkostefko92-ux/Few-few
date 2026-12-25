// backend/src/lib/game/shopExpiry.js
// Изтичане на временните роли от магазина (v50). Изнесено от scheduler.js,
// за да има поведенчески тест: вътре в задачата `notifyBot` се викаше БЕЗ
// импорт (останалите задачи го импортират динамично) — първата изтекла роля
// хвърляше ReferenceError и нито една временна роля не се махаше никога
// (визуален/агентски одит 25.09.2026).
import { prisma } from "../prisma.js";
import { adoptExpiredRole, botRefusal, isPaidRole, noteRemoved, restoreIfPaid } from "../tempRoles.js";
import { notifyBot as defaultNotify } from "../../services/botNotifier.js";

/** Човек извън сървъра: без това „лепкавите роли“ му връщаха изтеклата роля завинаги (3.22.1). */
async function dropFromSnapshot({ serverId, userId, roleId }) {
  const snap = await prisma.memberRoleSnapshot.findUnique({ where: { serverId_userId: { serverId, userId } }, select: { roleIds: true } });
  if (!snap?.roleIds.includes(roleId)) return;
  const roleIds = snap.roleIds.filter((r) => r !== roleId);
  if (roleIds.length) await prisma.memberRoleSnapshot.updateMany({ where: { serverId, userId }, data: { roleIds } });
  else await prisma.memberRoleSnapshot.deleteMany({ where: { serverId, userId } });
}

/**
 * Маха изтеклите роли и отбелязва покупките като изтекли.
 * - Ролята е СНИМКАТА от покупката (`roleId`), не текущата роля на артикула:
 *   смяна или изтриване на артикула вече не маха чужда роля и не оставя вечна.
 * - Друга, още валидна покупка на същата роля → ролята остава, тази покупка
 *   само се отбелязва (иначе вторият платен срок изгаряше).
 * - Активна временна роля (/tr, v72) със същия ID → ролята остава до своя срок.
 * - Ботът недостъпен → покупката остава за следващото пускане (идемпотентно).
 * - Ботът отговори, но не може (права, йерархия, още се свързва) → `adoptExpiredRole` поема опитите;
 *   покупката не държи опашката, а ролята не остава завинаги (3.22.1).
 */
export async function expireShopPurchases({ now = new Date(), notify = defaultNotify, take = 200 } = {}) {
  const due = await prisma.shopPurchase.findMany({
    where: { expiresAt: { lte: now }, revokedAt: null, server: { botRemovedAt: null } },
    orderBy: { expiresAt: "asc" },
    take,
  });
  let revoked = 0;
  let kept = 0;
  for (const p of due) {
    if (p.itemType === "ROLE" && p.roleId) {
      const role = { serverId: p.serverId, userId: p.userId, roleId: p.roleId };
      if (await isPaidRole(role, now)) {
        kept++;
      } else {
        if (await prisma.tempRole.count({ where: { ...role, expiresAt: { gt: now } } })) {
          kept++;
        } else {
          const r = await notify("GAME_ROLE_REVOKE", { ...role, purchaseId: p.id });
          if (!r) continue;
          if (!r.ok) await adoptExpiredRole(role, botRefusal(r), now);
          else {
            noteRemoved(role);
            await restoreIfPaid(role, notify, { now });
          }
        }
        await dropFromSnapshot(role);
      }
    }
    await prisma.shopPurchase.update({ where: { id: p.id }, data: { revokedAt: new Date() } });
    revoked++;
  }
  return { due: due.length, revoked, kept };
}
