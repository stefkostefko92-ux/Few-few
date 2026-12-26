// bot/src/events/guildDelete.js
import api from "../utils/api.js";
import { anotherBotIn, brandPending } from "../services/guildScope.js";
import { decideLeaveLater } from "../services/clientManager.js";

export default {
  name: "guildDelete",
  once: false,
  async execute(guild) {
    // Гардът беше ОБЪРНАТ наопаки. Коментарът твърдеше „прескачаме при срив на
    // Discord", но discord.js изобщо НЕ емитва guildDelete при срив: при
    // data.unavailable маркира guild.available = false, емитва guildUnavailable
    // и се връща (node_modules/discord.js/src/client/actions/GuildDelete.js:12-26).
    //
    // Значи проверката не пазеше от нищо, а внасяше тих пропуск: ако ботът бъде
    // премахнат ДОКАТО guild-ът е маркиран като недостъпен, реалното премахване
    // се прескачаше — botRemovedAt никога не се записваше, сървърът оставаше
    // „активен" в таблото завинаги и (след v38) никога не се изчистваше.
    // (Разбивача, 07.08.2026)

    console.log(`📤 Left guild: ${guild.name} (${guild.id})`);

    // Д12 (3.19.0): сървърът е „напуснат“ чак когато ги няма И главният, И бранд ботът. Преди
    // собственик, който махне главния, за да остане само със своя, губеше и двата: бранд ботът се
    // гасеше, сървърът изчезваше от таблото и тръгваше срокът за изтриване на данните му.
    if (anotherBotIn(guild.id, guild.client)) {
      if (brandPending(guild.id)) decideLeaveLater(guild.id);
      console.log(`[guildDelete] ${guild.id}: другият ни бот остава в сървъра`);
      return;
    }
    // Бранд ботът НЕ се гаси тук: дали да върви, решава платеното право (reconcileCustomClients).
    // Угасен, той не би видял новата покана до следващата метла (6 ч).
    try {
      await api.delete(`/bot/server/${guild.id}`);
    } catch (err) {
      console.error("Failed to log bot removal:", err.message);
    }
  },
};
