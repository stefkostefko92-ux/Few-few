// backend/src/lib/ticketPriority.js
// 3.24.1 — един запис на приоритета за таблото и /ticket priority.
import { prisma } from "./prisma.js";
import { writeAudit } from "./auditLog.js";
import { ACTIVE_TICKET } from "./ticketMove.js";

/**
 * „Сменен ли е“ решава самият запис, не прочетеното преди него: от двама, които натискат едновременно, само
 * единият сменя нещо — и само той тагва ролите на новия приоритет.
 * @returns {Promise<{ changed: boolean }|null>} null = тикетът вече е затворен
 */
export async function setTicketPriority(ticket, priority, { actorId = null, via } = {}) {
  const where = { id: ticket.id, serverId: ticket.serverId, status: { in: ACTIVE_TICKET } };
  const lastActivityAt = new Date();
  const { count } = await prisma.ticket.updateMany({ where: { ...where, priority: { not: priority } }, data: { priority, lastActivityAt } });
  if (!count) {
    const same = await prisma.ticket.updateMany({ where, data: { lastActivityAt } });
    return same.count ? { changed: false } : null;
  }
  await writeAudit({
    actorId, actorTag: actorId ? undefined : "SYSTEM", serverId: ticket.serverId,
    action: "TICKET_PRIORITY_CHANGED", targetId: ticket.id, metadata: { priority, from: ticket.priority, via },
  });
  return { changed: true };
}
