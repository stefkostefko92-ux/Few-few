// bot/src/utils/ticketHandMove.js
// Права на тикет, сменени НА РЪКА в Discord (docs/TICKET_MOVE_PRIORITY_SPEC.md, М38, М39, М41, М43).
//
// „Sync permissions“ при местене и „Sync Now“ заменят всички права с тези на категорията и отворилият губи тикета си.
// Той го вижда винаги, освен ако екипът го е махнал (решения на собственика, 27.12.2026), затова достъпът му се
// връща. Другите, добавени поименно, не се връщат: синхронизирал ги е администратор.
// Смени ли администратор само личния достъп на отворилия, това е решение за него и тикетът го помни.
import { OverwriteType, PermissionFlagsBits as F } from "discord.js";
import api, { markOpenerRemoved } from "./api.js";
import { inServer, isOwnGrant, letOpenerIn, openerOf } from "./ticketAccess.js";
import { settleOpener } from "./ticketLifecycle.js";

const sees = (ow) => ow?.allow?.has(F.ViewChannel) === true;

/** Не хвърля: правата вече са сменени, а следващото местене през бота също връща достъпа. */
export async function keepOpener(before, after) {
  const was = before?.permissionOverwrites?.cache;
  const now = after?.permissionOverwrites?.cache;
  if (!was || !now) return;
  const synced = before.parentId !== after.parentId || after.permissionsLocked === true;
  // Достъп, дошъл от категорията, не е решение за точно този тикет: при синхронизиране важат само загубилите.
  const changed = new Set([...was.values(), ...now.values()]
    .filter((ow) => ow.type === OverwriteType.Member && sees(was.get(ow.id)) !== sees(now.get(ow.id)) && (!synced || sees(was.get(ow.id))))
    .map((ow) => ow.id));
  if (!changed.size) return;
  try {
    // Само отворен тикет; 404 = обикновен канал или затворен тикет.
    const { data: ticket } = await api.get(`/bot/ticket/by-channel/${after.id}`);
    if (ticket?.serverId !== after.guild.id || !changed.has(ticket.creatorId)) return;
    if (!synced) {
      const removed = !sees(now.get(ticket.creatorId)); // към момента: `now` е живият кеш
      if (!removed && isOwnGrant(after.id, ticket.creatorId)) return; // върнал го е ботът, не човек (М45)
      if (removed !== (ticket.creatorRemoved === true)) await markOpenerRemoved(ticket, removed);
      return;
    }
    if (!openerOf(ticket) || !(await inServer(after.guild, ticket.creatorId))) return;
    await letOpenerIn(after, ticket.creatorId, "The person who opened the ticket keeps access");
    await settleOpener(after, after.guild, ticket.creatorId, ticket.panel);
  } catch (err) {
    if (err?.response?.status !== 404) console.warn(`[ticket:hand-move] ${after.id}: ${err?.code ?? ""} ${err?.message}`);
  }
}
