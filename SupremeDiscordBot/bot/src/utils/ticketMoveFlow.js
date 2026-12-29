// bot/src/utils/ticketMoveFlow.js
// Местене в друга категория от начало до край: проверка → Discord → запис → какво да прочете човекът.
// Един път за /ticket move и за приоритет, който има категория (docs/TICKET_MOVE_PRIORITY_SPEC.md, §1 и §2).
import api from "./api.js";
import { t, resolveLangForGuild } from "../i18n/index.js";
import { describeActionConflict, describeTicketError } from "./ticketErrors.js";
import { announceTicketMoved } from "./ticketManage.js";
import { moveTicketToCategory } from "./ticketCategory.js";
import { openerOf } from "./ticketAccess.js";
import { settleOpener } from "./ticketLifecycle.js";

const CATEGORY_KEYS = {
  LOW: "priorityCategoryLowId", NORMAL: "priorityCategoryNormalId",
  HIGH: "priorityCategoryHighId", URGENT: "priorityCategoryUrgentId",
};
const REFUSED = { THREAD: "tkt.moveThread", BAD_CATEGORY: "tkt.moveBadCategory", CATEGORY_FULL: "tkt.err.maxChannels" };
const NO_ACCESS = new Set([50001, 50013]); // Missing Access · Missing Permissions
const JUST_INFO = new Set(["people", "private"]);
// Съобщението в Discord е до 2000 знака, а сървърът — до 250 роли.
const MAX_ROLES_SHOWN = 20;
const mentions = (roleIds) => roleIds.slice(0, MAX_ROLES_SHOWN).map((id) => `<@&${id}>`).join(" ")
  + (roleIds.length > MAX_ROLES_SHOWN ? ` +${roleIds.length - MAX_ROLES_SHOWN}` : "");

/**
 * Проверката за Premium е ПРЕДИ Discord; записът — след него (той казва кои роли имат достъп). Записът падне ли,
 * /ticket move със същата категория го довършва. Не хвърля.
 * @param {object} o
 * @param {object} o.ticket  редът от бекенда, с `panel` — екипът отпреди местенето
 * @param {object|null} o.category
 * @param {import("discord.js").User|null} [o.by]  кой мести; без човек (нов тикет) няма и обява в канала
 * @param {"priority"} [o.cause]  защо, ако местенето не е поискано изрично
 * @returns {Promise<{ok:false, lines:string[], closed?:boolean} | {ok:true, lines:string[], problems:string[], team:string[], closed:boolean}>}
 *   lines — за отговора; problems — само това, по което някой трябва да направи нещо; team — новият екип;
 *   closed — тикетът е затворен междувременно
 */
export async function moveTicketFlow({ channel, guild, ticket, category, by = null, cause, lang }) {
  const refuse = (text) => ({ ok: false, lines: [text] });
  if (channel.isThread?.()) return refuse(t(REFUSED.THREAD, lang));
  try {
    await api.get(`/bot/ticket/${ticket.id}/move-check`, { params: { serverId: guild.id } });
  } catch (err) {
    const code = err?.response?.data?.code;
    return { ...refuse(code ? describeActionConflict(code, lang) : t("tkt.err.generic", lang)), closed: code === "TICKET_NOT_OPEN" };
  }

  const from = channel.parent;
  const { panel } = ticket;
  // homeTeam: наблюдателите на формата, ако тикетът вече е местен веднъж.
  const current = [panel, panel?.homeTeam].flatMap((p) => p?.observerRoleIds || []).concat(panel?.supportRoleIds || []);
  let moved;
  try {
    moved = await moveTicketToCategory(channel, category, {
      guild, teamRoleIds: current, ticket, reason: by ? `Ticket moved by ${by.id}` : "Ticket priority",
    });
  } catch (err) {
    console.error(`[ticket:move] ${ticket.id}: ${err?.code} ${err?.message}`);
    return refuse(NO_ACCESS.has(Number(err?.code))
      ? t("tkt.moveMissingPerms", lang, { category: category.name })
      : describeTicketError(err, lang));
  }
  if (!moved.ok) return refuse(t(REFUSED[moved.code], lang));
  await settleOpener(channel, guild, openerOf(ticket), { supportRoleIds: current }); // екипът отпреди местенето

  let notSaved = "tkt.moveNotSaved";
  const saved = await api.post(`/bot/ticket/${ticket.id}/moved`, {
    serverId: guild.id, categoryId: category.id, fromCategoryId: moved.fromCategoryId,
    roleIds: moved.roleIds, modRoleIds: moved.modRoleIds, actorId: by?.id ?? null, ...(cause && { cause }),
    // Тикетът отпреди Discord: сменил ли го е някой междувременно, записът се отказва.
    before: { panelId: ticket.panelId ?? null, formId: ticket.formId ?? null, movedCategoryId: ticket.movedCategoryId ?? null },
  }).then((r) => r.data).catch((err) => {
    console.error(`[ticket:moved] ${ticket.id}: ${err?.message}`);
    if (err?.response?.data?.code === "TICKET_NOT_OPEN") notSaved = "tkt.moveClosed";
    return null;
  });

  if (by && !moved.same) {
    const gl = await resolveLangForGuild(guild.id).catch(() => lang);
    await announceTicketMoved(channel, { from, to: category, by, lang: gl });
  }
  const team = saved?.teamRoleIds || [];
  const viewers = saved ? moved.roleIds.filter((id) => !team.includes(id)) : [];
  const warning = (w) => t(`tkt.moveWarn.${w}`, lang);
  const canSee = viewers.length && t("tkt.moveViewers", lang, { roles: mentions(viewers) });
  const noTeam = viewers.length > 0 && !team.length;
  const problems = [
    !saved && t(notSaved, lang),
    noTeam && t("tkt.moveNoTeam", lang),
    ...moved.warnings.filter((w) => !JUST_INFO.has(w)).map(warning),
  ].filter(Boolean);
  const lines = [
    t(moved.same ? "tkt.moveSynced" : "tkt.moveOk", lang, { category: category.name }),
    team.length && t("tkt.moveTeam", lang, { roles: mentions(team) }),
    canSee,
    ...problems,
    ...moved.warnings.filter((w) => JUST_INFO.has(w)).map(warning),
  ].filter(Boolean);
  // „Никоя от тези роли“ без самите роли не казва нищо, когато бележката се чете отделно от отговора.
  return { ok: true, lines, problems: noTeam ? [canSee, ...problems] : problems, team: saved ? team : moved.modRoleIds, closed: notSaved === "tkt.moveClosed" };
}

/**
 * Приоритетът има категория → тикетът отива в нея (3.25.0). `null` — няма какво да се мести: без категория или
 * нишка (тя няма категория и това не е отказ).
 */
export async function moveForPriority({ channel, guild, ticket, priority, by, lang }) {
  const id = ticket.panel?.[CATEGORY_KEYS[priority]];
  if (!id || channel.isThread?.()) return null;
  const category = guild.channels.cache.get(id) || await guild.channels.fetch(id).catch(() => null);
  const r = await moveTicketFlow({ channel, guild, ticket, category, by, cause: "priority", lang });
  return r.ok ? r : { ...r, lines: [t("tkt.prioNotMoved", lang), ...r.lines] };
}
