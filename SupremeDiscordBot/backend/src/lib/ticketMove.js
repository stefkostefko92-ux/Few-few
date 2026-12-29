// backend/src/lib/ticketMove.js
// 3.24.0 — записът след /ticket move (docs/TICKET_MOVE_PRIORITY_SPEC.md, §1). Discord частта е в бота
// (bot/src/utils/ticketCategory.js); тук се решава кой е екипът на преместения тикет и се пази в него.
import { z } from "zod/v3";
import { prisma } from "./prisma.js";
import { writeAudit } from "./auditLog.js";
import { loadTicketPanel } from "./ticketPanel.js";
import { normalizeTicketSettings } from "./ticketSettings.js";

const snowflake = z.string().regex(/^\d{17,20}$/);
const roleIds = z.array(snowflake).max(500);
const rowId = z.string().max(40).nullable();
export const ACTIVE_TICKET = ["OPEN", "CLAIMED"];

/** Махнал ли е екипът отворилия (3.24.2). Само за отворен тикет на този сървър; връща дали е записано. */
export async function setOpenerRemoved({ id, serverId }, creatorRemoved) {
  const { count } = await prisma.ticket.updateMany({ where: { id, serverId, status: { in: ACTIVE_TICKET } }, data: { creatorRemoved } });
  return count > 0;
}
export const openerMarkSchema = z.object({ serverId: snowflake, removed: z.boolean() });

/** Какво връща ботът след местенето. */
export const ticketMoveSchema = z.object({
  categoryId: snowflake,
  fromCategoryId: snowflake.nullish(),
  roleIds,
  modRoleIds: roleIds.default([]),
  /** Как е бил тикетът, преди ботът да започне (от `by-channel`). */
  before: z.object({ panelId: rowId, formId: rowId, movedCategoryId: snowflake.nullable() }).optional(),
  /** Защо се мести, ако не го е поискал човек: приоритетът има категория (3.25.0). */
  cause: z.literal("priority").optional(),
});

/**
 * Екипът: роля С ДОСТЪП от категорията, която може да управлява съобщения в нея, е екип на друга форма
 * или панел на сървъра, или вече е била екипът на тикета. Другите роли с достъп само виждат.
 */
export function movedTeam({ serverId, roleIds: withAccess, modRoleIds, currentTeam, serverTeams }) {
  const staff = new Set([...modRoleIds, ...currentTeam, ...serverTeams]);
  return [...new Set(withAccess)].filter((r) => r !== serverId && staff.has(r));
}

/** Ролите за поддръжка на всички форми и панели на сървъра. */
async function serverTeamRoleIds(serverId) {
  const [panels, forms] = await Promise.all([
    prisma.panel.findMany({ where: { serverId }, select: { supportRoleIds: true } }),
    prisma.form.findMany({ where: { serverId }, select: { ticketSettings: true } }),
  ]);
  return [...panels.flatMap((p) => p.supportRoleIds), ...forms.flatMap((f) => normalizeTicketSettings(f.ticketSettings).supportRoleIds)];
}

/**
 * Записва местенето с одит — само ако тикетът е още отворен и е такъв, какъвто беше ПРЕДИ Discord. Иначе
 * закъснял запис би дал на тикета екип от категория, в която вече не е (/escalate или второ местене).
 * `ticket` е прочетен преди Discord; от командата той е прочетен след това и важи `move.before`.
 * @returns {Promise<{ teamRoleIds?: string[], refused?: "closed" | "elsewhere" }>}
 */
export async function recordTicketMove(ticket, move, { actorId = null, via = "discord" } = {}) {
  const current = await loadTicketPanel(ticket);
  const teamRoleIds = movedTeam({
    serverId: ticket.serverId, roleIds: move.roleIds, modRoleIds: move.modRoleIds,
    currentTeam: current?.supportRoleIds || [], serverTeams: await serverTeamRoleIds(ticket.serverId),
  });
  const { panelId, formId, movedCategoryId } = move.before ?? ticket;
  const saved = await prisma.ticket.updateMany({
    where: { id: ticket.id, serverId: ticket.serverId, status: { in: ACTIVE_TICKET }, panelId, formId, movedCategoryId },
    data: { movedCategoryId: move.categoryId, teamRoleIds, lastActivityAt: new Date() },
  });
  if (!saved.count) {
    const open = await prisma.ticket.count({ where: { id: ticket.id, serverId: ticket.serverId, status: { in: ACTIVE_TICKET } } });
    return { refused: open ? "elsewhere" : "closed" };
  }
  await writeAudit({
    actorId, actorTag: actorId ? undefined : "SYSTEM", serverId: ticket.serverId,
    action: "TICKET_CATEGORY_MOVED", targetId: ticket.id,
    metadata: { fromCategoryId: move.fromCategoryId ?? null, toCategoryId: move.categoryId, teamRoleIds, via, ...(move.cause && { cause: move.cause }) },
  });
  return { teamRoleIds };
}

/** Друг панел (/escalate, „Премести в панел“) отменя местенето: екипът пак е на панела. */
export const CLEAR_MOVE = Object.freeze({ movedCategoryId: null, teamRoleIds: [] });
