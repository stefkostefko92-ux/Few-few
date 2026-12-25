// bot/src/utils/memberCacheWarm.js
// В5: затопляне на кеша на членовете — САМО за сървъри с включено „запазване на роли“.
//
// ЗАЩО Е НУЖНО: discord.js 14 емитва `guildMemberRemove` само за кеширани членове (или
// частични, с `Partials.GuildMember`, но те нямат роли). Без пълен кеш на големи сървъри
// снимката на ролите при напускане е празна/липсва и „лепкавите роли“ мълчаливо не работят.
//
// ЗАЩО ТОВА Е ИЗКЛЮЧЕНИЕ ОТ ПРАВИЛОТО „без масово теглене на членове“ (GDPR, виж
// backend/src/__tests__/discordCompliance.test.js): теглим списъка САМО на сървър, чийто собственик
// е включил запазването на роли (тоест е възложил обработката на ролите на членовете), един път на
// връзка с Discord (нова връзка или срив изчистват списъка — ВР8.9), последователно и с пауза — не за
// всички сървъри и не за други цели.
// Това е ЕДИНСТВЕНОТО място в бота с `members.fetch()` без аргумент (гейтът го пази).
import api from "./api.js";

const DEFAULT_PAUSE_MS = 3000;
const RESCAN_MS = 10 * 60 * 1000; // „настройката се включи“ → затопляне до 10 мин по-късно
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listEnabledIdsFromBackend() {
  const { data } = await api.get("/bot/sticky-roles/servers");
  return Array.isArray(data?.serverIds) ? data.serverIds.map(String) : [];
}
async function isEnabledFromBackend(serverId) {
  const { data } = await api.get(`/bot/server/${serverId}`);
  return !!data?.stickyRolesEnabled;
}

export function createMemberCacheWarmer({
  listEnabledIds = listEnabledIdsFromBackend,
  isEnabled = isEnabledFromBackend,
  pauseMs = DEFAULT_PAUSE_MS,
} = {}) {
  // Ключът е ОБЕКТЪТ на сървъра, не ID-то: кешът на членовете е отделен за всеки клиент. С ID главният
  // бот „затопляше“ и бранд бота, а след смяна на токена новият клиент никога не се затопляше —
  // запазването на роли спираше мълчаливо (3.19.0).
  const warmed = new WeakSet();
  const inflight = new WeakMap(); // сървър → обещанието на тегленето, което върви
  const cleared = new WeakSet(); // изчистени, докато се теглят: отговорът може да е от старата връзка

  function fetchOne(guild) {
    if (!inflight.has(guild)) inflight.set(guild, fetchAll(guild).finally(() => inflight.delete(guild)));
    return inflight.get(guild);
  }
  async function fetchAll(guild) {
    cleared.delete(guild);
    try {
      await guild.members.fetch(); // ← единственото разрешено извикване без аргумент (виж горе)
      if (cleared.has(guild)) return false;
      warmed.add(guild);
      return true;
    } catch (err) {
      console.warn(`[member-cache] ${guild.id}: ${err?.message} — ще опитам при следващия обход`);
      return false;
    }
  }

  return {
    warmed,
    /** Пълен ли е списъкът; ако не е — тегли го. Само за сървър със запазване на роли (roleCatchUp.js). */
    ensure: async (guild) => warmed.has(guild) || fetchOne(guild),
    /** Discord е изчистил членовете на сървъра (roleGaps.js) → следващият обход ги тегли пак. */
    forget(guild) { warmed.delete(guild); cleared.add(guild); },
    /** Един сървър (guildCreate / „настройката се включи“): само ако запазването на роли е включено. */
    async warmGuild(guild) {
      try {
        if (!guild?.id || warmed.has(guild) || !(await isEnabled(guild.id))) return false;
      } catch { return false; }
      return fetchOne(guild);
    },
    /** Всички сървъри на клиента със запазване на роли — последователно, с пауза. */
    async warmAll(client) {
      let ids;
      try { ids = new Set(await listEnabledIds()); } catch (err) {
        console.warn(`[member-cache] списъкът със сървъри не се зареди: ${err?.message}`);
        return 0;
      }
      let n = 0;
      for (const guild of client.guilds.cache.values()) {
        if (!ids.has(guild.id) || warmed.has(guild) || guild.available === false) continue;
        if (await fetchOne(guild)) n++;
        if (pauseMs) await sleep(pauseMs);
      }
      return n;
    },
    /** При ready + периодично (хваща включване на настройката и паднало теглене). `others` → бранд ботовете. */
    start(client, others = () => []) {
      this.warmAll(client).catch(() => {});
      const timer = setInterval(() => { for (const c of [client, ...others()]) this.warmAll(c).catch(() => {}); }, RESCAN_MS);
      timer.unref?.();
      return timer;
    },
  };
}

// Общ екземпляр за главния бот и white-label клиентите.
export const memberCacheWarmer = createMemberCacheWarmer();
