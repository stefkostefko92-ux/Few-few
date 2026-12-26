// bot/src/utils/selectReset.js
// Discord НЕ праща interaction, когато човек избере опцията, която менюто вече
// показва като избрана. Затова след „Open ticket“ същата опция не може да се
// избере пак, докато не се избере друга (собственикът, 15.12.2026).
//
// Поправката: след всеки избор съобщението се преизпраща със СЪЩИТЕ компоненти
// и менюто се връща към празния си вид („Select a ticket type…“). Това е
// отделна REST заявка, не отговор на interaction, затова не пречи на модала или
// на ephemeral отговора, които handler-ът вече е дал.

const inflight = new Set();

/**
 * @param {import("discord.js").MessageComponentInteraction} interaction
 * @returns {Promise<boolean>} true = менюто е нулирано; false = пропуснато или
 *   неуспешно (никога не хвърля — нулирането е удобство, не бизнес-ефект).
 */
export async function resetSelectMenu(interaction) {
  const msg = interaction?.message;
  if (!msg?.id || typeof msg.edit !== "function" || !msg.components) return false;
  // Едновременни избори на едно съобщение → една редакция: тя нулира менюто
  // за всички, а излишните заявки само ядат лимита на канала.
  if (inflight.has(msg.id)) return false;
  inflight.add(msg.id);
  try {
    await msg.edit({ components: msg.components });
    return true;
  } catch (err) {
    console.warn(`[selectReset] ${msg.id}: ${err?.message ?? err}`);
    return false;
  } finally {
    inflight.delete(msg.id);
  }
}
