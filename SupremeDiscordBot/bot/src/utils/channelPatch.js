// bot/src/utils/channelPatch.js
// 3.24.1 — редакция на канал без ново име не чака лимита за преименуване.
//
// Discord пуска малко преименувания на канал за кратко време. discord.js слага във всяка редакция на
// канал ключовете `name` и `topic` дори когато са undefined (GuildChannelManager.edit), а
// @discordjs/rest (hasSublimit) съди по НАЛИЧИЕТО на ключа и я реди зад чакащото преименуване. Така
// затварянето, повторното отваряне и /ticket move стояха минути, а в JSON празен ключ така или иначе
// не влиза — към Discord тръгва същата заявка, само че навреме.

const isPlainObject = (v) => v !== null && typeof v === "object" && Object.getPrototypeOf(v) === Object.prototype;

/** Маха празните (undefined) ключове от тялото на всяка PATCH заявка на клиента. */
export function sendOnlyChangedFields(client) {
  const patch = client.rest.patch.bind(client.rest);
  client.rest.patch = (route, options) => patch(route, isPlainObject(options?.body)
    ? { ...options, body: Object.fromEntries(Object.entries(options.body).filter(([, v]) => v !== undefined)) }
    : options);
  return client;
}

// discord.js чака лимита сам. Повече от това не чакаме: преименуването остава на опашка и Discord го
// прилага по-късно, а човекът научава веднага (ревю, 28.11.2026).
const RENAME_WAIT_MS = 8000;

/** @returns {Promise<{queued: boolean}>} queued — задържано от лимита. Хвърля при отказ на Discord. */
export async function renameChannel(channel, name, reason, waitMs = RENAME_WAIT_MS) {
  const done = channel.setName(name, reason).then(() => false);
  done.catch(() => {}); // ако остане на опашка и после падне — да не е необработен отказ
  let timer;
  const late = new Promise((res) => { timer = setTimeout(() => res(true), waitMs); timer.unref?.(); });
  return { queued: await Promise.race([done, late]).finally(() => clearTimeout(timer)) };
}
