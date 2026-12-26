// bot/src/events/guildBanRemove.js
// Server Event Logging — category "moderation", action "member_unban".
// Изисква GatewayIntentBits.GuildModeration.
// Актьор best-effort от audit log (MemberBanRemove). Закача се и на white-label.

import { logServerEvent, fetchAuditActor, isEventCategoryEnabled, AuditLogEvent } from "../utils/serverEventLog.js";
import { forgetRoles } from "../utils/stickyRoles.js";

function tagOf(user) {
  if (!user) return null;
  return user.discriminator && user.discriminator !== "0"
    ? `${user.username}#${user.discriminator}`
    : user.username;
}

export default {
  name: "guildBanRemove",
  once: false,
  async execute(ban) {
    try {
      const guild = ban.guild;
      if (!guild?.id) return;

      // Банът може да е станал, докато ботът е бил спрян: тогава записите още ги има и ролите щяха да се върнат
      // при влизането му (ВР8.5). Преди гейта за логване — както в guildBanAdd.
      if (ban.user?.id) await forgetRoles(guild.id, ban.user.id);

      // Гейт ПРЕДИ audit-log fetch (rate limit) — виж messageDelete.
      if (!(await isEventCategoryEnabled(guild.id, "moderation"))) return;

      const targetId = ban.user?.id;
      if (!targetId) return;

      const actor = await fetchAuditActor(guild, AuditLogEvent.MemberBanRemove, targetId);

      await logServerEvent(ban.client, guild, {
        category: "moderation",
        action: "member_unban",
        targetId,
        targetTag: tagOf(ban.user),
        actorId: actor?.executorId || null,
        actorTag: actor?.executorTag || null,
        metadata: actor?.reason ? { reason: actor.reason } : null,
      });
    } catch (err) {
      console.warn(`[guildBanRemove] error: ${err?.message}`);
    }
  },
};
