// bot/src/utils/ticketAccess.js
// Личното право на бота в каналите, които той създава или мести (docs/TICKET_MOVE_PRIORITY_SPEC.md, §3).
// Каналът забранява „вижда канала“ на @everyone; без този запис бот без Administrator не вижда
// собствения си тикет (docs.discord.com/developers/topics/permissions — забраната в канала се
// прилага след правата на ниво сървър и само Administrator я прескача).
import { OverwriteType, PermissionFlagsBits as F } from "discord.js";

// Без Manage Roles: при създаване на канал Discord го приема само от администратор.
const NEEDED = [
  F.ViewChannel, F.SendMessages, F.ReadMessageHistory, F.EmbedLinks, F.AttachFiles,
  F.ManageChannels, F.ManageMessages, F.PinMessages,
];

/**
 * Записът на бота — само права, които той има на ниво сървър: за липсващо Discord отказва целия канал.
 * @returns {{ id: string, type: number, allow: bigint[] } | null} null, ако ботът не е в кеша
 */
export function botAccessOverwrite(guild) {
  const me = guild?.members?.me;
  if (!me?.id || !me.permissions?.has) return null;
  return { id: me.id, type: OverwriteType.Member, allow: NEEDED.filter((bit) => me.permissions.has(bit)) };
}
