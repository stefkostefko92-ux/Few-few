// bot/src/services/clientManager.js
// Manages multiple Discord.js Client instances for white-label bots.
// Each Premium server with a custom bot token gets its own dedicated client.
// The main client (BOT_TOKEN) handles all non-custom servers.
//
// v1.4 rewrite: drops the fragile `mainClient._events.interactionCreate` hack
// and directly loads event modules into white-label clients, the same way
// the main client does. This is robust across Discord.js internal changes.

import { memberCacheWarmer } from "../utils/memberCacheWarm.js";
import { watchGaps } from "../utils/roleGaps.js";
import { sendOnlyChangedFields } from "../utils/channelPatch.js";
import {
  Client,
  GatewayIntentBits,
  Partials,
  REST,
  Routes,
  Events,
  Guild,
} from "discord.js";
import { readdirSync } from "fs";
import { fileURLToPath, pathToFileURL } from "url";
import { dirname, join } from "path";
import api, { registerServer } from "../utils/api.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);

// Ключалки срещу едновременни boot-ове за един и същ сървър.
const bootLocks = new Map(); // serverId → Promise<Client|null>

// Map: serverId → Discord.js Client instance
const customClients = new Map();

// ─── Кого още чакаме (3.19.0, Д18.20) ───────────────────────────────────────
// Бранд бот, който се свързва, още няма сървъри в кеша и не може да редактира съобщенията си. „Няма го“
// тогава е лъжа: платена роля се отчиташе за махната, а таблото казваше „публикувай пак“.
const awaiting = new Set(); // сървъри, чийто бранд бот трябва да върви
let listKnown = true;       // false между старта на процеса и първия прочетен списък

/** index.js, преди login: кои сървъри имат бранд бот, още не се знае. */
export function expectCustomClients() { listKnown = false; }

/** Бранд ботът на сървъра трябва да върви, но още не е свързан (или не знаем дали има такъв). */
export function brandPending(serverId) {
  return !listKnown || (awaiting.has(serverId) && !customClients.get(serverId)?.isReady());
}

// Неуспех (бекендът или мрежата мълчат) се повтаря скоро, а не чак при метлата на 6 часа.
const RETRY_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
let retryTimer = null;
let retries = 0;
function retryIfWaiting(mainClient) {
  clearTimeout(retryTimer);
  if (listKnown && ![...awaiting].some(brandPending)) { retries = 0; return; }
  retryTimer = setTimeout(() => reconcileCustomClients(mainClient).catch(() => {}), Math.min(RETRY_MAX_MS, RETRY_MS * 2 ** retries++));
  retryTimer.unref?.();
}

// Главният е излязъл от сървъра, докато бранд ботът се свързва: дали сървърът е „напуснат“, се решава,
// щом се разбере дали другият е вътре. Без това отказан токен оставяше сървъра „активен“ без нито един бот.
const undecidedLeaves = new Set();
export function decideLeaveLater(serverId) { undecidedLeaves.add(serverId); }
async function settleLeaves(mainClient) {
  if (mainClient?.isReady?.() === false) return;
  for (const id of [...undecidedLeaves]) {
    if (brandPending(id)) continue;
    undecidedLeaves.delete(id);
    if ([mainClient, customClients.get(id)].some((c) => c?.guilds?.cache?.has?.(id))) continue;
    await api.delete(`/bot/server/${id}`).catch((err) => { undecidedLeaves.add(id); console.warn(`[ClientManager] ${id}: ${err?.message}`); });
  }
}
const settle = async (mainClient) => { await settleLeaves(mainClient); retryIfWaiting(mainClient); };

// Discord отказва самия токен или правата му: чакането не помага, само човек. При свързване грешката е без
// код (@discordjs/ws), затова се гледа и текстът.
const isHopeless = (err) => err?.code === "TokenInvalid" || /authentication failed|(disallowed|invalid) intents/i.test(err?.message || "");

// Lazily-loaded event module list (loaded once on first boot)
let cachedEvents = null;

const SHARED_INTENTS = [
  GatewayIntentBits.Guilds,
  GatewayIntentBits.GuildMessages,
  // Привилегирован intent (1<<15): същите две употреби като главния бот —
  // транскрипт в тикет каналите и категория „messages“ в лога; броенето не е
  // употреба от 3.17.0 (виж bot/src/index.js и docs/DISCORD_VERIFICATION.md §3.1). Без него content
  // идва празен. Включва се в Dev Portal на всеки white-label бот; review при 10 000+.
  GatewayIntentBits.MessageContent,
  // Привилегирован intent (1<<1): GuildMember събитията (приветствие, autorole,
  // запазени роли, лог „members“) — като главния бот. Dev Portal + review при 10 000+.
  GatewayIntentBits.GuildMembers,
  // Непривилегирован intent (1<<7): Server Event Logging на гласови действия
  // (voiceStateUpdate). Без него white-label ботът не вижда VOICE_STATE_UPDATE.
  GatewayIntentBits.GuildVoiceStates,
  // Непривилегирован intent (1<<2): Server Event Logging на модерация
  // (guildBanAdd/Remove). Без него white-label ботът не вижда GUILD_BAN_*.
  GatewayIntentBits.GuildModeration,
  GatewayIntentBits.DirectMessages,
  // Непривилегирован intent (1<<10): Reaction Roles (v33) — без него
  // white-label ботът не получава messageReactionAdd/Remove.
  GatewayIntentBits.GuildMessageReactions,
];

/**
 * Load and cache all event modules from /events. Each module exports
 * { name, once, execute }. We use the same set as the main client.
 */
async function loadEventModules() {
  if (cachedEvents) return cachedEvents;
  const eventsDir = join(__dirname, "..", "events");
  // Skip ready.js: it syncs global commands for the MAIN application and
  // writes a shared hash file — running it per white-label client redeploys
  // the main bot's commands once per custom client and races the hash file.
  // clientManager registers guild commands for custom clients itself.
  // Skip entitlement*.js: Discord monetization SKUs belong to the MAIN
  // application only — custom bot apps never receive entitlements for our
  // SKUs, so wiring these on white-label clients is dead (and noisy) coupling.
  const files = readdirSync(eventsDir).filter(
    (f) => f.endsWith(".js") && f !== "ready.js" && !f.startsWith("entitlement")
  );
  const events = [];
  for (const file of files) {
    const mod = await import(pathToFileURL(join(eventsDir, file)).href);
    if (mod.default?.name && mod.default?.execute) events.push(mod.default);
  }
  cachedEvents = events;
  return events;
}

/**
 * Create a Client, attach all event modules, copy command collection,
 * and return the still-unlogged-in instance.
 */
// ─── Обвързване с наетия guild (H1, решение на собственика 07.08.2026) ───────
// White-label клиентът се вдига ЗА ЕДИН сървър — този, за който е платено. Но
// event handler-ите се закачаха глобално и действаха по guild-а от самото
// събитие. Значи собственикът на custom бота можеше да го покани навсякъде и
// нашата инфраструктура обслужваше неограничено сървъри срещу един абонамент
// (а guildCreate дори ги регистрираше като нови безплатни сървъри).
//
// Избраното поведение: клиентът работи САМО в обвързания guild; събития от
// другаде се пропускат с еднократно предупреждение на guild.
function guildIdFromArgs(args) {
  for (const a of args) {
    if (!a) continue;
    if (a instanceof Guild) return a.id;
    if (typeof a.guildId === "string") return a.guildId;
    if (a.guild?.id) return a.guild.id;
    if (a.message?.guild?.id) return a.message.guild.id;   // MessageReaction
    if (typeof a.first === "function") {                   // Collection (bulk delete)
      const f = a.first();
      if (f?.guild?.id) return f.guild.id;
      if (typeof f?.guildId === "string") return f.guildId;
    }
  }
  return null; // DM / не може да се определи → не блокираме (form сесиите живеят в DM)
}

const warnedForeign = new Set(); // `${serverId}:${guildId}` — по едно предупреждение

async function createConfiguredClient(mainClient, boundServerId) {
  const client = new Client({
    intents: SHARED_INTENTS,
    // Message + Reaction + User partials: Reaction Roles (v33) върху некеширани
    // съобщения/потребители — виж същия коментар в bot/src/index.js
    // (Partials.User е нужен, за да се емитва messageReactionRemove).
    partials: [Partials.Channel, Partials.Message, Partials.Reaction, Partials.User, Partials.GuildMember],
  });

  sendOnlyChangedFields(client);

  // Share command collection (it's read-only after startup)
  client.commands = mainClient.commands;

  // Mark as a white-label client — a separate Discord application that does
  // NOT own the main bot's SKUs. Utils (e.g. sendPremiumRequired) check this
  // to avoid sending native premium buttons with a foreign sku_id.
  client.isWhiteLabel = true;

  // Attach every event handler the main client has
  const events = await loadEventModules();
  for (const ev of events) {
    const fn = (...args) => {
      const gid = guildIdFromArgs(args);
      if (boundServerId && gid && gid !== boundServerId) {
        const key = `${boundServerId}:${gid}`;
        if (!warnedForeign.has(key)) {
          warnedForeign.add(key);
          console.warn(
            `[white-label] клиентът на ${boundServerId} получи събитие от НЕОБВЪРЗАН guild ${gid} — пропускам (лицензът покрива един сървър)`,
          );
        }
        return undefined;
      }
      return ev.execute(...args);
    };
    if (ev.once) client.once(ev.name, fn);
    else         client.on(ev.name, fn);
  }

  // Low-level error protection — never crash the process over a white-label hiccup
  client.on("error", (err) => {
    console.error(`[ClientManager] client error:`, err?.message || err);
  });
  client.on("shardError", (err) => {
    console.error(`[ClientManager] shard error:`, err?.message || err);
  });

  return client;
}

/**
 * Boot a white-label client for a specific server.
 * Fetches the decrypted token from the backend, logs in, registers commands
 * under the white-label bot's own application ID.
 */
/**
 * Регистрира slash командите на основния бот като guild команди на white-label клиента.
 * Вика се при ClientReady и при GuildCreate за собствения сървър (покана след старта).
 */
async function registerWhiteLabelCommands(client, mainClient, serverId, token) {
  const commands = [...mainClient.commands.values()].map((c) => c.data.toJSON());
  try {
    const rest = new REST().setToken(token);
    await rest.put(Routes.applicationGuildCommands(client.user.id, serverId), { body: commands });
    console.log(`   ↳ ${commands.length} slash commands registered for ${serverId}`);
  } catch (err) {
    console.error(`[ClientManager] Command registration failed for ${serverId}:`, err?.message);
  }
}

export async function bootCustomClient(serverId, mainClient, { force = false } = {}) {
  // Already running — reuse. ОСВЕН при force: рестартът след смяна на токена
  // минаваше точно оттук и връщаше СТАРИЯ жив клиент, тоест новият токен
  // никога не влизаше в сила, а таблото рапортуваше успех.
  // (Качествения, 07.08.2026)
  const existing = customClients.get(serverId);
  if (!force && existing?.isReady()) return existing;

  // Ключалка срещу check-then-act: два едновременни boot-а (напр. ready
  // реконсилиация + ръчен рестарт) създаваха ДВА клиента за един сървър —
  // единият оставаше завинаги без референция и течеше gateway сесия.
  const inFlight = bootLocks.get(serverId);
  if (inFlight && !force) return inFlight;
  // Тръгналото вдигане може вече да е прочело стария токен → първо то, после наново с новия.
  if (inFlight) { await inFlight; return bootCustomClient(serverId, mainClient, { force }); }

  const promise = (async () => {
  let client = null;
  awaiting.add(serverId);
  try {
    // Fetch decrypted token via the bot-secret-protected endpoint
    const { data } = await api.get(`/bot/server/${serverId}/token`);
    if (!data?.token) {
      // Няма токен — планът е спрян или админът го е изтрил. Работещият клиент
      // трябва да СЛЕЗЕ, иначе white-label ботът продължава да обслужва сървър,
      // за който вече не се плаща.
      console.log(`[ClientManager] ${serverId}: няма токен — ${customClients.has(serverId) ? "свалям работещия клиент" : "пропускам"}`);
      await shutdownCustomClient(serverId);
      return null;
    }

    client = await createConfiguredClient(mainClient, serverId);
    watchGaps(client, { serverId }); // преди login: и пропуснатото преди старта (ВР8)

    // Register slash commands once the client is ready
    client.once(Events.ClientReady, async () => {
      console.log(`🤖 White-label ready for ${serverId}: ${client.user.tag}`);

      await registerWhiteLabelCommands(client, mainClient, serverId, data.token);

      // Поканен, докато е бил спрян: guildCreate не идва наново, а ready.js върви само за главния
      // бот → сървърът оставаше „напуснат“ в таблото, макар ботът да е в него (3.19.0, Д12.4).
      const home = client.guilds.cache.get(serverId);
      if (home) await registerServer(home).catch((err) => console.warn(`[ClientManager] ${serverId}: ${err?.message}`));
      // Обратното: главният е излязъл, докато този се е свързвал, и е приел, че той е вътре (anotherBotIn).
      // Маршрутът прави нещо само първия път, затова рестартите не повтарят нищо.
      // Главният още не е свързан → празният му кеш не значи „няма го“.
      else if (mainClient.isReady?.() !== false && !mainClient.guilds?.cache?.has?.(serverId)) {
        await api.delete(`/bot/server/${serverId}`).catch((err) => console.warn(`[ClientManager] ${serverId}: ${err?.message}`));
      }

      // Брандиране: само името при вдигане. Аватарът иска изрична промяна —
      // виж applyBranding защо (лимит ~2 смени/час и невъзможно сравнение).
      await applyBranding(client, serverId, { withAvatar: false });

      // В5: кеш на членовете за сървъра на бранд бота — само при включено запазване на роли.
      memberCacheWarmer.warmAll(client).catch(() => {});
    });

    // Покана на бранд бота в сървъра СЛЕД старта: при ClientReady Discord е върнал 50001
    // (Missing Access), затова командите се регистрират пак тук (одит за готовност 14.12.2026).
    client.on(Events.GuildCreate, (guild) => {
      if (guild.id === serverId) registerWhiteLabelCommands(client, mainClient, serverId, data.token).catch(() => {});
    });

    // Необратимо затваряне (токенът е сменен в Discord, отнет intent): discord.js не опитва пак, а isReady()
    // остава true. Мъртвият клиент щеше да се избира пръв за всяко действие, макар главният да може да го свърши.
    client.on(Events.ShardDisconnect, ({ code } = {}) => {
      if (customClients.get(serverId) !== client) return;
      console.error(`[ClientManager] ${serverId}: Discord затвори връзката окончателно (${code}) — свалям бранд бота`);
      shutdownCustomClient(serverId);
    });

    await client.login(data.token);
    if (!awaiting.has(serverId)) { // правото е паднало, докато се е свързвал
      await client.destroy().catch(() => {});
      return null;
    }
    // Новият е вътре → чак сега слиза предишният (смяна на токена или изпаднал клиент). Изпуснат от
    // картата, той щеше да се свързва сам до безкрай и да отговаря успоредно с новия.
    const previous = customClients.get(serverId);
    customClients.set(serverId, client);
    if (previous && previous !== client) {
      await previous.destroy().catch((err) => console.error(`[ClientManager] old client destroy for ${serverId}:`, err?.message));
    }
    return client;
  } catch (err) {
    // Common: Invalid token (revoked), Used token (bot already running elsewhere), DisallowedIntents
    console.error(`[ClientManager] boot failed for ${serverId}: ${err?.code || ""} ${err?.message}`);
    await client?.destroy().catch(() => {});
    // Отказан токен: изпадналият предишен клиент няма да се върне сам. Работещият остава.
    if (isHopeless(err) && !customClients.get(serverId)?.isReady()) await shutdownCustomClient(serverId);
    return null;
  }
  })();

  bootLocks.set(serverId, promise);
  try {
    return await promise;
  } finally {
    bootLocks.delete(serverId);
  }
}

/**
 * Прилага брандирането (име + аватар) към ЖИВИЯ Discord бот.
 *
 * Дупката, която затваря (докладвана от собственика, 07.08.2026): полетата се
 * записваха в базата и брандираха HTML транскрипта, но НИКОГА не стигаха до
 * Discord — в целия бот единственото `client.user.*` извикване беше
 * `setActivity`. Клиентът плаща White-label, попълва име и снимка, интерфейсът
 * казва „запазено“, а ботът си остава със старото. Главното обещание на
 * тарифата не работеше.
 *
 * Дисциплина:
 *   • Името се сменя САМО ако наистина се различава. Discord дава на бота ~2
 *     смени на час; сляпо прилагане при всеки boot изгаря лимита и после
 *     истинската промяна не минава.
 *   • Аватарът се праща само когато е поискан ИЗРИЧНО (`withAvatar`) — при
 *     рестарт заради смяна на настройките, не при всяко вдигане: не можем да
 *     сравним локален URL с хеша в Discord, значи всеки boot би пращал наново.
 *   • Провалът НИКОГА не спира бота: без бранд той пак обслужва тикетите.
 */
export async function applyBranding(client, serverId, { withAvatar = false } = {}) {
  let branding;
  try {
    const { data } = await api.get(`/bot/server/${serverId}/branding`);
    branding = data;
  } catch (err) {
    console.warn(`[ClientManager] брандиране за ${serverId}: не се прочете — ${err?.message}`);
    return;
  }
  if (!branding) return;

  // ЕДНА заявка за име+аватар, не две.
  //
  // `setUsername()` и `setAvatar()` не са независими извиквания: и двете правят
  // `this.edit()` вътрешно (discord.js v14 `ClientUser.js:83,97`), тоест един и
  // същ `PATCH /users/@me` и един и същ bucket с лимит ~2/час. Клиент, който
  // смени И името, И снимката наведнъж, харчеше ДВА опита вместо един — при
  // втора такава промяна в същия час третата заявка увисва в опашката с часове
  // и брандирането „не работи“ без нито един ред грешка. Точно оплакването,
  // заради което този код беше написан. (Дискорджията, одит 07.08.2026)
  const patch = {};
  if (branding.name && client.user?.username !== branding.name) patch.username = branding.name;
  if (withAvatar && branding.avatarDataUri) patch.avatar = branding.avatarDataUri;
  if (Object.keys(patch).length === 0) return;

  const what = Object.keys(patch).join("+");
  try {
    await client.user.edit(patch);
    console.log(`[ClientManager] ${serverId}: брандирането е приложено (${what})`);
  } catch (err) {
    // 50035 = невалидно име (заето/забранена дума); 429 = изчерпан лимит.
    const why = err?.code === 429 || err?.status === 429
      ? "Discord ограничава смените на профил (~2/час) — ще мине по-късно"
      : err?.message;
    console.warn(`[ClientManager] ${serverId}: брандирането не се приложи (${what}) — ${why}`);
  }
}

/**
 * Shut down and remove the custom client for a server.
 * Called when a server downgrades from Premium or removes their custom token.
 */
export async function shutdownCustomClient(serverId) {
  awaiting.delete(serverId);
  const client = customClients.get(serverId);
  if (!client) return;
  customClients.delete(serverId); // преди чакането: иначе изхвърля клиент, вдигнат междувременно

  try {
    await client.destroy();
    console.log(`[ClientManager] shut down white-label for ${serverId}`);
  } catch (err) {
    console.error(`[ClientManager] shutdown error for ${serverId}:`, err?.message);
  }
}

/**
 * Restart the client for a server — used when the admin updates the bot token.
 * НАИСТИНА атомарно: вдигаме НОВИЯ клиент пръв и сваляме стария ЕДВА след
 * успешен login. Ако новият токен е невалиден (boot връща null), пазим стария
 * работещ клиент — иначе грешен токен сваляше напълно работещ white-label бот
 * офлайн (одит HIGH). И двете прави bootCustomClient: при успех сменя картата и
 * сваля стария, при провал картата остава на стария клиент.
 */
export async function restartCustomClient(serverId, mainClient) {
  // force: без него boot-ът вижда живия клиент и връща него — новият токен
  // никога не влизаше в сила.
  const fresh = await bootCustomClient(serverId, mainClient, { force: true });
  await settle(mainClient);
  if (fresh) {
    // Рестартът идва от ИЗРИЧНА промяна на настройките (WHITELABEL_UPDATE) —
    // тук аватарът наистина трябва да се приложи.
    await applyBranding(fresh, serverId, { withAvatar: true });
    return fresh;
  }
  // Новият токен не тръгна → НЕ оставяй сървъра без бот; старият продължава. Махнат токен (без клиент в
  // картата) → null, не угасеният клиент.
  const kept = customClients.get(serverId) || null;
  if (kept) console.warn(`[ClientManager] restart за ${serverId}: новият токен не тръгна — пазя работещия стар клиент`);
  return kept;
}

/**
 * Get the appropriate client for a given guild.
 * Returns the custom client if one is ready, otherwise the main client.
 */
export function getClientForGuild(guildId, mainClient) {
  const custom = customClients.get(guildId);
  return custom?.isReady() ? custom : mainClient;
}

/**
 * On startup, boot all white-label clients for Premium servers with a custom token.
 * Runs in batches to avoid hitting Discord's identify rate limit.
 */
export async function bootAllCustomClients(mainClient) {
  retries = 0;
  try {
    const { data: servers } = await api.get("/bot/servers/with-custom-tokens");
    for (const s of servers || []) awaiting.add(s.id);
    listKnown = true;
    if (!servers?.length) {
      console.log(`[ClientManager] no white-label servers to boot`);
      return;
    }

    console.log(`[ClientManager] booting ${servers.length} white-label client(s)...`);

    // Batch with a pause between batches (Discord allows ~1 identify/5s per token but
    // different tokens are independent — still be polite)
    const BATCH = 5;
    for (let i = 0; i < servers.length; i += BATCH) {
      const batch = servers.slice(i, i + BATCH);
      await Promise.allSettled(batch.map((s) => bootCustomClient(s.id, mainClient)));
      if (i + BATCH < servers.length) {
        await new Promise((r) => setTimeout(r, 2000)); // 2s pause between batches
      }
    }

    const ok = [...customClients.values()].filter((c) => c.isReady()).length;
    console.log(`[ClientManager] white-label clients online: ${ok}/${servers.length}`);
  } catch (err) {
    // Non-fatal: main bot still works even if white-label boot fails
    console.error("[ClientManager] bootAll failed:", err?.message);
  } finally {
    await settle(mainClient);
  }
}

/**
 * Реконсилиация: приведи РАБОТЕЩИТЕ white-label клиенти в съответствие с това
 * КОИ сървъри имат право на white-label бот СЕГА.
 *
 * ЗАЩО СЪЩЕСТВУВА (одит 07.08.2026): white-label клиентът се вдигаше при старт
 * (`bootAllCustomClients`) и се сваляше само когато токенът се смени
 * (`WHITELABEL_UPDATE` от servers.js). Но tier може да падне по НАПЪЛНО ДРУГИ
 * пътища, които не пипат токена: смяна на план, изтичане на безплатен грант, отмяна/refund/
 * chargeback на агенцията, дунинг деактивация, изтичане на grace. По всички тях
 * `customBotToken` си остава в базата — сменя се само ЕФЕКТИВНИЯТ план. Резултат:
 * бранд ботът продължаваше да обслужва сървър, който вече не плаща за него, до
 * следващ рестарт на процеса (при стабилен контейнер — месеци).
 *
 * `/bot/servers/with-custom-tokens` е единственият източник на истина за „кой
 * трябва да върви“ (гейтва на ефективния tier, не на суровата колона). Тук само
 * караме работещото множество да съвпадне с него: вдигаме липсващите, сваляме
 * излишните. Идемпотентно — безопасно е да се вика колкото често искаш.
 *
 * Огледало на `runEntitlementReconcile` за Discord монетизацията: Discord/Stripe
 * не преизпращат всяко събитие, затова периодичната метла е това, което лови
 * пропуснатото.
 */
export async function reconcileCustomClients(mainClient) {
  let eligible;
  try {
    const { data } = await api.get("/bot/servers/with-custom-tokens");
    eligible = new Set((data || []).map((s) => s.id));
  } catch (err) {
    // Fail-closed срещу ГРЕШНО сваляне: ако backend-ът е недостъпен, НЕ приемаме
    // „нула права“ и не сваляме живи клиенти. По-добре временно надживял клиент,
    // отколкото да свалим всички бранд ботове заради мрежов трепет.
    console.error("[ClientManager] reconcile: backend недостъпен — пропускам:", err?.message);
    retryIfWaiting(mainClient);
    return { booted: 0, shutDown: 0, skipped: true };
  }

  listKnown = true;
  for (const id of [...awaiting]) if (!eligible.has(id) && !customClients.has(id)) awaiting.delete(id);
  for (const id of eligible) awaiting.add(id);

  let shutDown = 0;
  // 1) Свали работещи клиенти, които вече НЯМАТ право.
  for (const serverId of [...customClients.keys()]) {
    if (!eligible.has(serverId)) {
      console.log(`[ClientManager] reconcile: ${serverId} вече няма white-label tier — свалям`);
      await shutdownCustomClient(serverId);
      shutDown++;
    }
  }

  // 2) Вдигни имащи право, които не вървят (напр. seat закачен без смяна на токен).
  let booted = 0;
  const toBoot = [...eligible].filter((id) => !customClients.get(id)?.isReady());
  const BATCH = 5;
  for (let i = 0; i < toBoot.length; i += BATCH) {
    const batch = toBoot.slice(i, i + BATCH);
    const results = await Promise.allSettled(batch.map((id) => bootCustomClient(id, mainClient)));
    booted += results.filter((r) => r.status === "fulfilled" && r.value).length;
    if (i + BATCH < toBoot.length) await new Promise((r) => setTimeout(r, 2000));
  }

  if (shutDown || booted) {
    console.log(`[ClientManager] reconcile: вдигнати ${booted}, свалени ${shutDown}`);
  }
  await settle(mainClient);
  return { booted, shutDown, skipped: false };
}

/**
 * Graceful shutdown of all white-label clients (called on SIGTERM/SIGINT).
 */
export async function shutdownAllCustomClients() {
  const ids = [...customClients.keys()];
  if (!ids.length) return;
  console.log(`[ClientManager] shutting down ${ids.length} white-label client(s)...`);
  await Promise.allSettled(ids.map((id) => shutdownCustomClient(id)));
}

export { customClients };
