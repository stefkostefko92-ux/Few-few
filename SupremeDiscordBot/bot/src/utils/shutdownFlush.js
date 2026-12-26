// bot/src/utils/shutdownFlush.js
// Изпразва буферирания XP преди спиране (до ~30 s натрупани точки иначе се губят при
// всеки рестарт/деплой), но с таймаут — зависнал backend не бива да блокира спирането.

/**
 * @param {(client: object) => Promise<unknown>} flush - обикновено flushXp от utils/game.js
 * @param {object} client
 * @param {number} [timeoutMs]
 * @returns {Promise<"done"|"timeout"|"error">}
 */
export async function flushWithTimeout(flush, client, timeoutMs = 5000) {
  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(() => resolve("timeout"), timeoutMs); });
  try {
    return await Promise.race([Promise.resolve(flush(client)).then(() => "done"), timeout]);
  } catch (err) {
    console.warn(`[shutdown] XP flush се провали: ${err?.message}`);
    return "error";
  } finally {
    clearTimeout(timer);
  }
}
