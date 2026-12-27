// bot/src/index.js
import "dotenv/config";
// Sentry.init живее в instrument.js и се внася ПЪРВО, за да се вдигне преди
// discord.js/express. Досега init стоеше тук като top-level израз — текстово
// преди импортите, но в ESM всички import декларации се оценяват преди тялото
// на модула, значи инструментираните библиотеки се зареждаха първи и Sentry
// нямаше какво да закърпи. (Наблюдателят, одит 07.08.2026)
import "./instrument.js";
import * as Sentry from "@sentry/node";

import {
  Client,
  GatewayIntentBits,
  Partials,
  Collection,
  Events,
} from "discord.js";
import api from "./utils/api.js";
import { BRAND, SUCCESS, DANGER, WARNING, INFO, MUTED } from "./utils/colors.js";
import { t, resolveLangForGuild } from "./i18n/index.js";
import { readdirSync } from "fs";
import { fileURLToPath, pathToFileURL } from "url";
import { dirname, join } from "path";
import express from "express";
import { requireBotSecret } from "./middleware/secret.js";
import { handlePanelSpawn, handlePanelUpdate, handleMultiPanelSpawn } from "./internal/panelHandler.js";
import { invalidatePanel } from "./utils/panelCache.js";
import { validateDmBody } from "./utils/dmPurposes.js";
import { handleTicketClose, handleTicketClaim, handleTicketAutoClose } from "./internal/ticketHandler.js";
import { deleteTicketChannel, channelDeleteStatus } from "./internal/ticketChannelDelete.js";
import { handleApplicationReviewed } from "./internal/applicationHandler.js";
import { bootAllCustomClients, customClients, expectCustomClients } from "./services/clientManager.js";
import { setMainClient, clientsFor, guildsFor, guildFor, channelFor, ownMessage, dmFor, NOT_AUTHOR, BOT_CONNECTING, connectingError, brandPending } from "./services/guildScope.js";
import { pagedEmbeds } from "./utils/ticketWelcome.js";
import { captureGuild } from "./utils/backupCapture.js";
import { runRestoreJob, preflightGuild } from "./utils/backupRestoreJob.js";
import { manageTicket, searchMembers } from "./utils/ticketManage.js";
import { botAccessOverwrite } from "./utils/ticketAccess.js";
import { sendOnlyChangedFields } from "./utils/channelPatch.js";
import { roleAssignabilityReason } from "./utils/reactionRoles.js";
import { presentMembers } from "./utils/giveawayMembers.js";
import { memberCacheWarmer } from "./utils/memberCacheWarm.js";
import { startRoleCatchUp } from "./utils/roleCatchUp.js";
import { invalidateVerificationPanel } from "./utils/verificationPanelCache.js";
import { discussionWelcome, discussionDecisionText } from "./utils/applicationDiscussion.js";
import { reminderMessage, createReminderLedger } from "./utils/applicationReview.js";

// А10: пратените напомняния (id на кандидатура + номер) — повторен опит след късен отговор не тагва пак.
const reminderLedger = createReminderLedger();

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

// ─── Discord Client ───────────────────────────────────────────────────────────

export const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    // Привилегирован intent (1<<15). ДВЕ употреби — списъкът съвпада с
    // docs/DISCORD_VERIFICATION.md §3.1, защото ревюто на Discord сравнява
    // реалното поведение с декларираното (гейт: discordCompliance.test.js):
    //   1. Тикет транскрипт — ново и редактирано съобщение в ТИКЕТ канал отиват
    //      в транскрипта; „тикет ли е каналът“ се решава преди текстът да
    //      напусне бота (utils/ticketChannel.js).
    //   2. Server Activity Logging, категория „messages“ — текстът на редакция
    //      (преди/след) и на изтрито съобщение се препраща в лог канала на СЪЩИЯ
    //      guild. Изборна, НЕ е включена по подразбиране (v38), вдига я само
    //      администратор с Manage Server. Тикет каналите и каналите с непотвърден
    //      статус се прескачат (3.17.0). Не се пази в нашата база, не се показва
    //      в таблото.
    // Не са употреби (Discord дава съдържанието и без intent-а): броенето
    // (3.17.0 — `/count` или споменаване на бота с числото; голо число не се
    // чете, utils/minigames.js + commands/count.js), отговорите на формите в ЛС
    // (formSession.js), командата от контекстното меню на съобщение
    // (interactionCreate.js) и собствените съобщения на бота.
    // Без intent-а content/attachments идват празни. Изисква включване в Dev
    // Portal; при 10 000+ уникални потребители — Discord review, който се
    // подновява всяка година.
    GatewayIntentBits.MessageContent,
    // Привилегирован intent (1<<1): събитията GUILD_MEMBER_ADD/UPDATE/REMOVE —
    // приветствие, autorole и връщане на запазените и временните роли при влизане;
    // снимка на ролите и затваряне на тикетите при напускане; временна роля,
    // махната на ръка, спира срока си; категория „members“ в лога.
    // Пълният списък се тегли (opcode 8) САМО в utils/memberCacheWarm.js — за
    // сървъри със „запазване на роли“, веднъж на връзка. Навсякъде другаде — по
    // един член (REST), вкл. проверката на пропуснатото (utils/roleCatchUp.js). Изисква включване в Dev Portal + review при 10 000+.
    GatewayIntentBits.GuildMembers,
    // Непривилегирован intent (1<<7): нужен за Server Event Logging на гласови
    // действия (voiceStateUpdate → join/leave/move, server/self mute+deaf,
    // streaming, camera). Без него не получаваме VOICE_STATE_UPDATE събития.
    GatewayIntentBits.GuildVoiceStates,
    // Непривилегирован intent (1<<2): нужен за Server Event Logging на модерация
    // (guildBanAdd/guildBanRemove → member_ban/member_unban). Без него не
    // получаваме GUILD_BAN_* събития.
    GatewayIntentBits.GuildModeration,
    GatewayIntentBits.DirectMessages,
    // Непривилегирован intent (1<<10): нужен за Reaction Roles (v33) —
    // messageReactionAdd/Remove събития. Без него react → роля не работи.
    GatewayIntentBits.GuildMessageReactions,
  ],
  // Message + Reaction + User partials: реакция върху съобщение отпреди
  // рестарта на бота идва partial — без Message/Reaction събитието изобщо не
  // се емитва за некеширани съобщения. Без Partials.User пък
  // messageReactionRemove НЕ се емитва за потребител извън кеша (discord.js
  // MessageReactionRemove.handle излиза с false) → ролята остава при махната
  // реакция след рестарт (находка на Кодаджията). Reaction Roles v33.
  partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User, Partials.GuildMember],
});
sendOnlyChangedFields(client);
setMainClient(client);

// ─── Commands Collection ──────────────────────────────────────────────────────

client.commands = new Collection();

const commandFiles = readdirSync(join(__dirname, "commands")).filter((f) => f.endsWith(".js"));

for (const file of commandFiles) {
  const command = await import(pathToFileURL(join(__dirname, "commands", file)).href);
  if (command.default?.data && command.default?.execute) {
    client.commands.set(command.default.data.name, command.default);
    console.log(`✅ Loaded command: ${command.default.data.name}`);
  }
}

// ─── Events ───────────────────────────────────────────────────────────────────

const eventFiles = readdirSync(join(__dirname, "events")).filter((f) => f.endsWith(".js"));

for (const file of eventFiles) {
  const event = await import(pathToFileURL(join(__dirname, "events", file)).href);
  if (event.default?.once) {
    client.once(event.default.name, (...args) => event.default.execute(...args));
  } else {
    client.on(event.default.name, (...args) => event.default.execute(...args));
  }
}

// ─── Message Logging & channel cleanup ───────────────────────────────────────
// Логиката на messageCreate (тикет transcript + sticky repost) и channelDelete
// (auto-close на тикет при изтрит канал) е изнесена в event модули под
// bot/src/events/ (messageCreate.js, channelDelete.js), за да се закачат И на
// главния клиент (event-loop-а по-горе), И на всеки white-label клиент през
// clientManager.loadEventModules. Споделените кешове живеят в
// utils/ticketCaches.js. Затова тук няма inline handler-и.

// ─── Internal HTTP Server (receives events from backend) ─────────────────────

const app = express();
// 1mb вместо дефолтните 100kb: груповото публикуване праща до 10 панела с
// вградените им форми и въпроси в едно тяло — при по-големи конфигурации
// дефолтът връщаше 413 и UI-ят показваше подвеждащото „Bot is offline“.
app.use(express.json({ limit: "1mb" }));

// Health check — no auth required (used by docker healthcheck + status page).
// Liveness трябва да отразява РЕАЛНАТА зависимост (Discord gateway), не само
// че HTTP сървърът слуша — иначе паднал gateway се води "operational" и
// docker restart политиката никога не рестартира бота.
app.get("/health", (_req, res) => {
  const gatewayReady = client.isReady();
  // Бранд ботовете влизат в ТЯЛОТО, но НЕ в кода.
  //
  // Паднал white-label клиент е чужд проблем (изтекъл/сменен токен на клиента),
  // а този код управлява docker restart политиката: сложим ли го в статуса,
  // грешният токен на един клиент рестартира ЦЕЛИЯ ни бот в цикъл. Числата
  // обаче трябва да се виждат — иначе „всички бранд ботове мълчат" е състояние
  // без нито един сигнал. (Наблюдателят, одит 07.08.2026)
  let brandTotal = 0, brandReady = 0;
  try {
    for (const c of customClients.values()) {
      brandTotal += 1;
      if (c?.isReady?.()) brandReady += 1;
    }
  } catch { /* здравната проверка никога не гърми заради статистика */ }

  res.status(gatewayReady ? 200 : 503).json({
    status: gatewayReady ? "ok" : "degraded",
    gateway: gatewayReady ? "connected" : "disconnected",
    // Проба с keyword match може да следи именно това: brandDown > 0.
    brandBots: { total: brandTotal, ready: brandReady, down: brandTotal - brandReady },
    uptime: process.uptime(),
  });
});

app.use(requireBotSecret);

// ─── Резолвиране на канал В РАМКИТЕ на guild-а ───────────────────────────────
// `client.channels.fetch(id)` търси през ВСИЧКИ guild-ове, в които е ботът —
// това е споделен бот, значи чужди сървъри. Маршрутите приемаха `serverId`
// именно за да го сверят, но го подминаваха: админ на сървър A можеше да зададе
// channelId от сървър B и нашите съобщения отиваха там (Кодаджията, 07.08.2026).
//
// `guild.channels.fetch` хвърля GuildChannelUnowned за чужд канал — точно
// гардът, който липсваше. Кешът се пробва пръв, за да не плащаме REST.
// 3.19.0 (Д12): търси се първо през бранд бота на сървъра, после през главния — services/guildScope.js.
async function guildChannel(serverId, channelId) {
  return channelFor(serverId, channelId, client);
}

/** Съобщението не може да се редактира: 409 „публикувай пак“ или 503 „опитай пак“ (Д18.15, Д18.20). */
function notEditable(res, err) {
  const status = { [NOT_AUTHOR]: 409, [BOT_CONNECTING]: 503 }[err?.code];
  if (status) res.status(status).json({ error: err.message, code: err.code });
  return !!status;
}
/** Сървърът не се намира: 404, а докато бранд ботът се свързва — 503. */
function noGuild(res, serverId) {
  return brandPending(serverId)
    ? res.status(503).json({ ok: false, error: connectingError().message, code: BOT_CONNECTING })
    : res.status(404).json({ ok: false, error: "Guild not found" });
}

app.post("/internal/panel-spawn", async (req, res) => {
  try {
    const result = await handlePanelSpawn(client, req.body);
    res.json(result);
  } catch (err) {
    console.error("panel-spawn error:", err);
    res.status(500).json({ error: err.message });
  }
});

// Няколко панела в ЕДНО съобщение. customId-тата вече носят panelId, затова
// съществуващите interaction handler-и работят без промяна.
app.post("/internal/multi-panel-spawn", async (req, res) => {
  try {
    const result = await handleMultiPanelSpawn(client, req.body);
    res.json(result);
  } catch (err) {
    console.error("multi-panel-spawn error:", err);
    res.status(500).json({ error: err.message });
  }
});

app.post("/internal/panel-update", async (req, res) => {
  try {
    // Т13: кешираният панел (30 s) се чисти при редакция от таблото.
    invalidatePanel(req.body?.panelId);
    // false = каналът или съобщението са изтрити — таблото трябва да го каже,
    // вместо „Запазено“ при липсващ панел в Discord (одит 15.12.2026).
    const updated = await handlePanelUpdate(client, req.body);
    res.json(updated ? { ok: true } : { ok: false, stale: true });
  } catch (err) {
    if (notEditable(res, err)) return;
    console.error("panel-update error:", err?.message);
    res.status(500).json({ error: err.message });
  }
});

// ── Form spawn от dashboard-а ────────────────────────────────────────────────
// Постът е идентичен с /form spawn (commands/form.js) — същият customId
// `form_direct:<formId>`, така че бутонът се обработва от съществуващия
// handler в interactionCreate.js. Данните за формата идват в payload-а от
// backend-а (той вече я е заредил и валидирал ownership-а), без втори
// round-trip. Вика се от backend/src/routes/forms.js → notifyBot("FORM_SPAWN").
app.post("/internal/form-spawn", async (req, res) => {
  const { serverId, formId, channelId, formName, formDescription, buttonLabel } = req.body || {};
  if (!serverId || !formId || !channelId) {
    return res.status(400).json({ error: "serverId, formId and channelId required" });
  }
  try {
    // Fallback към REST fetch — кешът може да е студен след рестарт/sharding.
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) {
      return res.status(404).json({ error: "Channel not found or not text-based" });
    }
    // Cross-tenant guard: channelId е потребителски вход от dashboard-а —
    // админ на сървър A не бива да може да пости в канал на сървър B.
    if ((channel.guildId || channel.guild?.id) !== serverId) {
      return res.status(403).json({ error: "Channel belongs to a different server" });
    }

    const { ButtonBuilder, ButtonStyle, ActionRowBuilder } = await import("discord.js");
    const { INFO } = await import("./utils/colors.js");

    const btn = new ButtonBuilder()
      .setCustomId(`form_direct:${formId}`)
      .setLabel(String(buttonLabel || "Apply Now").slice(0, 80)) // Discord button label limit
      .setStyle(ButtonStyle.Primary)
      .setEmoji("📋");

    const msg = await channel.send({
      embeds: [{
        title: formName || "Application",
        description: formDescription || "Click the button below to apply.",
        color: INFO,
      }],
      components: [new ActionRowBuilder().addComponents(btn)],
    });

    res.json({ ok: true, channelId, messageId: msg.id });
  } catch (err) {
    console.error("form-spawn error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

// ── Poll / Giveaway spawn от dashboard-а ─────────────────────────────────────
// Постват СЪЩИТЕ embeds като /poll и /giveaway (преизползваме builder-ите от
// командите), така че vote/enter бутоните минават през съществуващите
// interaction handler-и. Записът вече е създаден от backend-а; тук само
// пращаме съобщението и връщаме messageId.
app.post("/internal/poll-spawn", async (req, res) => {
  const { serverId, channelId, poll } = req.body || {};
  if (!serverId || !channelId || !poll?.id) {
    return res.status(400).json({ error: "serverId, channelId and poll required" });
  }
  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) {
      return res.status(404).json({ error: "Channel not found or not text-based" });
    }
    // Cross-tenant guard: channelId е потребителски вход от dashboard-а.
    if ((channel.guildId || channel.guild?.id) !== serverId) {
      return res.status(403).json({ error: "Channel belongs to a different server" });
    }

    const { buildPollMessage } = await import("./commands/poll.js");
    const { embeds, components } = buildPollMessage(poll, poll.options.map(() => 0));
    const msg = await channel.send({ embeds, components });
    res.json({ ok: true, channelId, messageId: msg.id });
  } catch (err) {
    console.error("poll-spawn error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

app.post("/internal/giveaway-spawn", async (req, res) => {
  const { serverId, channelId, giveaway } = req.body || {};
  if (!serverId || !channelId || !giveaway?.id) {
    return res.status(400).json({ error: "serverId, channelId and giveaway required" });
  }
  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) {
      return res.status(404).json({ error: "Channel not found or not text-based" });
    }
    if ((channel.guildId || channel.guild?.id) !== serverId) {
      return res.status(403).json({ error: "Channel belongs to a different server" });
    }

    const { buildGiveawayMessage } = await import("./commands/giveaway.js");
    const { embeds, components } = buildGiveawayMessage(giveaway, 0);
    const msg = await channel.send({ embeds, components });
    res.json({ ok: true, channelId, messageId: msg.id });
  } catch (err) {
    console.error("giveaway-spawn error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

// ── Reaction Roles spawn / update / delete (v33) ─────────────────────────────
// Постанова embed с двойките emoji → роля и слага началните реакции, така че
// членовете само да кликат. Update редактира embed-а и синхронизира реакциите;
// delete маха съобщението. Вика се от backend/src/routes/reactionroles.js.
app.post("/internal/reaction-role-spawn", async (req, res) => {
  const { rrmId, serverId, channelId } = req.body || {};
  if (!rrmId || !serverId || !channelId) {
    return res.status(400).json({ error: "rrmId, serverId and channelId required" });
  }
  try {
    const { buildReactionRoleEmbed, clearRrmCache } = await import("./utils/reactionRoles.js");
    const { data: rrm } = await api.get(`/bot/reaction-roles/${rrmId}`);

    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) {
      return res.status(404).json({ error: "Channel not found or not text-based" });
    }
    // Cross-tenant guard: channelId е потребителски вход от dashboard-а.
    if ((channel.guildId || channel.guild?.id) !== serverId) {
      return res.status(403).json({ error: "Channel belongs to a different server" });
    }

    const msg = await channel.send({ embeds: [buildReactionRoleEmbed(rrm)] });

    // Отговори с messageId ВЕДНАГА — до 20 msg.react() последователно могат да
    // надхвърлят 10s timeout на notifyBot и backend-ът да не запише messageId,
    // докато съобщението е живо (находка на Кодаджията). Реакциите се слагат
    // след отговора (fire-and-forget, best-effort: чуждо/невалидно emoji не
    // бива да събаря spawn-а).
    res.json({ ok: true, channelId, messageId: msg.id });

    (async () => {
      for (const p of rrm.pairs) {
        await msg.react(p.emoji).catch((err) =>
          console.warn(`[ReactionRoles] react ${p.emoji} failed: ${err?.message}`)
        );
      }
      clearRrmCache(rrm.messageId);
    })().catch(() => {});
  } catch (err) {
    console.error("reaction-role-spawn error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

app.post("/internal/reaction-role-update", async (req, res) => {
  const { rrmId, serverId } = req.body || {};
  if (!rrmId) return res.status(400).json({ error: "rrmId required" });
  try {
    const { buildReactionRoleEmbed, emojiKey, clearRrmCache } = await import("./utils/reactionRoles.js");
    const { data: rrm } = await api.get(`/bot/reaction-roles/${rrmId}`);
    if (!rrm.channelId || !rrm.messageId) return res.json({ ok: true, skipped: "not yet spawned" });

    // guildChannel резолвира В РАМКИТЕ на сървъра. Глобалният резолв търси
    // през ВСИЧКИ guild-ове на бота — потребителски channelId по този път е
    // cross-tenant публикуване. (Одит етап 6, затворено 12.08.2026)
    const own = await ownMessage(rrm.serverId || serverId, rrm.channelId, rrm.messageId, client);
    if (!own) return res.status(404).json({ error: "Message no longer exists" });
    const { msg } = own;

    await msg.edit({ embeds: [buildReactionRoleEmbed(rrm)] });

    // Отговори ВЕДНАГА след edit-а — до 20 react/remove последователно могат
    // да надхвърлят timeout-а на notifyBot (същата находка като при spawn,
    // виж по-горе). Реакциите се синхронизират след отговора (best-effort).
    res.json({ ok: true });

    (async () => {
      // Синхронизирай реакциите: добави липсващите, махни несъществуващите.
      const wanted = new Set(rrm.pairs.map((p) => p.emoji));
      for (const p of rrm.pairs) {
        const existing = msg.reactions.cache.find((r) => emojiKey(r.emoji) === p.emoji);
        if (!existing) await msg.react(p.emoji).catch((err) =>
          console.warn(`[ReactionRoles] react ${p.emoji} failed: ${err?.message}`)
        );
      }
      for (const r of msg.reactions.cache.values()) {
        if (!wanted.has(emojiKey(r.emoji))) {
          // Маха реакцията за ВСИЧКИ (изисква Manage Messages) — best-effort.
          await r.remove().catch(() => {});
        }
      }
      clearRrmCache(rrm.messageId);
    })().catch(() => {});
  } catch (err) {
    if (notEditable(res, err)) return;
    console.error("reaction-role-update error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

app.post("/internal/reaction-role-delete", async (req, res) => {
  const { serverId, channelId, messageId } = req.body || {};
  if (!channelId || !messageId) return res.status(400).json({ error: "channelId and messageId required" });
  try {
    const { clearRrmCache } = await import("./utils/reactionRoles.js");
    clearRrmCache(messageId);
    let own = null;
    try { own = await ownMessage(serverId, channelId, messageId, client); }
    catch (err) { if (err?.code === BOT_CONNECTING) return notEditable(res, err); }
    if (own) await own.msg.delete().catch(() => {});
    res.json({ ok: true, deleted: !!own });
  } catch (err) {
    res.status(500).json({ error: err?.message });
  }
});

// ── Verification panel spawn / update (v1.7) ────────────────────────────────
app.post("/internal/verification-spawn", async (req, res) => {
  const { panelId, serverId, channelId } = req.body;
  if (!panelId || !channelId) return res.status(400).json({ error: "panelId and channelId required" });
  try {
    const { buildVerificationMessage } = await import("./utils/verificationEmbed.js");
    const { data: panel } = await api.get(`/verification/bot/${panelId}`);
    const channel = await guildChannel(serverId, channelId);
    if (!channel) return res.status(404).json({ error: "Channel not found" });
    // Cross-tenant guard: channelId е потребителски вход от dashboard-а.
    if (serverId && (channel.guildId || channel.guild?.id) !== serverId) {
      return res.status(403).json({ error: "Channel belongs to a different server" });
    }
    const { embeds, components } = buildVerificationMessage(panel);
    const msg = await channel.send({ embeds, components });
    // Панелът ВЕЧЕ е публикуван в Discord. Ако това потвърждение хвърли, целият
    // маршрут връщаше 500 → backend-ът показва „Bot did not respond" → админът
    // натиска пак → ВТОРИ жив панел в канала. Извикването е и излишно:
    // routes/verification.js записва същото след успешен отговор.
    // (Кодаджията, 07.08.2026)
    await api.patch(`/verification/bot/${panelId}/spawned`, { channelId, messageId: msg.id })
      .catch((err) => console.warn(`[verification-spawn] потвърждението към backend-а се провали: ${err?.message}`));
    res.json({ ok: true, channelId, messageId: msg.id });
  } catch (err) {
    console.error("verification-spawn error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

app.post("/internal/verification-update", async (req, res) => {
  const { panelId, serverId } = req.body;
  if (!panelId) return res.status(400).json({ error: "panelId required" });
  invalidateVerificationPanel(String(panelId)); // В3: кешът за модала не държи остарял панел
  try {
    const { buildVerificationMessage } = await import("./utils/verificationEmbed.js");
    const { data: panel } = await api.get(`/verification/bot/${panelId}`);
    if (!panel.channelId || !panel.messageId) return res.json({ ok: true, skipped: "not yet spawned" });
    // guildChannel резолвира В РАМКИТЕ на сървъра. Глобалният резолв търси
    // през ВСИЧКИ guild-ове на бота — потребителски channelId по този път е
    // cross-tenant публикуване. (Одит етап 6, затворено 12.08.2026)
    const own = await ownMessage(panel.serverId || serverId, panel.channelId, panel.messageId, client);
    if (!own) return res.status(404).json({ error: "Message no longer exists" });
    const { embeds, components } = buildVerificationMessage(panel);
    await own.msg.edit({ embeds, components });
    res.json({ ok: true });
  } catch (err) {
    if (notEditable(res, err)) return;
    console.error("verification-update error:", err?.message);
    res.status(500).json({ error: err?.message });
  }
});

app.post("/internal/ticket-close", async (req, res) => {
  try {
    const r = await handleTicketClose(client, req.body);
    // `ok:false` (непознат тикет/сървър) е ЧЕСТЕН провал, не „всичко е наред“.
    if (r?.ok === false) return res.status(404).json({ error: r.code || "NOT_FOUND" });
    res.json({ ok: true, warnings: r?.warnings || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Автозатваряне по неактивност (планировчикът). Заменя стария
// `/internal/ticket-auto-closed`, който само пускаше известие, а каналът
// оставаше отворен и пишем (Т2).
app.post("/internal/ticket-auto-close", async (req, res) => {
  try {
    const r = await handleTicketAutoClose(client, req.body || {});
    res.json(r);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// RB3 (3.17.0): затворен тикет, изтрит от таблото → и каналът му в Discord. Бекендът
// е изтрил реда първо; тук само каналът, и само ако е от същия сървър.
app.post("/internal/ticket-channel-delete", async (req, res) => {
  try {
    const serverId = req.body?.serverId;
    const r = await deleteTicketChannel(clientsFor(serverId, client), req.body || {});
    res.status(channelDeleteStatus(r)).json(r.ok ? r : { ok: false, error: r.code });
  } catch (err) {
    console.error("[ticket-channel-delete]", err?.message);
    res.status(500).json({ ok: false, error: "delete failed" });
  }
});

app.post("/internal/ticket-claimed", async (req, res) => {
  try {
    await handleTicketClaim(client, req.body);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Отговор на тикет от dashboard-а — ботът публикува embed в тикет канала от
// името на staff члена („Име · via dashboard“), без staff-ът да влиза в Discord.
// Вика се от backend/src/services/botNotifier.js → sendTicketReply().
app.post("/internal/ticket-reply", async (req, res) => {
  const { serverId, channelId, content, authorName, ticketId, number } = req.body || {};
  if (!channelId || typeof channelId !== "string" || !content || typeof content !== "string") {
    return res.status(400).json({ ok: false, reason: "channelId (string) and content (string) required" });
  }

  try {
    const { INFO } = await import("./utils/colors.js");

    // Fallback към REST fetch — кешът може да е студен след рестарт/sharding;
    // работи и за thread-базирани тикети (channels.fetch връща и threads).
    // guildChannel резолвира В РАМКИТЕ на сървъра. Глобалният резолв търси
    // през ВСИЧКИ guild-ове на бота — потребителски channelId по този път е
    // cross-tenant публикуване. (Одит етап 6, затворено 12.08.2026)
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) {
      return res.status(502).json({ ok: false, reason: "Ticket channel not found or not text-based" });
    }

    const pad = number != null ? `#${String(number).padStart(4, "0")}` : ticketId ? `· ${ticketId.slice(-8)}` : "";
    let sendError = null;
    const sent = await channel
      .send({
        embeds: [{
          author: { name: `${authorName || "Staff"} · via dashboard` },
          description: content.slice(0, 1500),
          color: INFO,
          footer: { text: `Ticket ${pad}`.trim() },
          timestamp: new Date().toISOString(),
        }],
        // allowedMentions guard: съдържанието идва от dashboard вход — никакви
        // пингове (вкл. @everyone/@here), backend-ът вече чисти, но defense in depth.
        allowedMentions: { parse: [] },
      })
      .catch((err) => {
        console.error(`[ticket-reply] ${ticketId ?? channelId}: ${err?.code ?? "?"} ${err?.message ?? err}`);
        sendError = err;
        return null;
      });

    // Причината от Discord („Missing Permissions“, „Missing Access“) стига до
    // таблото — иначе човекът вижда „ботът е недостъпен“ и не знае какво да поправи.
    if (!sent) {
      return res.status(502).json({
        ok: false,
        reason: `Discord refused the message: ${String(sendError?.message || "unknown error").slice(0, 200)}`,
      });
    }
    res.json({ ok: true, messageId: sent.id });
  } catch (err) {
    res.status(502).json({ ok: false, reason: err.message });
  }
});

// v2.2 — Open a private discussion channel with applicant (pre-decision)
// ─── Имена на членове за таблото (v53) ────────────────────────────────────────
// Страницата „Игра“ показваше сурови Discord ID в класацията, покупките,
// колекционерите, куестовете и trivia (преглед 10.10.2026). Играчите рядко са
// влизали в таблото, затова имената не са в `users` — взимат се живо от
// Discord, само за ID-тата, които таблото вече показва, и НЕ се пазят никъде.
// Връща само членове на ТОЗИ guild (fetch е в рамките на guild-а): чужд ID
// просто липсва в отговора. Таван 100 ID на заявка; извън кеша — по ЕДИН ID през
// REST (Get Guild Member), до 25 на заявка: целият списък никога не се иска и
// привилегированият intent не е нужен (docs/DISCORD_VERIFICATION.md §3.2).
app.get("/internal/guild/:guildId/members", async (req, res) => {
  const ids = [...new Set(String(req.query.ids || "").split(",").map((x) => x.trim()).filter((x) => /^\d{17,20}$/.test(x)))].slice(0, 100);
  try {
    const guild = await guildFor(req.params.guildId, client);
    if (!guild) return noGuild(res, req.params.guildId);
    const members = {};
    const missing = [];
    for (const id of ids) {
      const m = guild.members.cache.get(id);
      if (m) members[id] = m.displayName; else missing.push(id);
    }
    await Promise.all(missing.slice(0, 25).map(async (id) => {
      const m = await guild.members.fetch(id).catch(() => null);
      if (m) members[id] = m.displayName;
    }));
    res.json({ ok: true, members });
  } catch (err) {
    console.error("[guild-members]", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─── Каталог на guild-а: канали + роли (за избор от таблото) ────────────────
//
// ЗАЩО (сигнал от собственика, 08.08.2026: „нямам опция да избера в коя
// категория да се отварят тикетите" и „не искам да копирам ID-та"): таблото
// искаше СНЕЖИНКА, изписана на ръка. Тоест „изборът" беше: включи Developer
// Mode в Discord → десен бутон → Copy ID → залепи 19 цифри в поле, което не
// може да ги провери. При ролите беше още по-зле — СПИСЪК от такива ID-та,
// разделени със запетаи. Сгреши ли се цифра или се остави интервал, нищо не
// гърми: просто мълчи (същият клас, който ни изяде welcomer-а).
//
// ЕДИН маршрут за двете, защото всеки екран с настройки иска и двете — две
// заявки за един екран са две възможности едната да липсва.
//
// Само ЧЕТЕНЕ и само каквото таблото рисува: id, име, позиция, цвят и дали
// действието изобщо е възможно. Нищо друго от guild-а не напуска — това е чужд
// сървър, не наш.
app.get("/internal/guild/:guildId/directory", async (req, res) => {
  try {
    const { ChannelType, PermissionsBitField } = await import("discord.js");
    const guild = await guildFor(req.params.guildId, client);
    if (!guild) return noGuild(res, req.params.guildId);

    // `fetch()` вместо кеша: нов канал, направен преди минута, трябва да се
    // вижда веднага — иначе човекът го създава и не го намира в списъка.
    const all = await guild.channels.fetch().catch(() => guild.channels.cache);
    const me = guild.members.me;

    const WRITABLE = [ChannelType.GuildText, ChannelType.GuildAnnouncement];
    const out = { categories: [], text: [] };

    for (const ch of all.values()) {
      if (!ch) continue;
      const row = { id: ch.id, name: ch.name, position: ch.rawPosition ?? 0 };
      if (ch.type === ChannelType.GuildCategory) {
        out.categories.push(row);
      } else if (WRITABLE.includes(ch.type)) {
        // Дали ботът може да пише ТУК — таблото го показва, за да не се избере
        // канал, в който съобщението няма как да излезе.
        const perms = me ? ch.permissionsFor(me) : null;
        out.text.push({
          ...row,
          parentId: ch.parentId || null,
          canSend: !!perms?.has([
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.EmbedLinks,
          ]),
        });
      }
    }
    // Дали ботът може да СЪЗДАВА канал в дадена категория — същата логика,
    // приложена към категорията, спестява „избрах я, а не работи".
    for (const cat of out.categories) {
      const ch = all.get(cat.id);
      const perms = ch && me ? ch.permissionsFor(me) : null;
      cat.canCreate = !!perms?.has(PermissionsBitField.Flags.ManageChannels);
    }

    const byPos = (a, b) => a.position - b.position || a.name.localeCompare(b.name);
    out.categories.sort(byPos);
    out.text.sort(byPos);

    // ─── Роли ────────────────────────────────────────────────────────────────
    // `assignable` идва от СЪЩАТА функция, с която ботът реално отказва роля
    // (`isRoleSafeToSelfAssign`) — не от втора, паралелна преценка в таблото.
    // Иначе таблото щеше да предлага роля, която ботът после тихо отказва:
    // точно разминаването „едно правило, две дефиниции", което ни изгоря вече
    // няколко пъти. Причината се връща заедно с флага, за да пише КАКВО пречи.
    const roles = [];
    for (const role of (await guild.roles.fetch().catch(() => guild.roles.cache)).values()) {
      if (!role || role.id === guild.id) continue;          // @everyone не се дава
      const reason = roleAssignabilityReason(role, me);
      roles.push({
        id: role.id,
        name: role.name,
        color: role.hexColor === "#000000" ? null : role.hexColor,
        position: role.rawPosition ?? 0,
        assignable: reason === null,
        reason,
        // v59 — тагът известява ролята само ако е „mentionable“ (или ботът има
        // Mention Everyone, виж canMentionAll). Таблото предупреждава при избора.
        mentionable: !!role.mentionable,
      });
    }
    // Най-високата роля най-отгоре — така ги вижда и собственикът в Discord.
    roles.sort((a, b) => b.position - a.position || a.name.localeCompare(b.name));

    // Изводът, не самите права: може ли ботът да тагне ВСЯКА роля. Гледа правото на
    // ниво сървър — забрана на ниво канал/категория (напр. за THREAD панел) не се вижда.
    const canMentionAll = !!me?.permissions?.has(PermissionsBitField.Flags.MentionEveryone);

    res.json({ ok: true, ...out, roles, canMentionAll });
  } catch (err) {
    console.error("[guild-directory]", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/internal/application-discuss", async (req, res) => {
  try {
    const {
      serverId, applicantId, applicantTag, reviewerId, reviewerTag,
      applicationId, formName, managerRoleIds = [], discussCategoryId, transcript, ticketId,
    } = req.body;

    const { ChannelType, OverwriteType, PermissionsBitField } = await import("discord.js");
    const guild = await guildFor(serverId, client, { need: PermissionsBitField.Flags.ManageChannels });
    if (!guild) return noGuild(res, serverId);

    // v34 — формата може да фиксира категорията (Form.discussCategoryId).
    // Cross-tenant guard: ID-то е потребителски вход от dashboard-а — трябва
    // да е КАТЕГОРИЯ в СЪЩИЯ guild, иначе го игнорираме и падаме на авто-избор.
    let category = null;
    if (discussCategoryId) {
      const fixed = guild.channels.cache.get(discussCategoryId)
        || await guild.channels.fetch(discussCategoryId).catch(() => null);
      if (fixed?.type === ChannelType.GuildCategory && fixed.guildId === guild.id) {
        category = fixed;
      } else {
        console.warn(`[application-discuss] discussCategoryId ${discussCategoryId} не е категория в guild ${guild.id} — авто-избор`);
      }
    }

    // Fallback: „applications“ / „tickets“ / „reviews“ / „staff“ категория по име
    if (!category) {
      category = guild.channels.cache.find(
        (c) => c.type === ChannelType.GuildCategory &&
          /applicat|review|ticket|staff/i.test(c.name)
      );
    }

    const applicantUser = await guild.client.users.fetch(applicantId).catch(() => null);
    const cleanName = (applicantTag || "applicant").toLowerCase().replace(/[^a-z0-9-]/g, "").slice(0, 60) || "applicant";

    // `type` е изричен: без него discord.js търси човека в кеша и хвърля InvalidType, а ревюър от
    // таблото често не е там. Изтрита роля (id още в настройките на формата) отпада.
    const permissionOverwrites = [
      { id: guild.id, type: OverwriteType.Role, deny: ["ViewChannel"] },
      { id: applicantId, type: OverwriteType.Member, allow: ["ViewChannel", "SendMessages", "ReadMessageHistory", "AttachFiles"] },
      { id: reviewerId, type: OverwriteType.Member, allow: ["ViewChannel", "SendMessages", "ReadMessageHistory", "ManageMessages"] },
      // Самият бот: иначе без Administrator не вижда канала, който създава.
      ...[botAccessOverwrite(guild)].filter(Boolean),
      ...managerRoleIds.filter((roleId) => guild.roles.cache.has(roleId)).map((roleId) => ({
        id: roleId, type: OverwriteType.Role,
        allow: ["ViewChannel", "SendMessages", "ReadMessageHistory", "ManageMessages"],
      })),
    ];

    const channel = await guild.channels.create({
      name: `discuss-${cleanName}`,
      type: ChannelType.GuildText,
      parent: category?.id || null,
      permissionOverwrites,
      // Discord audit reason лимит: 512 знака — режем потребителското име на формата
      reason: `Application discussion: ${String(formName || "").slice(0, 400)} #${applicationId.slice(-8)}`,
    });

    // Д10: съобщението не мине (липсва Embed Links, изтрита роля…) → каналът се трие. Иначе оставаше
    // празен канал без бутон „Затвори“, а таблото казваше „провал“ и второ натискане правеше още един.
    try {
      // Приветствие + бутон „Затвори“ (3.12.1): каналът не се затваря при решение — затваря
      // екипът на формата по общия път на тикетите (бекендът дава панел от managerRoleIds).
      const lang = await resolveLangForGuild(serverId);
      await channel.send(discussionWelcome({
        applicantId, applicantKnown: Boolean(applicantUser), reviewerId, managerRoleIds,
        formName, applicationId, ticketId, lang,
      }));
    } catch (err) {
      await channel.delete("Discussion could not be started").catch(() => {});
      throw err;
    }

    // Копие на кандидатурата за контекст — цялото (Д7); провал тук не разваля отворения разговор.
    if (transcript) {
      for (const part of pagedEmbeds({ title: "📝 Original Application", color: MUTED }, transcript)) {
        await channel.send({ ...part, allowedMentions: { parse: [] } })
          .catch((err) => console.warn(`[application-discuss] копието не излезе цяло: ${err?.message}`));
      }
    }

    res.json({ ok: true, channelId: channel.id });
  } catch (err) {
    console.error("[application-discuss]", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/internal/whitelabel-update", async (req, res) => {
  // Called when a server's custom bot token or settings change
  const { serverId } = req.body;
  if (!serverId) return res.status(400).json({ error: "serverId required" });

  try {
    const { restartCustomClient } = await import("./services/clientManager.js");
    const newClient = await restartCustomClient(serverId, client);
    res.json({ ok: true, started: !!newClient });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Извиква се, когато tier на сървър може да е паднал БЕЗ смяна на токена: махане
// от план, отмяна/refund/dispute, дунинг деактивация, изтичане на безплатен грант. Пълната
// реконсилиация привежда работещите бранд ботове към ЕФЕКТИВНИЯ tier — сваля тези
// без право, вдига новите. Нарочно НЕ ползваме per-server `restartCustomClient`:
// той е за смяна на ТОКЕН (пази стария клиент при неуспех) и би изтекъл gateway
// сесия за все още валиден сървър. Метлата е идемпотентна и евтина (един GET).
// v3.4 — ръчна entitlement реконсилиация от админ конзолата (иначе на 6 ч).
app.post("/internal/entitlement-reconcile", async (_req, res) => {
  try {
    const { runEntitlementReconcile } = await import("./utils/entitlementReconcile.js");
    const result = await runEntitlementReconcile(client);
    res.status(result?.ok === false ? 502 : 200).json(result || { ok: false });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

app.post("/internal/whitelabel-reconcile", async (req, res) => {
  try {
    const { reconcileCustomClients } = await import("./services/clientManager.js");
    const result = await reconcileCustomClients(client);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// v51 — статус на white-label клиентите за админ конзолата (Fleet). Без токени:
// само дали е свързан, под какво име и с каква латентност.
app.get("/internal/whitelabel-status", (_req, res) => {
  const bots = {};
  for (const [serverId, c] of customClients.entries()) {
    bots[serverId] = {
      ready: !!c?.isReady?.(),
      tag: c?.user?.tag || null,
      applicationId: c?.user?.id || null,
      ping: Number.isFinite(c?.ws?.ping) ? c.ws.ping : null,
      readySince: c?.readyAt ? c.readyAt.toISOString() : null,
    };
  }
  res.json({ bots });
});

app.post("/internal/application-reviewed", async (req, res) => {
  try {
    await handleApplicationReviewed(client, req.body);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// v2.2 — Post application transcript to configured channel
app.post("/internal/application-transcript", async (req, res) => {
  try {
    const { serverId, channelId, applicationId, formName, applicantId, applicantTag, action, reviewerTag, reviewerId, note, transcript } = req.body;
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) return res.status(404).json({ error: "Transcript channel not found or not text-based" });

    const statusConfig = {
      approve: { title: "✅ Application Approved", color: SUCCESS },
      deny:    { title: "❌ Application Denied",   color: DANGER },
    };
    const cfg = statusConfig[action] || { title: "📋 Application Reviewed", color: BRAND };

    const head = {
      title: `${cfg.title} — ${formName}`.slice(0, 256),
      color: cfg.color,
      fields: [
        { name: "Applicant", value: `<@${applicantId}> (${applicantTag})`, inline: true },
        { name: "Reviewed by", value: `<@${reviewerId}> (${reviewerTag})`, inline: true },
      ],
      footer: { text: `Application ID: ${applicationId}` },
      timestamp: new Date().toISOString(),
    };
    if (note) head.fields.push({ name: "Review Note", value: note.slice(0, 1000), inline: false });

    // Д7 (3.19.0): целият транскрипт — продължението е в следващ embed или съобщение.
    for (const part of pagedEmbeds(head, transcript)) await channel.send(part);
    res.json({ ok: true });
  } catch (err) {
    console.error("[application-transcript]", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post("/internal/ticket-assigned", async (req, res) => {
  const { serverId, channelId, assigneeId, ticketId } = req.body;
  if (!assigneeId) return res.json({ ok: true });

  try {
    // Send DM to the assigned staff member
    // ЛС може да са затворени — не е критично, обявата в канала по-долу остава.
    await dmFor(serverId, assigneeId, {
      embeds: [{
        title: "🎫 New Ticket Assigned",
        description: `You have been automatically assigned a new support ticket.`,
        fields: [
          { name: "Ticket ID", value: ticketId, inline: true },
          ...(channelId ? [{ name: "Channel", value: `<#${channelId}>`, inline: true }] : []),
        ],
        color: INFO,
        footer: { text: "You can claim or unclaim it with /ticket claim" },
      }],
    }, client);

    // Also send a notification in the ticket channel
    if (channelId) {
      // Единственият маршрут без REST fallback: архивиран thread-тикет не е в
      // кеша → известието мълчеше, а маршрутът връщаше ok:true.
      // guildChannel резолвира В РАМКИТЕ на сървъра. Глобалният резолв търси
    // през ВСИЧКИ guild-ове на бота — потребителски channelId по този път е
    // cross-tenant публикуване. (Одит етап 6, затворено 12.08.2026)
    const channel = await guildChannel(serverId, channelId);
      // Текстът ползва assigneeId, не обекта `assignee` — да връзваме
      // известието за успешен users.fetch беше излишна причина да мълчи.
      if (channel) {
        await channel.send({
          embeds: [{
            description: `🛡️ This ticket has been assigned to <@${assigneeId}> via round-robin.`,
            color: INFO,
          }],
        }).catch(() => {});
      }
    }

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Appy.bot-style: apply roles and send DM to applicant after review
app.post("/internal/application-apply-outcome", async (req, res) => {
  const { serverId, userId, rolesToAdd = [], rolesToRemove = [], dmMessage, action } = req.body;
  if (!serverId || !userId) return res.status(400).json({ error: "serverId and userId required" });

  const result = {
    rolesAdded: [], rolesFailed: [], rolesRemoved: [], rolesRemoveFailed: [],
    dmSent: false, guildFound: false, memberFound: false,
  };

  try {
    // Ролите раздава онзи наш бот, чиято роля стои достатъчно високо за всичките; иначе — първият.
    const guilds = await guildsFor(serverId, client);
    const guild = guilds.find((g) => rolesToAdd.every((id) => {
      const role = g.roles.cache.get(id);
      return role && !roleAssignabilityReason(role, g.members.me);
    })) || guilds[0] || null;
    result.guildFound = !!guild;
    if (guild) {
      const member = await guild.members.fetch(userId).catch(() => null);
      result.memberFound = !!member;
      if (member) {
        const me = guild.members.me;
        for (const roleId of rolesToAdd) {
          // Гардът за роли (виж verification в interactionCreate.js): одобрена
          // кандидатура не дава опасна, управлявана или над бота роля.
          const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
          const unsafe = roleAssignabilityReason(role, me);
          if (unsafe) { result.rolesFailed.push({ roleId, reason: unsafe }); continue; }
          try {
            await member.roles.add(roleId, "Application approved");
            result.rolesAdded.push(roleId);
          } catch (err) {
            result.rolesFailed.push({ roleId, reason: err.message });
          }
        }
        for (const roleId of rolesToRemove) {
          try {
            await member.roles.remove(roleId, "Application approved");
            result.rolesRemoved.push(roleId);
          } catch (err) {
            // Досега този провал изчезваше напълно. Ролята може наистина вече
            // да я няма (нормално), но може и ботът да няма права — а това
            // трябва да се вижда.
            result.rolesRemoveFailed.push({ roleId, reason: err.message });
          }
        }
      } else {
        // Кандидатът е напуснал сървъра между подаването и решението — рутинно.
        // Досега блокът просто се прескачаше, маршрутът връщаше ok:true с празен
        // rolesAdded, а DM-ът въпреки това казваше „✅ Application Approved“.
        // Кандидатът чете „одобрен“ и няма ролята; никой не научава.
        console.warn(`[apply-outcome] членът ${userId} не е в guild ${serverId} — ${rolesToAdd.length} роли НЕ са раздадени`);
      }
    } else {
      console.warn(`[apply-outcome] guild ${serverId} е недостъпен — ${rolesToAdd.length} роли НЕ са раздадени`);
    }

    if (dmMessage) {
      const color = action === "approve" ? SUCCESS : action === "deny" ? DANGER : BRAND;
      const title = action === "approve" ? "✅ Application Approved" : action === "deny" ? "❌ Application Denied" : "📋 Application Update";
      result.dmSent = await dmFor(serverId, userId, {
        embeds: [{
          title,
          description: dmMessage,
          color,
          // Иконата на сървъра — това е най-важното DM-съобщение, което
          // изпращаме (одобрен/отказан кандидат); получателят трябва да
          // вижда веднага от кой сървър идва.
          thumbnail: guild?.iconURL?.({ size: 128 }) ? { url: guild.iconURL({ size: 128 }) } : undefined,
          footer: { text: guild?.name || "Application outcome" },
          timestamp: new Date().toISOString(),
        }],
      }, client); // затворени ЛС → false, не е фатално
    }

    // `ok` вече отразява РЕАЛНОСТТА, не факта, че не е хвърлено изключение:
    // поискани роли, нито една раздадена → не е наред, колкото и да е рутинна
    // причината. Иначе таблото и одитът записват успех, какъвто няма.
    const rolesRequested = rolesToAdd.length > 0;
    result.ok = !rolesRequested || result.rolesAdded.length > 0;
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Poll closed (scheduler auto-close или ръчно затваряне през dashboard) ─────
// Backend праща крайните бройки; ботът пресъздава poll embed-а в ЗАТВОРЕНО
// състояние (финални проценти, highlight на печелившата опция) и маха vote
// бутоните. requireBotSecret е закачен и глобално по-горе (app.use) — тук е
// повторен изрично, за да е самодокументиращо, че route-ът е авторизиран.
app.post("/internal/poll-update", requireBotSecret, async (req, res) => {
  const { serverId, channelId, messageId, question, options, multiChoice } = req.body;
  if (!channelId || !messageId || !question || !Array.isArray(options)) {
    return res.status(400).json({ error: "channelId, messageId, question, options[] required" });
  }
  try {
    // Fallback към REST fetch — кешът може да е студен след рестарт/sharding.
    // guildChannel резолвира В РАМКИТЕ на сървъра. Глобалният резолв търси
    // през ВСИЧКИ guild-ове на бота — потребителски channelId по този път е
    // cross-tenant публикуване. (Одит етап 6, затворено 12.08.2026)
    const own = await ownMessage(serverId, channelId, messageId, client);
    if (!own) {
      // Fail-safe: 404 от Discord (изтрито съобщение) → логни, не крашвай.
      console.warn(`[poll-update] message ${messageId} not found in channel ${channelId}`);
      return res.status(404).json({ error: "Message not found" });
    }

    // ПРЕизползваме poll-embed builder-а от /poll (commands/poll.js) за
    // консистентен стил. Адаптираме payload-а към очаквания формат:
    //   options: [{ label, votes }] → poll.options (string[]) + counts (number[]).
    // `closedAt` (truthy) кара builder-а да рендира closed състояние (сив цвят,
    // "Poll closed" footer, highlight на печелившата) и да върне components: []
    // → vote бутоните изчезват.
    const { buildPollMessage } = await import("./commands/poll.js");
    const pollLike = {
      question,
      options: options.map((o) => o.label),
      multiChoice: !!multiChoice,
      closesAt: null,                      // без "Closes in ..." при затворена анкета
      closedAt: new Date().toISOString(),  // маркира closed → маха бутоните
    };
    const counts = options.map((o) => Number(o.votes) || 0);
    const { embeds, components } = buildPollMessage(pollLike, counts);
    await own.msg.edit({ embeds, components });

    res.json({ ok: true });
  } catch (err) {
    if (notEditable(res, err)) return;
    console.error("[poll-update]", err.message);
    res.status(500).json({ error: err.message });
  }
});

// ── v1.8 Giveaway ended by scheduler — update Discord message + announce winners
app.post("/internal/giveaway-ended", async (req, res) => {
  const { serverId, channelId, messageId, prize, winners, giveawayId } = req.body;
  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel) return res.json({ ok: false, reason: "channel not found" });

    // Update the giveaway message
    if (messageId) {
      try {
        const { data: g } = await api.get(`/bot/giveaway/${giveawayId}`, { params: { serverId } });
        const { buildGiveawayMessage } = await import("./commands/giveaway.js");
        const { embeds, components } = buildGiveawayMessage(g, g.entryCount || 0);
        const own = await ownMessage(serverId, channelId, messageId, client);
        if (own) await own.msg.edit({ embeds, components });
      } catch {}
    }

    // Announce
    // allowedMentions guard: пингваме само победителите (реални user ID-та),
    // никога @everyone/@here — `prize` идва от dashboard вход и не бива да
    // позволява масов пинг.
    if (winners?.length) {
      await channel.send({
        content: `🎉 Congratulations ${winners.map((id) => `<@${id}>`).join(", ")}! You won **${prize}**!`,
        allowedMentions: { parse: ["users"] },
      });
    } else {
      await channel.send({
        content: `😔 Giveaway for **${prize}** ended with no eligible entrants.`,
        allowedMentions: { parse: [] },
      });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── А4: кои от участниците в раздаване още са в сървъра (backend: lib/giveawayDraw.js).
// Само конкретните id-та (≤100), не списък с членове — виж utils/giveawayMembers.js.
app.post("/internal/giveaway-members-check", async (req, res) => {
  const { serverId, userIds } = req.body || {};
  if (typeof serverId !== "string" || !/^\d{17,20}$/.test(serverId) || !Array.isArray(userIds)) {
    return res.status(400).json({ ok: false, error: "serverId and userIds required" });
  }
  try {
    const guild = await guildFor(serverId, client);
    if (!guild) return noGuild(res, serverId);
    // Частичен отговор: present — в сървъра; unknown — Discord не отговори (бекендът ги пуска).
    const { present, unknown } = await presentMembers(guild, userIds);
    res.json({ ok: true, present, unknown });
  } catch (err) {
    console.error("[giveaway-members-check]", err.message);
    res.status(500).json({ ok: false, error: "internal error" });
  }
});

// ── Т11: ролите на член (за да реши бекендът дали е „мениджър на кандидатури“). Само ЕДИН член по id.
app.post("/internal/guild-member-roles", async (req, res) => {
  const { serverId, userId } = req.body || {};
  if (![serverId, userId].every((x) => typeof x === "string" && /^\d{17,20}$/.test(x))) {
    return res.status(400).json({ ok: false, error: "serverId and userId required" });
  }
  try {
    const guild = await guildFor(serverId, client);
    if (!guild) return noGuild(res, serverId);
    const m = guild.members.cache.get(userId) || await guild.members.fetch(userId).catch(() => null);
    if (!m) return res.json({ ok: true, roleIds: [], member: false });
    res.json({ ok: true, member: true, roleIds: [...m.roles.cache.keys()].filter((id) => id !== guild.id) });
  } catch (err) {
    console.error("[guild-member-roles]", err.message);
    res.status(500).json({ ok: false, error: "internal error" });
  }
});

// ── 3.13.0 (А9–А11): напомняне за нерешена кандидатура — тагва ролите на формата в канала
// за преглед (отговор на съобщението ѝ). Каналът — в същия сървър; ролите — само от гилдията.
// `{ok:false}` = трайна пречка (бекендът не повтаря); грешка (5xx) = опитай пак по-късно.
app.post("/internal/application-reminder", async (req, res) => {
  const { applicationId, serverId, channelId, messageId, roleIds = [], applicantId, formName, waitingHours, reminder, max } = req.body || {};
  // Вече пратено (бекендът е изтекъл на 10 s и опитва пак) → „пратено“, без втори таг.
  if (reminderLedger.seen(applicationId, reminder)) return res.json({ ok: true, duplicate: true });
  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.send) return res.json({ ok: false, reason: "channel not found" });
    const guild = channel.guild;
    const lang = await resolveLangForGuild(serverId);
    const payload = reminderMessage({
      roleIds: Array.isArray(roleIds) ? roleIds : [], guildRoleIds: guild.roles.cache,
      applicantId, formName, waitingHours, reminder, max, lang, messageId,
    });
    if (!payload) return res.json({ ok: false, reason: "no valid roles" });
    // Отбелязва се ПРЕДИ пращането: бекендът чака 10 s, а при ограничение на Discord съобщението може
    // да излезе по-късно — питане в това време би тагнало втори път. Провал → отбелязването пада.
    reminderLedger.mark(applicationId, reminder);
    await channel.send(payload);
    res.json({ ok: true });
  } catch (err) {
    reminderLedger.unmark(applicationId, reminder);
    console.error("[application-reminder]", err.message);
    // Отказ от Discord (липсващи права, изтрит канал) е трайна пречка — без повторение на 5 мин.
    if (typeof err?.code === "number") return res.json({ ok: false, reason: `discord ${err.code}` });
    res.status(500).json({ ok: false, error: "internal error" });
  }
});

// ── Т6 / 3.12.1: решението се обявява в канала за обсъждане. Каналът НЕ се заключва и тикетът
// остава отворен — затваря го екипът с бутона „Затвори“ (docs/APPLICATION_DISCUSSION_SPEC.md, Д5).
app.post("/internal/application-discussion-decision", async (req, res) => {
  const { serverId, channelId, outcome } = req.body || {};
  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel) return res.json({ ok: false, reason: "channel not found" });
    const lang = await resolveLangForGuild(serverId);
    await channel.send({ content: discussionDecisionText(outcome, lang), allowedMentions: { parse: [] } });
    res.json({ ok: true });
  } catch (err) {
    console.error("[application-discussion-decision]", err.message);
    res.status(500).json({ ok: false, error: "internal error" });
  }
});

// ── В5: „запазване на роли“ е включено за сървър → затопли кеша му (виж utils/memberCacheWarm.js).
// Викан от настройките на сървъра; иначе периодичният обход го хваща до 10 мин по-късно.
app.post("/internal/member-cache-warm", async (req, res) => {
  const { serverId } = req.body || {};
  if (typeof serverId !== "string" || !/^\d{17,20}$/.test(serverId)) return res.status(400).json({ ok: false, error: "serverId required" });
  const guilds = await guildsFor(serverId, client);
  if (!guilds.length) return res.json({ ok: false, reason: "guild not found" });
  // Кешът е отделен за всеки бот (Д12) — затопля се при всеки, който е в сървъра.
  for (const guild of guilds) memberCacheWarmer.warmGuild(guild).catch(() => {});
  res.json({ ok: true });
});

// ── v1.8 Scheduled message sending
app.post("/internal/scheduled-message-send", async (req, res) => {
  const { channelId, content, embedTitle, embedDescription, embedColor, serverId } = req.body;
  try {
    const channel = await guildChannel(serverId, channelId);
    // 502, НЕ 200. При 200 планировчикът смяташе заявката за успешна и маркираше
    // съобщението като изпратено — еднократно насрочено съобщение, чийто канал е
    // изтрит, се губеше безвъзвратно, а таблото показваше „изпратено“.
    // (Кодаджията, 07.08.2026)
    if (!channel) {
      return res.status(502).json({ ok: false, reason: "channel not found or not in this guild" });
    }

    // Cross-tenant guard (F2): каналът ТРЯБВА да е в guild-а на сървъра, който
    // е насрочил съобщението — иначе чужд channelId в записа би инжектирал
    // съдържание в друг сървър. Огледало на sticky/panel sender-ите по-горе.
    if (serverId && (channel.guildId || channel.guild?.id) !== serverId) {
      return res.status(403).json({ ok: false, error: "channel not in server guild" });
    }

    if (embedTitle || embedDescription) {
      await channel.send({
        embeds: [{
          title: embedTitle || undefined,
          description: embedDescription || content,
          color: parseInt((embedColor || "#00e5ff").replace("#", ""), 16),
        }],
        // allowedMentions guard: scheduled съдържание идва от dashboard вход —
        // забраняваме всякакви пингове (вкл. @everyone/@here).
        allowedMentions: { parse: [] },
      });
    } else {
      await channel.send({ content, allowedMentions: { parse: [] } });
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Admin broadcast — send a system message to a specific server channel
// ─── v50 Server Season ───────────────────────────────────────────────────────
// Ниво нагоре от събитие в backend-а (анкета/подарък/кандидатура/тикет/верификация):
// раздай ролите за ниво и обяви. Партидите от съобщения/глас минават през utils/game.js.
app.post("/internal/game-level-up", async (req, res) => {
  const { serverId, announceChannelId, levelUpMessage, ...up } = req.body || {};
  if (!serverId || !up.userId) return res.status(400).json({ error: "serverId и userId са задължителни" });
  try {
    const { applyLevelUp } = await import("./utils/game.js");
    await applyLevelUp(client, serverId, up, announceChannelId, levelUpMessage);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ error: err.message }); }
});
// Изтекла роля от магазина (scheduler game-shop-expiry): същото махане като на временната роля. Отговорът е
// { ok, code } — „нямам право“ вече не минава за „готово“ (3.22.1: ролята оставаше завинаги).
app.post("/internal/game-role-revoke", async (req, res) => {
  const { serverId, userId, roleId } = req.body || {};
  if (!serverId || !userId || !roleId) return res.status(400).json({ error: "serverId, userId и roleId са задължителни" });
  try {
    const { expireTempRole } = await import("./utils/tempRoles.js");
    res.json(await expireTempRole(client, { serverId, userId, roleId }, "Server Season: shop role expired"));
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
// 3.20.0 — временни роли: даване и махане от таблото, махане след срока и връщане (utils/tempRoles.js).
// Отговорът винаги е 200 { ok, code }: отказът е отговор, не срив, а кодът се превежда в таблото.
for (const [event, fn] of Object.entries({ grant: "grantTempRole", remove: "removeTempRole", expire: "expireTempRole", restore: "restoreTempRole" })) {
  app.post(`/internal/temp-role-${event}`, async (req, res) => {
    const { serverId, userId, roleId } = req.body || {};
    if (!serverId || !userId || !roleId) return res.status(400).json({ error: "serverId, userId и roleId са задължителни" });
    try {
      const tempRoles = await import("./utils/tempRoles.js");
      res.json(await tempRoles[fn](client, req.body));
    } catch (err) { res.status(500).json({ error: err.message }); }
  });
}
// Етап 3: куест (STARTED публикува, PROGRESS редактира, COMPLETED/FAILED затваря + обявява).
app.post("/internal/game-quest", async (req, res) => {
  const { event, serverId } = req.body || {};
  if (!event || !serverId) return res.status(400).json({ error: "event и serverId са задължителни" });
  try {
    const { handleQuestEvent } = await import("./utils/minigames.js");
    res.json(await handleQuestEvent(client, req.body));
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
// Етап 3: trivia (POST публикува кръг от scheduler-а, CLOSE показва отговора при изтичане).
// Паритет с /spawn: пусни спътник сега от таблото. Backend-ът вече е записал появата;
// тук само се публикува — в канал, търсен САМО в този сървър (guildChannel).
app.post("/internal/game-spawn", async (req, res) => {
  const { serverId, channelId, data } = req.body || {};
  if (!data?.spawn?.id) return res.status(400).json({ ok: false, error: "spawn data required" });
  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel?.isTextBased?.()) return res.status(404).json({ ok: false, error: "Channel not found" });
    const { postSpawn } = await import("./utils/game.js");
    await postSpawn(channel, data, client);
    res.json({ ok: true });
  } catch (err) {
    console.error("[game-spawn]", err?.code || err?.message);
    res.status(502).json({ ok: false, error: err?.message || "post failed" });
  }
});
app.post("/internal/game-trivia", async (req, res) => {
  const { event, serverId, round } = req.body || {};
  if (!event || !serverId || !round) return res.status(400).json({ error: "event, serverId и round са задължителни" });
  try {
    const { postTrivia, closeTriviaMessage } = await import("./utils/minigames.js");
    if (event === "POST") return res.json(await postTrivia(client, serverId, round));
    if (event === "CLOSE") return res.json({ ok: await closeTriviaMessage(client, serverId, round, { winnerId: round.winnerId || null }) });
    res.status(400).json({ error: "непознато събитие" });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
// Етап 4: краят на сезона — обява с топ 3 в канала за обяви (scheduler game-season).
app.post("/internal/game-season-end", async (req, res) => {
  const { serverId, season } = req.body || {};
  if (!serverId || !season?.name) return res.status(400).json({ error: "serverId и season са задължителни" });
  try {
    const { announceSeasonEnd } = await import("./utils/minigames.js");
    res.json({ ok: await announceSeasonEnd(client, req.body) });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});
// Таблото смени настройките → изхвърли кеша за сървъра.
app.post("/internal/game-settings-changed", async (req, res) => {
  const { serverId } = req.body || {};
  if (!serverId) return res.status(400).json({ error: "serverId е задължителен" });
  const { invalidateGameSettings } = await import("./utils/game.js");
  invalidateGameSettings(serverId);
  res.json({ ok: true });
});

// v52 — таблото смени капана за спам ботове → изхвърли кеша и приведи
// предупреждението в канала в съответствие (махни от стария, пусни в новия).
app.post("/internal/honeypot-changed", async (req, res) => {
  const { serverId, previous } = req.body || {};
  if (!serverId) return res.status(400).json({ error: "serverId е задължителен" });
  try {
    const { syncBaitWarning } = await import("./utils/bait.js");
    res.json(await syncBaitWarning(client, String(serverId), previous || null));
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

app.post("/internal/admin-broadcast", async (req, res) => {
  const { serverId, channelId, title, message, senderTag } = req.body;
  if (!channelId || !message) return res.status(400).json({ error: "channelId and message required" });

  try {
    const channel = await guildChannel(serverId, channelId);
    if (!channel) return res.status(404).json({ error: "Channel not found or bot lacks access" });

    await channel.send({
      embeds: [{
        title: `📢 ${title || "Platform Notice"}`,
        description: message,
        color: BRAND,
        footer: { text: `— Supreme Bot admin${senderTag ? ` (${senderTag})` : ""}` },
        timestamp: new Date().toISOString(),
      }],
      // allowedMentions guard: broadcast съдържанието идва от admin dashboard
      // вход — забраняваме всякакви пингове (вкл. @everyone/@here).
      allowedMentions: { parse: [] },
    });

    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Direct message to a user (транзакционни известия от backend-а) ───────────
// Продуктът няма имейл инфраструктура → каналът за известия по абонамента
// (изтичащ пробен период, провалено плащане) е Discord DM. Вика се от
// backend/src/services/botNotifier.js → dmUser().
// requireBotSecret е закачен и глобално по-горе (app.use) — тук е повторен
// изрично, за да е самодокументиращо, че route-ът е авторизиран.
//
// Затворени DM-и НЕ са грешка на сървъра: Discord връща 50007 или 50278 („Cannot send
// messages to this user"), когато получателят е спрял DM от сървъри или е
// блокирал бота. Отговаряме 200 с { ok:false, reason } — иначе backend-ът би
// го отчел като провал и би ретрайвал известие, което никога няма да мине.
// ─── Действия с тикет от таблото (паритет с командите, 28.11.2026) ─────────────
// Backend-ът вече е проверил правата, Premium и че тикетът е на този сървър; тук каналът се
// търси САМО в този сървър (guildChannel), така че чужд channelId не може да се пипне.
const TICKET_ACTIONS = new Set(["priority", "rename", "add", "remove", "move", "category"]);
app.post("/internal/ticket-manage", async (req, res) => {
  const b = req.body || {};
  if (!TICKET_ACTIONS.has(b.action)) return res.status(400).json({ ok: false, error: "unknown action" });
  if (["add", "remove"].includes(b.action) && !/^\d{15,22}$/.test(String(b.userId || ""))) return res.status(400).json({ ok: false, error: "invalid userId" });
  if (b.action === "category" && !/^\d{15,22}$/.test(String(b.categoryId || ""))) return res.status(400).json({ ok: false, error: "invalid categoryId" });
  try {
    const channel = await guildChannel(b.serverId, b.channelId);
    if (!channel) return res.status(404).json({ ok: false, error: "Channel not found" });
    const out = await manageTicket({ ...b, guild: channel.guild, channel });
    res.json(out);
  } catch (err) {
    console.error("[ticket-manage]", b.action, err?.code || err?.message);
    res.status(502).json({ ok: false, error: err?.message || "Discord refused", code: err?.code ?? null });
  }
});

// Търсене на член по име (за „добави човек“ в таблото). Само ID и имена излизат.
app.post("/internal/member-search", async (req, res) => {
  const q = String(req.body?.q || "").trim().slice(0, 32);
  if (q.length < 2) return res.status(400).json({ ok: false, error: "query too short" });
  try {
    const guild = await guildFor(req.body?.guildId, client);
    if (!guild) return noGuild(res, req.body?.guildId);
    res.json({ ok: true, members: await searchMembers(guild, q) });
  } catch (err) {
    console.error("[member-search]", err?.message);
    res.status(500).json({ ok: false, error: "search failed" });
  }
});

// ─── Резервни копия на сървъра (docs/BACKUP_SPEC.md) ─────────────────────────
// Сървърът може да се обслужва от white-label клиент — първо него, после главния.
async function backupGuild(guildId) {
  if (!/^\d{15,22}$/.test(String(guildId || ""))) return null;
  return guildFor(guildId, client);
}
const snowflakes = (v) => (Array.isArray(v) ? v.filter((x) => /^\d{15,22}$/.test(String(x))).slice(0, 1000).map(String) : []);

// Снимка на сървъра в момента. Само за backend-а (тайната е над всички /internal маршрути).
app.post("/internal/backup-capture", async (req, res) => {
  try {
    const guild = await backupGuild(req.body?.guildId);
    if (!guild) return noGuild(res, req.body?.guildId);
    res.json({ ok: true, snapshot: await captureGuild(guild) });
  } catch (err) {
    console.error("[backup-capture]", err?.message);
    res.status(500).json({ ok: false, error: "capture failed" });
  }
});

// Проверка преди възстановяване: само кои от подадените ID-та ги има + правата на бота.
app.post("/internal/backup-preflight", async (req, res) => {
  try {
    const guild = await backupGuild(req.body?.guildId);
    if (!guild) return res.json({ ok: true, inGuild: false });
    if (!guild.members.me) await guild.members.fetchMe().catch(() => null);
    res.json(preflightGuild(guild, { roleIds: snowflakes(req.body?.roleIds), channelIds: snowflakes(req.body?.channelIds) }));
  } catch (err) {
    console.error("[backup-preflight]", err?.message);
    res.status(500).json({ ok: false, error: "preflight failed" });
  }
});

// Буди задачата. Отговаря веднага; самото възстановяване тече във фона и докладва на backend-а.
app.post("/internal/backup-restore", (req, res) => {
  const restoreId = String(req.body?.restoreId || "");
  if (!/^c[a-z0-9]{20,40}$/.test(restoreId)) return res.status(400).json({ ok: false, error: "invalid restoreId" });
  runRestoreJob(restoreId, { api, resolveGuild: backupGuild }).catch((err) => console.error("[backup-restore]", err?.message));
  res.status(202).json({ ok: true });
});

app.post("/internal/dm-user", requireBotSecret, async (req, res) => {
  // К11.3: само петте цели, snowflake и размери на embed-а; иначе 400 без ЛС.
  const invalid = validateDmBody(req.body);
  if (invalid) return res.status(400).json({ error: invalid });
  const { userId, embed, serverId } = req.body;

  try {
    // Първо главният: съобщението е от платформата. Собственик, в чийто сървър е останал само бранд
    // ботът, няма общ сървър с главния и Discord отказва → тогава праща бранд ботът (Д18.15).
    const senders = [client, ...(serverId ? clientsFor(serverId, client) : [])].filter((c, i, all) => all.indexOf(c) === i);
    let sent = null;
    for (const c of senders) {
      // allowedMentions guard: съдържанието се сглобява от backend-а, но
      // забраняваме всякакви пингове по презумпция (defense in depth).
      sent = await c.users.send(userId, { embeds: [embed], allowedMentions: { parse: [] } }).catch((err) => {
        // 50007 = DM затворен/блокиран бот; 50278 = няма общ сървър; 10013 = непознат потребител.
        console.warn(`[dm-user] ${userId}: ${err?.code ?? "?"} ${err?.message ?? err}`);
        return null;
      });
      if (sent) break;
    }

    if (!sent) return res.json({ ok: false, reason: "dm_unreachable" });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

const BOT_API_PORT = process.env.BOT_API_PORT || 3001;
app.listen(BOT_API_PORT, () => {
  console.log(`🤖 Bot internal API running on port ${BOT_API_PORT}`);
});

// ─── Login ────────────────────────────────────────────────────────────────────

client.once(Events.ClientReady, async () => {
  // After main client is ready, boot white-label clients for Premium servers
  // (Events.ClientReady — forward-compatible за discord.js v15).
  await bootAllCustomClients(client);

  // Native monetization: reconcile the FULL active entitlement list against the
  // backend. Discord never redelivers entitlement gateway events, so this sweep
  // is what catches grants/expiries missed while the bot was offline.
  const { runEntitlementReconcile } = await import("./utils/entitlementReconcile.js");
  await runEntitlementReconcile(client);

  // ...И ПЕРИОДИЧНО. Само при старт не е достатъчно: Discord не преизпраща
  // entitlement събития, а естественият край на абонамент идва като едно
  // ENTITLEMENT_UPDATE с минал ends_at. Изпуснем ли го (мрежов трепет, кратко
  // прекъсване на gateway-а без рестарт на процеса), сървърът остава платен
  // ЗАВИНАГИ — до следващия рестарт, който при стабилен контейнер може да е
  // след месеци. Дневната проверка затваря прозореца.
  // (Разбивача, 07.08.2026)
  const RECONCILE_INTERVAL_MS = Number(process.env.ENTITLEMENT_RECONCILE_MS || 6 * 60 * 60 * 1000);
  setInterval(() => {
    runEntitlementReconcile(client).catch((err) =>
      console.error(`[entitlements] периодичната реконсилиация се провали: ${err?.message}`),
    );
  }, RECONCILE_INTERVAL_MS).unref?.();
  console.log(`✅ Entitlement реконсилиация на всеки ${Math.round(RECONCILE_INTERVAL_MS / 3600000)}ч`);

  // White-label реконсилиация — същата доктрина за БРАНД БОТОВЕТЕ. `bootAll`
  // горе е само старт; tier може да падне по пътища, които не пипат токена
  // (смяна на план, отмяна/refund, дунинг, изтичане на grace или на безплатен грант).
  // Незабавното сваляне идва през WHITELABEL_UPDATE, но тази метла е застраховката
  // срещу пропуснато известие — привежда работещите клиенти към ефективния tier.
  const { reconcileCustomClients } = await import("./services/clientManager.js");
  const WL_RECONCILE_MS = Number(process.env.WHITELABEL_RECONCILE_MS || 6 * 60 * 60 * 1000);
  setInterval(() => {
    reconcileCustomClients(client).catch((err) =>
      console.error(`[ClientManager] периодичната white-label реконсилиация се провали: ${err?.message}`),
    );
  }, WL_RECONCILE_MS).unref?.();
  console.log(`✅ White-label реконсилиация на всеки ${Math.round(WL_RECONCILE_MS / 3600000)}ч`);

  // В5: кешът на членовете се затопля САМО за сървъри със запазване на роли (виж
  // utils/memberCacheWarm.js — защо е нужно и защо е допустимо изключение от GDPR гейта).
  memberCacheWarmer.start(client, () => customClients.values());
});

// Graceful shutdown — destroy white-label sessions and the main client so
// Discord doesn't keep zombie gateway sessions after a container stop.
async function shutdown(signal) {
  console.log(`Received ${signal} — shutting down...`);
  try {
    const { shutdownAllCustomClients } = await import("./services/clientManager.js");
    await shutdownAllCustomClients();
  } catch (err) {
    console.error("Error shutting down custom clients:", err.message);
  }
  // В8: буферираният XP се изпраща преди client.destroy() (applyLevelUp ползва клиента),
  // но с таймаут — иначе недостъпен backend би провесил спирането.
  try {
    const { flushXp } = await import("./utils/game.js");
    const { flushWithTimeout } = await import("./utils/shutdownFlush.js");
    await flushWithTimeout(flushXp, client);
  } catch (err) {
    console.error("Error flushing XP on shutdown:", err.message);
  }
  client.destroy();
  process.exit(0);
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// Process-level предпазна мрежа: неуловен rejection/exception в СПОДЕЛЕНИЯ бот
// не бива да сваля процеса за всички наематели тихо. Логваме (+ Sentry, ако е
// конфигуриран) и оставаме живи при unhandledRejection; при uncaughtException
// правим грациозен shutdown (състоянието е неизвестно — процес-мениджърът ще
// рестартира чисто).
process.on("unhandledRejection", (reason) => {
  console.error("[bot] Unhandled promise rejection:", reason);
  try { Sentry.captureException(reason); } catch { /* Sentry optional */ }
});
process.on("uncaughtException", (err) => {
  console.error("[bot] Uncaught exception:", err);
  try { Sentry.captureException(err); } catch { /* Sentry optional */ }
  shutdown("uncaughtException");
});

// Без .catch отказът на login (невалиден токен, DisallowedIntents, мрежа) се
// поглъщаше от unhandledRejection handler-а по-горе, който НАРОЧНО оставя
// процеса жив. Резултат: контейнерът стои `Up (unhealthy)` завинаги — Docker не
// рестартира по health, а само по изход на процеса. Ботът никога не влиза, а
// нищо не го поправя. (Наблюдателят, 07.08.2026)
startRoleCatchUp(client); // роли, пропуснати докато ботът не е слушал (3.23.0, ВР8)
expectCustomClients(); // до първия списък с бранд ботове „няма го“ не е отговор (Д18.20)
client.login(process.env.BOT_TOKEN).catch((err) => {
  console.error(`[bot] LOGIN се провали: ${err?.code || ""} ${err?.message}`);
  try { Sentry.captureException(err); } catch { /* Sentry optional */ }
  // Излизаме с грешка, за да сработи restart политиката на Docker.
  process.exit(1);
});
