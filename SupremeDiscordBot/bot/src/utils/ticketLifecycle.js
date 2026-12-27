// bot/src/utils/ticketLifecycle.js
// Т2/Т3/Т15 — ЕДНА bot-страна на жизнения цикъл на тикета.
//
// `closeTicket` се вика от ВСИЧКИ пътища: бутона Close, `/ticket close`,
// вътрешния маршрут за таблото, автозатварянето по неактивност и напусналия
// създател. Условният запис е в бекенда (`lib/ticketClose.js`): два
// едновременни опита дават ЕДНО съобщение, а тикет с нова активност не се
// затваря. Тук е само Discord частта — и тя е една и съща навсякъде.
//
// ThreadChannel няма `setParent` и `permissionOverwrites` (discord.js 14.26.4),
// затова всяко действие върху канала има клон по `channel.isThread()`.
import { ActionRowBuilder, ButtonBuilder, OverwriteType, PermissionFlagsBits } from "discord.js";
import api from "./api.js";
import { t, resolveLangForGuild } from "../i18n/index.js";
import { BRAND, DANGER } from "./colors.js";
import { logTicketEvent } from "./ticketLog.js";
import { invalidateTicketChannel } from "./ticketCaches.js";
import { interpolate } from "./variables.js";
import { channelFor, ourBotIds, guildFor } from "../services/guildScope.js";
import { deniedByCategory, hiddenByHand } from "./ticketCategory.js";
import { inServer, letOpenerIn, openerAccess, openerOf } from "./ticketAccess.js";

export const CLOSE_REASON_MAX = 1000;

const isThreadChannel = (ch) => typeof ch?.isThread === "function" && ch.isThread();


/**
 * Т4: бутонът Claim в приветственото съобщение е изключен след затваряне и
 * включен наново при reopen. Приветствието е ПЪРВОТО съобщение в канала
 * (`after: "0"` връща най-старите) — не разчитаме на закачането му.
 * Best effort: провал не е фатален (бекендът така или иначе отказва claim).
 */
export async function setClaimButtonDisabled(channel, ticketId, disabled) {
  try {
    const msgs = await channel?.messages?.fetch?.({ after: "0", limit: 5 });
    if (!msgs) return false;
    const claimId = `ticket:claim:${ticketId}`;
    for (const m of msgs.values()) {
      const rows = m.components || [];
      if (!rows.some((r) => (r.components || []).some((c) => c.customId === claimId))) continue;
      const newRows = rows.map((r) => new ActionRowBuilder().addComponents(
        (r.components || []).map((c) => {
          const b = ButtonBuilder.from(c);
          if (c.customId === claimId) b.setDisabled(disabled);
          return b;
        }),
      ));
      await m.edit({ components: newRows });
      return true;
    }
  } catch (e) {
    console.warn(`[ticket] claim button ${disabled ? "disable" : "enable"} failed: ${e?.message}`);
  }
  return false;
}

// ─── 3.12: затворен тикет само за екипа (docs/BLOCKED_ROLES_SPEC.md, §2) ─────
// Discord не може да скрие едно съобщение от човек, който вижда канала. Затова при
// затваряне каналът (нишката) се скрива от всички извън екипа ПРЕДИ съобщението
// „Ticket Closed“ с Reopen / Delete / View Transcript.
//
// Екип = роля за поддръжка или наблюдател на тикета (панела или формата) или
// „Управление на сървъра“ — правилото на бутоните Reopen/Delete плюс наблюдателите,
// които и досега виждат канала през ролята си.
//
// Записите са с изричен тип „потребител“: без него discord.js хвърля InvalidType за
// потребител извън кеша (след рестарт, при автоматично затваряне).
const MEMBER_OVERWRITE = { type: OverwriteType.Member };
const UNKNOWN_MEMBER_CODES = new Set([10007, 10013]);

const staffRoleSet = (panel) => new Set([...(panel?.supportRoleIds || []), ...(panel?.observerRoleIds || [])]);

/** "staff" | "outsider" (не е от екипа или вече не е в сървъра) | "unknown" (временна грешка). */
async function staffVerdict(guild, userId, staffRoles) {
  let member = guild?.members?.cache?.get?.(userId) || null;
  // Частичен член (Partials.GuildMember) може да е без роли → взимаме го наново.
  if (!member || member.partial) {
    try {
      member = (await guild?.members?.fetch?.(userId)) || null;
    } catch (e) {
      return UNKNOWN_MEMBER_CODES.has(e?.code) ? "outsider" : "unknown";
    }
  }
  if (!member) return "outsider";
  for (const r of staffRoles) if (member.roles?.cache?.has?.(r)) return "staff";
  return member.permissions?.has?.("ManageGuild") ? "staff" : "outsider";
}

/**
 * Какво става с един потребител при затваряне: null = не се пипа.
 * Създателят винаги спира да пише; извън екипа — и не вижда. При временна грешка
 * другите не се пипат (по-добре видим, отколкото отрязан служител), създателят — скрит.
 */
function closeVerdictToChange(verdict, isCreator) {
  if (verdict === "staff") return isCreator ? { SendMessages: false } : null;
  if (verdict === "unknown" && !isCreator) return null;
  return { ViewChannel: false, SendMessages: false };
}

/** Временна грешка за човек извън създателя: не се пипа, но екипът научава (`permissions`). */
const unverified = (verdict, isCreator) => verdict === "unknown" && !isCreator;

/** Скрит при затваряне: отказани са заедно „вижда“ и „пише“. Само „вижда“ е ръчно скриване и не се връща. */
const hiddenOnClose = (ow) => !!ow.deny?.has?.(PermissionFlagsBits.ViewChannel) && !!ow.deny?.has?.(PermissionFlagsBits.SendMessages);

async function hideClosedChannel(client, guild, channel, ticket, panel) {
  const po = channel?.permissionOverwrites;
  if (!po?.edit) return { failed: false };
  const botId = client?.user?.id || null;
  // Махнат от екипа отворил е като всеки друг: забрана тук би останала и след „Отвори отново“ (М42).
  const opener = openerOf(ticket);
  const ids = new Set(opener ? [opener] : []);
  // Скрива се само човек с ЛИЧЕН достъп. Запис, който отказва „вижда“ (ръчно скриване) или само нещо
  // друго (напр. забрана за прикачване от категорията, 3.24.0), не се пипа: edit би го направил
  // „вижда + пише“, а „Отвори отново“ връща точно тази двойка — чужд човек би видял тикета.
  const ours = ourBotIds(guild?.id, client); // и вторият ни бот (White-label) остава в тикета
  const hiddenByHand = [];
  for (const [id, ow] of po.cache ?? []) {
    if (ow?.type !== OverwriteType.Member || ours.has(id) || ids.has(id)) continue;
    if (ow.allow?.has?.(PermissionFlagsBits.ViewChannel)) ids.add(id);
    else if (hiddenOnClose(ow)) hiddenByHand.push(id);
  }
  const staffRoles = staffRoleSet(panel);
  let failed = false;
  // Скрит на ръка с „вижда“ И „пише“ изглежда като скрит при затваряне и „Отвори отново“ би го пуснал вътре. Свежда
  // се до „вижда“: пак не вижда нищо, а отварянето не го пипа (3.24.1).
  for (const id of hiddenByHand) {
    await po.edit(id, { SendMessages: null }, MEMBER_OVERWRITE)
      .catch((e) => { failed = true; console.warn(`[ticket:close] overwrites ${id}: ${e?.message}`); });
  }
  for (const id of ids) {
    if (id === botId) continue;
    const isCreator = id === opener;
    const verdict = await staffVerdict(guild, id, staffRoles);
    if (unverified(verdict, isCreator)) { failed = true; continue; }
    const change = closeVerdictToChange(verdict, isCreator);
    if (!change) continue;
    await po.edit(id, change, MEMBER_OVERWRITE)
      .catch((e) => { failed = true; console.warn(`[ticket:close] overwrites ${id}: ${e?.message}`); });
  }
  return { failed };
}

/**
 * Докато каналът се мести, тикетът може да бъде затворен или екипът да махне отворилия — а местенето му връща
 * достъпа. Затова след всяко местене се пита пак: затворен → скрива се като при затваряне (М40), махнат → излиза
 * (М45). Само 404 значи „затворен“; друга грешка не скрива никого. Не хвърля. Нишките не минават оттук: местенето
 * не пипа отворилия там.
 */
export async function settleOpener(channel, guild, openerId, panel) {
  if (!openerId) return;
  const now = await api.get(`/bot/ticket/by-channel/${channel.id}`)
    .then(({ data }) => (data?.creatorRemoved ? "removed" : "open"), (err) => (err?.response?.status === 404 ? "closed" : "unknown"));
  if (now !== "closed" && now !== "removed") return;
  const po = channel.permissionOverwrites;
  await (now === "removed"
    ? po.delete(openerId)
    : po.edit(openerId, closeVerdictToChange(await staffVerdict(guild, openerId, staffRoleSet(panel)), true), MEMBER_OVERWRITE)
  ).catch((e) => console.warn(`[ticket:move] ${now} междувременно ${channel.id}: ${e?.message}`));
}

async function hideClosedThread(client, guild, thread, ticket, panel) {
  const tm = thread?.members;
  if (!tm?.remove) return { failed: false };
  const botId = client?.user?.id || null;
  let failed = false;
  // Discord не маха и не добавя членове на архивирана нишка (грешка 50083), а
  // съобщението „Ticket Closed“ после я разархивира — създателят би останал вътре.
  // Краят на затварянето я заключва и архивира пак.
  if (thread.archived && thread.setArchived) {
    await Promise.resolve().then(() => thread.setArchived(false))
      .catch((e) => { failed = true; console.warn(`[ticket:close] unarchive: ${e?.message}`); });
  }
  let ids;
  try {
    const fetched = await tm.fetch?.();
    ids = fetched ? [...fetched.keys()] : null;
  } catch { ids = null; }
  // Без списък (липсващо право/кеш) — поне създателят; другите остават → предупреждение.
  if (!ids) {
    failed = true;
    ids = ticket?.creatorId ? [ticket.creatorId] : [];
  }
  const staffRoles = staffRoleSet(panel);
  for (const id of ids) {
    if (!id || id === botId) continue;
    const isCreator = id === ticket?.creatorId;
    const verdict = await staffVerdict(guild, id, staffRoles);
    if (unverified(verdict, isCreator)) { failed = true; continue; }
    const change = closeVerdictToChange(verdict, isCreator);
    if (!change || change.ViewChannel !== false) continue; // в нишка: или вътре, или вън
    await Promise.resolve().then(() => tm.remove(id))
      .catch((e) => { failed = true; console.warn(`[ticket:close] thread member ${id}: ${e?.message}`); });
  }
  return { failed };
}

/** Резолвира канала В РАМКИТЕ на сървъра (никога чужд guild). */
async function resolveTicketChannel(client, guildId, channelId, given) {
  if (given) return given;
  return channelFor(guildId, channelId, client);
}

/**
 * Discord частта на затварянето (БД вече е CLOSED).
 * @returns {Promise<{warnings: string[]}>}
 */
export async function finalizeTicketClose(client, {
  guild, channel, ticket, panel, closedById = null, reason = null,
  transcriptUrl = null, transcriptChannelId = null, lang,
}) {
  const warnings = [];
  lang = lang || await resolveLangForGuild(guild.id);
  const thread = isThreadChannel(channel);
  const padding = panel?.counterPadding ?? 4;
  const ticketLabel = ticket.number != null
    ? `#${String(ticket.number).padStart(padding, "0")}`
    : String(ticket.id).slice(-8);

  // Абсолютен адрес — Discord иска http(s):// в embed url/бутон.
  let url = transcriptUrl;
  if (url && !/^https?:\/\//i.test(url)) url = null;

  if (channel && !thread) {
    // Категория „затворени“ (само канали — нишките нямат родител за местене).
    if (panel?.categoryClosedId && channel.parent?.id !== panel.categoryClosedId) {
      await channel.setParent(panel.categoryClosedId, { lockPermissions: false })
        .catch((e) => { warnings.push("category"); console.warn(`[ticket:close] setParent: ${e?.message}`); });
    }
    // 3.12: създателят не пише, а който не е от екипа — и не вижда (преди съобщението).
    const hidden = await hideClosedChannel(client, guild, channel, ticket, panel);
    if (hidden.failed) warnings.push("permissions");
  }
  if (channel && thread) {
    const hidden = await hideClosedThread(client, guild, channel, ticket, panel);
    if (hidden.failed) warnings.push("permissions");
  }

  // Транскрипт в канала за транскрипти.
  const tcId = panel?.transcriptChannelId || transcriptChannelId;
  if (tcId && url) {
    try {
      const tch = await guild.channels.fetch(tcId).catch(() => null);
      if (tch?.isTextBased?.()) {
        const me = guild.members?.me || await guild.members?.fetchMe?.().catch(() => null);
        const perms = me ? tch.permissionsFor?.(me) : null;
        if (!perms || perms.has("SendMessages")) {
          await tch.send({
            embeds: [{
              title: t("tkt.transcriptEmbedTitle", lang, { label: ticketLabel }),
              description: t("tkt.transcriptEmbedBody", lang, {
                channel: channel?.name || "—",
                creator: ticket.creatorId ? `<@${ticket.creatorId}>` : "—",
                closedBy: closedById ? `<@${closedById}>` : t("tkt.automatic", lang),
                panel: panel?.name || "—",
              }),
              color: BRAND,
              url,
              timestamp: new Date().toISOString(),
              footer: { text: `Ticket ID: ${ticket.id}` },
            }],
            components: [new ActionRowBuilder().addComponents(
              new ButtonBuilder().setStyle(5).setLabel(t("tkt.btnViewTranscript", lang)).setURL(url),
            )],
          });
        }
      }
    } catch (err) {
      console.error(`[ticket:close] transcript post failed: ${err?.message}`);
    }
  }

  // Съобщение за затваряне с Reopen / Delete / Transcript.
  if (channel) {
    const modRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`ticket:reopen:${ticket.id}`).setLabel(t("tkt.btnReopen", lang)).setStyle(3).setEmoji("🔓"),
      new ButtonBuilder().setCustomId(`ticket:delete:${ticket.id}`).setLabel(t("tkt.btnDelete", lang)).setStyle(4).setEmoji("🗑️"),
      new ButtonBuilder().setCustomId(`ticket:transcript:${ticket.id}`).setLabel(t("tkt.btnViewTranscript", lang)).setStyle(2).setEmoji("📜"),
    );
    const safeReason = reason ? String(reason).slice(0, CLOSE_REASON_MAX) : null;
    const parts = [
      closedById ? t("tkt.closedBy", lang, { user: `<@${closedById}>` }) : t("tkt.closedAuto", lang),
      safeReason ? t("tkt.closeReasonLine", lang, { reason: safeReason }) : null,
      url ? `[${t("tkt.viewFullTranscript", lang)}](${url})` : null,
      t("tkt.modHint", lang),
    ].filter(Boolean);
    const sent = await channel.send({
      embeds: [{
        title: t("tkt.closedTitle", lang),
        description: parts.join("\n\n"),
        color: DANGER,
        timestamp: new Date().toISOString(),
      }],
      components: [modRow],
    }).catch((e) => { warnings.push("message"); console.error(`[ticket:close] close message failed: ${e?.message}`); return null; });
    void sent;
  }

  // ЛС до създателя + оценка — по ИЧИСТЕНИЯ по план панел.
  if (ticket.creatorId && (panel?.dmOnClose || panel?.feedbackEnabled)) {
    const creator = await client.users.fetch(ticket.creatorId).catch(() => null);
    if (creator && panel?.dmOnClose && panel?.dmOnCloseMessage) {
      try {
        await creator.send({
          embeds: [{
            description: interpolate(panel.dmOnCloseMessage, {
              user: { id: ticket.creatorId },
              ticket: { id: ticket.id, number: ticket.number, padding },
              server: { id: guild.id, name: guild.name },
              panel: { name: panel.name },
              reason: reason || "",
              memberCount: guild.memberCount,
            }),
            color: BRAND,
            footer: { text: guild.name },
          }],
        });
      } catch { /* ЛС затворени — не е фатално */ }
    }
    if (creator && panel?.feedbackEnabled) {
      try {
        const row = new ActionRowBuilder().addComponents(
          [1, 2, 3, 4, 5].map((n) => new ButtonBuilder()
            .setCustomId(`feedback:${ticket.id}:${n}`)
            .setLabel(`${n} ${"⭐".repeat(n)}`)
            .setStyle(2)),
        );
        await creator.send({
          embeds: [{
            title: t("tkt.feedbackTitle", lang),
            description: t("tkt.feedbackBody", lang, { number: String(ticket.number ?? "").padStart(padding, "0") }),
            color: BRAND,
            footer: { text: guild.name },
          }],
          components: [row],
        });
      } catch { /* ЛС затворени */ }
    }
  }

  // Лог.
  if (panel?.logChannelId) {
    await logTicketEvent(guild, panel.logChannelId, "CLOSE", {
      ticketNumber: ticket.number, padding,
      channel, user: { id: ticket.creatorId }, actor: closedById ? { id: closedById } : undefined,
      reason, color: DANGER,
    }).catch(() => {});
  }

  // Бутонът Claim се изключва (преди заключването на нишка).
  if (channel) await setClaimButtonDisabled(channel, ticket.id, true);

  // Нишка: заключване + архивиране ПОСЛЕДНО, за да минат съобщенията по-горе.
  if (channel && thread) {
    try {
      await channel.setLocked(true);
      await channel.setArchived(true);
    } catch (e) {
      warnings.push("thread");
      console.warn(`[ticket:close] thread lock/archive failed: ${e?.message}`);
    }
  }

  invalidateTicketChannel(channel?.id || ticket.channelId);
  return { warnings };
}

/**
 * Затваря тикет (условно в бекенда) и върши Discord частта.
 * @returns {Promise<{ok:true, ticket:object, warnings:string[]}|{ok:false, code:string}>}
 */
export async function closeTicket(client, {
  ticketId, guildId, closedById = null, closedByName = null, reason = null,
  inactiveBeforeMs = null, source = "manual", channel = null, lang,
}) {
  let data;
  try {
    const res = await api.post(`/bot/ticket/${ticketId}/close`, {
      // 3.18.4: името — за „Closed by“ в HTML транскрипта (бекендът знае само ID-то).
      closedById, closedByName: closedById && closedByName ? String(closedByName) : null,
      reason: reason ? String(reason).slice(0, CLOSE_REASON_MAX) : null,
      serverId: guildId, inactiveBeforeMs, source,
    });
    data = res.data;
  } catch (err) {
    const status = err?.response?.status;
    if (status === 404 || status === 409) {
      return { ok: false, code: err.response.data?.code || (status === 404 ? "NOT_FOUND" : "ALREADY_CLOSED") };
    }
    throw err;
  }

  invalidateTicketChannel(data.channelId);
  // Д12 (3.19.0): затваря онзи наш бот, който може да работи в канала — бранд ботът или главният.
  const ch = await resolveTicketChannel(client, guildId, data.channelId, channel);
  const guild = ch?.guild || await guildFor(guildId, client);
  if (!guild) return { ok: true, ticket: data, warnings: ["guild"] };
  const { warnings } = await finalizeTicketClose(guild.client || client, {
    guild, channel: ch, ticket: data, panel: data.panel || null,
    closedById, reason: data.closeReason ?? reason,
    transcriptUrl: data.fullArchiveUrl, transcriptChannelId: data.transcriptChannelId, lang,
  });
  return { ok: true, ticket: data, warnings };
}

/**
 * Затваряне, което БД вече е направила (затваряне от таблото): само Discord частта.
 * Зарежда тикета с изчистения по план панел от бекенда.
 */
export async function finalizeClosedTicketById(client, { ticketId, serverId, closedById = null, reason = null, fullArchiveUrl = null }) {
  const { data: ticket } = await api.get(`/bot/ticket/${ticketId}`);
  if (!ticket || ticket.serverId !== serverId) return { ok: false, code: "NOT_FOUND" };
  const channel = await resolveTicketChannel(client, serverId, ticket.channelId, null);
  const guild = channel?.guild || await guildFor(serverId, client);
  if (!guild) return { ok: false, code: "NO_GUILD" };
  const { warnings } = await finalizeTicketClose(guild.client || client, {
    guild, channel, ticket, panel: ticket.panel || null,
    closedById, reason: reason ?? ticket.closeReason,
    transcriptUrl: fullArchiveUrl, transcriptChannelId: ticket.panel?.transcriptChannelId || null,
  });
  return { ok: true, warnings };
}

/**
 * Discord частта на „отваряне наново“.
 * Нишка: САМО setArchived/setLocked (без setParent/permissionOverwrites).
 * Хвърля при провал на съществената стъпка за нишка (БД още не е пипана).
 * @returns {Promise<{warnings:string[]}>}
 */
export async function reopenTicketChannel(channel, panel, ticket) {
  const warnings = [];
  const opener = openerOf(ticket); // махнат от екипа отворил не се връща (М42)
  if (isThreadChannel(channel)) {
    await channel.setArchived(false);
    await channel.setLocked(false);
    // 3.12: при затваряне създателят е махнат от нишката — връщаме го.
    if (opener && channel.members?.add) {
      try { await channel.members.add(opener); } catch { warnings.push("permissions"); }
    }
    if (ticket?.id) await setClaimButtonDisabled(channel, ticket.id, false);
    return { warnings };
  }
  // 3.24.0: преместен с /ticket move → в неговата категория; изтрита ли е — в тази на формата.
  const moved = ticket?.movedCategoryId && channel?.guild?.channels?.cache?.get?.(ticket.movedCategoryId);
  const openCategory = moved?.id || panel?.categoryOpenId || panel?.categoryId;
  if (openCategory && channel?.parent?.id !== openCategory) {
    await channel.setParent(openCategory, { lockPermissions: false }).catch(() => warnings.push("category"));
  }
  // 3.12: създателят и всеки скрит при затваряне потребител виждат и пишат пак.
  // Затварянето отказва ЗАЕДНО „вижда“ и „пише“; запис само с „вижда“ е ръчно скриване
  // от администратор и не се връща (ревю на 3.12).
  const po = channel?.permissionOverwrites;
  if (po?.edit) {
    // Другият ни бот, скрит при затваряне, докато не е бил свързан (White-label), също си връща достъпа.
    const self = channel.client?.user?.id || null;
    const ids = new Set(opener ? [opener] : []);
    for (const [id, ow] of po.cache ?? []) {
      if (ow?.type === OverwriteType.Member && id !== self && hiddenOnClose(ow)) ids.add(id);
    }
    if (!opener) ids.delete(ticket?.creatorId);
    for (const id of ids) {
      await po.edit(id, { ViewChannel: true, SendMessages: true }, MEMBER_OVERWRITE).catch(() => warnings.push("permissions"));
    }
  }
  if (ticket?.id) await setClaimButtonDisabled(channel, ticket.id, false);
  return { warnings };
}

/** Ролите с права в канала, без @everyone. */
const channelRoleIds = (channel, guild) => [...(channel.permissionOverwrites?.cache?.values?.() || [])]
  .filter((ow) => ow.type === OverwriteType.Role && ow.id !== guild.id).map((ow) => ow.id);

/**
 * Discord частта на ескалация към друг панел: екипът и наблюдателите на стария излизат, новите влизат.
 * Нишка: без категория/overwrites — екипът на новия панел се добавя като членове (best effort). Местенето не маха
 * никого от нея, затова отворилият не се добавя: няма ли го, екипът го е махнал или сам е излязъл (М41).
 * `currentPanel.categorySynced` (3.24.0): ролите в канала са от категорията на /ticket move —
 * махат се всичките заедно със забраните ѝ за хора, а новият екип и наблюдателите получават стандартните права наново.
 * `ticket` — отворилият вижда тикета и след местенето, дори да е загубил личния си достъп (3.24.1); махнат — не (М41).
 * @returns {Promise<{added:string[], removed:string[], warnings:string[]}>}
 */
export async function moveTicketToPanel(channel, guild, currentPanel, targetPanel, ticket = null) {
  const warnings = [];
  const openerId = openerOf(ticket);
  const synced = currentPanel?.categorySynced === true;
  const oldTeam = new Set(currentPanel?.supportRoleIds || []);
  // 3.24.1: и наблюдателите на стария панел — иначе продължават да четат тикет, който вече не е техен.
  const oldRoles = synced ? channelRoleIds(channel, guild) : [...new Set([...oldTeam, ...(currentPanel?.observerRoleIds || [])])];
  const newRoles = new Set(targetPanel?.supportRoleIds || []);
  const observers = new Set((targetPanel?.observerRoleIds || []).filter((r) => !newRoles.has(r) && guild.roles.cache.has(r)));
  const removed = oldRoles.filter((r) => !newRoles.has(r) && !observers.has(r));
  const added = [...newRoles].filter((r) => synced || !oldTeam.has(r));

  if (isThreadChannel(channel)) {
    for (const roleId of added) {
      const role = guild?.roles?.cache?.get(roleId);
      for (const member of role?.members?.values?.() || []) {
        if (member.id === ticket?.creatorId && !openerId) continue; // махнат служител не се връща през ролята си
        await channel.members.add(member.id).catch(() => {});
      }
    }
    return { added, removed: [], warnings };
  }

  // Преди setParent: после каналът вече не знае от коя категория са забраните.
  const byHand = hiddenByHand(channel, openerId);
  const denied = synced
    ? [...channel.permissionOverwrites.cache.values()].filter((ow) => ow.id !== openerId && deniedByCategory(ow, channel.parent)).map((ow) => ow.id)
    : [];
  const newCategory = targetPanel?.categoryOpenId || targetPanel?.categoryId;
  if (newCategory && channel.parent?.id !== newCategory) {
    await channel.setParent(newCategory, { lockPermissions: false }).catch(() => warnings.push("category"));
  }
  for (const id of [...removed, ...denied]) {
    // 10009: правото вече го няма — точно това искаме.
    await channel.permissionOverwrites.delete(id).catch((err) => { if (err?.code !== 10009) warnings.push("permissions"); });
  }
  for (const roleId of added) {
    await channel.permissionOverwrites.create(roleId, {
      ViewChannel: true, SendMessages: true, ReadMessageHistory: true, ManageMessages: true,
    }).catch(() => warnings.push("permissions"));
  }
  for (const roleId of observers) {
    await channel.permissionOverwrites.create(roleId, { ViewChannel: true, ReadMessageHistory: true, SendMessages: false })
      .catch(() => warnings.push("permissions"));
  }
  const own = openerId && channel.permissionOverwrites.cache.get(openerId);
  if (openerId && !byHand && openerAccess(own && { allow: own.allow.bitfield, deny: own.deny.bitfield }) && await inServer(guild, openerId)) {
    await letOpenerIn(channel, openerId, "Ticket moved to another panel").catch(() => warnings.push("permissions"));
    await settleOpener(channel, guild, openerId, targetPanel);
  }
  return { added, removed, warnings };
}
