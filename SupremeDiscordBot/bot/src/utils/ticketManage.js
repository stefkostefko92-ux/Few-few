// bot/src/utils/ticketManage.js
// Действия с тикет, поискани от таблото — същото като командите в Discord (паритет, 28.11.2026):
//   priority → обява в канала (/ticket priority)      rename → /rename
//   add, remove → /ticket add|remove                   move → /escalate (moveTicketToPanel)
//   category → /ticket move (moveTicketToCategory)
// Правата и Premium се проверяват в backend-а ПРЕДИ да стигне дотук; тук е само Discord.
import { buildStatusEmbed } from "./embed.js";
import { priorityColor } from "./priority.js";
import { INFO, SUCCESS, WARNING } from "./colors.js";
import { moveTicketToPanel, settleOpener } from "./ticketLifecycle.js";
import { moveTicketToCategory } from "./ticketCategory.js";
import { openerOf, outAlready } from "./ticketAccess.js";
import { rolePingPayload } from "./ticketPing.js";
import { renameChannel } from "./channelPatch.js";
import { ourBotIds } from "../services/guildScope.js";
import { t, resolveLangForGuild } from "../i18n/index.js";

const REASON = "Supreme Bot: change from the dashboard";
const rethrow = (err) => { throw err; };
const notAMember = { ok: false, code: "NOT_A_MEMBER" };

/**
 * 3.18.3: добавеният човек се обявява В КАНАЛА — вижда го всеки в тикета, а добавеният получава
 * известие (споменаване в content; в embed споменаване не пингва). Пингва се САМО добавеният.
 * Ползва се от /ticket add и от таблото. Обявата не е критична — провалът ѝ не проваля добавянето.
 */
export async function announceUserAdded(channel, userId, { by, lang = "en" } = {}) {
  const user = `<@${userId}>`;
  const body = by ? t("tkt.userAddedBodyBy", lang, { user, by: String(by) }) : t("tkt.userAddedBody", lang, { user });
  await channel.send({
    content: user,
    embeds: [buildStatusEmbed(t("tkt.userAddedTitle", lang), body, SUCCESS, { client: channel.client })],
    allowedMentions: { parse: [], users: [String(userId)] },
  }).catch(() => {});
}

/**
 * 3.18.4: и премахнатият човек се обявява В КАНАЛА. Разлика с добавянето: той вече не вижда канала —
 * пинг би му дал известие към канал, който не може да отвори. Затова не се пингва НИКОЙ; името стои
 * в embed-а (там споменаване не пингва). Обявата не е критична — провалът ѝ не проваля премахването.
 */
export async function announceUserRemoved(channel, userId, { by, lang = "en" } = {}) {
  const user = `<@${userId}>`;
  const body = by ? t("tkt.userRemovedBodyBy", lang, { user, by: String(by) }) : t("tkt.userRemovedBody", lang, { user });
  await channel.send({
    embeds: [buildStatusEmbed(t("tkt.userRemovedTitle", lang), body, WARNING, { client: channel.client })],
    allowedMentions: { parse: [] },
  }).catch(() => {});
}

/** 3.24.0: обявата за местенето в друга категория — кой, откъде, накъде. Не тагва никого. */
export async function announceTicketMoved(channel, { from, to, by, lang = "en" }) {
  const names = { from: from?.name || "—", to: to.name };
  const body = by ? t("tkt.movedBodyBy", lang, { ...names, by: String(by) }) : t("tkt.movedBody", lang, names);
  await channel.send({
    embeds: [buildStatusEmbed(t("tkt.movedTitle", lang), body, INFO, { client: channel.client })],
    allowedMentions: { parse: [] },
  }).catch(() => {});
}

/**
 * Човекът за /ticket add|remove — САМО член на сървъра, никога роля или @everyone.
 * discord.js приема и ID на роля в permissionOverwrites (резолвва първо роля), затова
 * суровото ID би могло да отвори тикета за целия сървър (ревю на Кодаджията, 28.11.2026).
 */
async function memberOf(guild, userId) {
  if (!userId || userId === guild.id || guild.roles?.cache?.has?.(userId)) return null;
  return guild.members.fetch(userId).catch(() => null);
}

const idsOf = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === "string") : []);

/**
 * `creatorId`, `creatorRemoved` — при местене: отворилият и махнал ли го е екипът (М41).
 * `opener` — при „Махни“: човекът е отворилият; няма ли вече личен достъп, махането е успешно (М44).
 */
export async function manageTicket({
  guild, channel, action, priority, name, userId, currentPanel, targetPanel,
  categoryId, teamRoleIds, pingRoleIds, supportRoleIds, renameWaitMs, creatorId = null, creatorRemoved = false, opener = false,
}) {
  const thread = channel.isThread?.() === true;
  const ticket = { creatorId, creatorRemoved };
  switch (action) {
    case "priority": {
      const lang = await resolveLangForGuild(guild.id);
      await channel.send({
        // pingRoleIds: ролите на новия приоритет от записаната форма (само при реална смяна).
        ...rolePingPayload(pingRoleIds, {
          guildId: guild.id, hasRole: (id) => guild.roles?.cache?.has?.(id) === true,
          restrictTo: thread ? idsOf(supportRoleIds) : undefined,
        }),
        embeds: [buildStatusEmbed("🎯 Ticket Priority", t("ticket.priorityUpdated", lang, { priority }), priorityColor(priority), { client: channel.client })],
      });
      return { ok: true };
    }
    case "rename": {
      const { queued } = await renameChannel(channel, name, REASON, renameWaitMs);
      return queued ? { ok: true, queued } : { ok: true };
    }
    case "add": {
      const member = await memberOf(guild, userId);
      if (!member) return notAMember;
      if (thread) await channel.members.add(member.id);
      else await channel.permissionOverwrites.create(member, { ViewChannel: true, SendMessages: true, ReadMessageHistory: true });
      await announceUserAdded(channel, member.id, { lang: await resolveLangForGuild(guild.id).catch(() => "en") });
      return { ok: true };
    }
    case "remove": {
      // Наш бот не се маха: без личното си право той губи канала.
      if (!userId || userId === guild.id || userId === guild.members?.me?.id || ourBotIds(guild.id).has(userId) || guild.roles?.cache?.has?.(userId)) return notAMember;
      const member = await memberOf(guild, userId);
      const removed = async () => {
        await announceUserRemoved(channel, userId, { lang: await resolveLangForGuild(guild.id).catch(() => "en") });
        return { ok: true };
      };
      const refused = opener ? outAlready : rethrow;
      if (thread) {
        await channel.members.remove(userId).catch(refused);
        return removed();
      }
      if (member) {
        await channel.permissionOverwrites.delete(member).catch(refused);
        return removed();
      }
      // Напуснал сървъра: махаме само ЛИЧНОТО право в канала (тип „член“), ако го има.
      const ow = channel.permissionOverwrites.cache?.get?.(userId);
      if (ow?.type === 1) { await ow.delete(REASON); return removed(); }
      return opener ? { ok: true } : notAMember;
    }
    case "move": {
      const r = await moveTicketToPanel(channel, guild, currentPanel, targetPanel, ticket);
      return { ok: true, warnings: r.warnings || [] };
    }
    case "category": {
      const from = channel.parent;
      const to = guild.channels.cache.get(categoryId) || await guild.channels.fetch(categoryId).catch(() => null);
      const r = await moveTicketToCategory(channel, to, { guild, teamRoleIds: idsOf(teamRoleIds), ticket });
      if (r.ok) await settleOpener(channel, guild, openerOf(ticket), { supportRoleIds: idsOf(teamRoleIds) });
      if (r.ok && !r.same) await announceTicketMoved(channel, { from, to, lang: await resolveLangForGuild(guild.id).catch(() => "en") });
      return r;
    }
    default:
      throw new Error(`unknown action: ${action}`);
  }
}

/** Търсене на член по име — за „добави човек“ в таблото. Навън излизат само ID и имена. */
export async function searchMembers(guild, query) {
  const found = await guild.members.search({ query, limit: 10 });
  return [...found.values()].map((m) => ({
    id: m.id,
    name: m.displayName || m.user?.globalName || m.user?.username || "",
    username: m.user?.username || "",
  }));
}
