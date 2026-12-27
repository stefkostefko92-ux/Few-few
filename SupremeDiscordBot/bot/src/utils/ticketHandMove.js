// bot/src/utils/ticketHandMove.js
// Канал на тикет, преместен НА РЪКА в Discord със „Sync permissions“ (или натиснат „Sync Now“): Discord заменя
// всички права с тези на категорията и отворилият губи тикета си. Той го вижда винаги (решение на собственика,
// 27.12.2026; docs/TICKET_MOVE_PRIORITY_SPEC.md, М38, М39), затова достъпът му се връща.
// Другите, добавени поименно, не се връщат: синхронизирал ги е администратор.
import { OverwriteType, PermissionFlagsBits as F } from "discord.js";
import api from "./api.js";
import { inServer, letOpenerIn } from "./ticketAccess.js";
import { hideOpenerIfClosed } from "./ticketLifecycle.js";

const sees = (ow) => ow?.allow?.has(F.ViewChannel) === true;

/** Не хвърля: каналът вече е преместен, а следващото местене през бота също връща достъпа. */
export async function keepOpener(before, after) {
  const was = before?.permissionOverwrites?.cache;
  const now = after?.permissionOverwrites?.cache;
  // Скриване на ръка без местене и без синхронизиране е решение на администратора.
  if (!was || !now || (before.parentId === after.parentId && !after.permissionsLocked)) return;
  const lost = new Set([...was.values()]
    .filter((ow) => ow.type === OverwriteType.Member && sees(ow) && !sees(now.get(ow.id))).map((ow) => ow.id));
  if (!lost.size) return;
  try {
    // Само отворен тикет; 404 = обикновен канал или затворен тикет.
    const { data: ticket } = await api.get(`/bot/ticket/by-channel/${after.id}`);
    if (ticket?.serverId !== after.guild.id || !lost.has(ticket.creatorId) || !(await inServer(after.guild, ticket.creatorId))) return;
    await letOpenerIn(after, ticket.creatorId, "The person who opened the ticket keeps access");
    await hideOpenerIfClosed(after, after.guild, ticket.creatorId, ticket.panel);
  } catch (err) {
    if (err?.response?.status !== 404) console.warn(`[ticket:hand-move] ${after.id}: ${err?.code ?? ""} ${err?.message}`);
  }
}
