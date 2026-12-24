// bot/src/utils/giveawayMembers.js
// А4: кои от подадените участници още са в сървъра (за тегленето на победители).
//
// GDPR/Discord: НЕ теглим списъка с членове. Питаме за всеки участник ПООТДЕЛНО —
// `guild.members.fetch(id)` е REST „Get Guild Member“ (или кешът, ако членът вече е там).
// 3.15.2 (преглед на привилегированите intents): преди един масив отиваше с една гейтуейна
// заявка (Request Guild Members, opcode 8). Сега кодът прави само това, което декларираме:
// справка по един id, нищо масово. Таван 100 id-та на повикване (бекендът праща по 50).
const SNOWFLAKE = /^\d{17,20}$/;
export const MEMBERS_CHECK_MAX = 100;
/** Колко справки летят едновременно — discord.js сам чака лимитите на маршрута. */
export const LOOKUP_CONCURRENCY = 5;
/** Бекендът чака бота 10 s (services/botNotifier.js) — отговаряме преди това. */
export const LOOKUP_DEADLINE_MS = 8000;
// Unknown Member / Unknown User = човекът не е в сървъра (или акаунтът го няма) — не е срив.
const NOT_A_MEMBER = new Set([10007, 10013]);

/**
 * Резултатът е ЧАСТИЧЕН (Кодаджията, 16.12.2026): една бавна или неуспешна справка не
 * изхвърля останалите. `present` — потвърдено в сървъра; `unknown` — Discord не отговори
 * (грешка различна от 10007/10013, или срокът изтече преди справката). Потвърдено
 * напусналите не са в нито един списък. Бекендът пуска без проверка само `unknown`.
 *
 * @param {import('discord.js').Guild} guild
 * @param {unknown[]} userIds
 * @param {{ deadlineMs?: number }} [opts]
 * @returns {Promise<{ present: string[], unknown: string[] }>}
 */
export async function presentMembers(guild, userIds, { deadlineMs = LOOKUP_DEADLINE_MS } = {}) {
  const ids = [...new Set((Array.isArray(userIds) ? userIds : []).filter((x) => typeof x === "string" && SNOWFLAKE.test(x)))]
    .slice(0, MEMBERS_CHECK_MAX);
  if (!ids.length) return { present: [], unknown: [] };

  const state = new Map(); // id → "present" | "absent" | "unknown"
  let stopped = false;
  let next = 0;
  const worker = async () => {
    while (!stopped && next < ids.length) {
      const id = ids[next++];
      try {
        await guild.members.fetch(id); // един член по id, никога масив
        if (!stopped) state.set(id, "present");
      } catch (err) {
        if (!stopped) state.set(id, NOT_A_MEMBER.has(err?.code) ? "absent" : "unknown"); // мрежа, 5xx, 429… → „не знам“
      }
    }
  };

  let timer;
  const timeout = new Promise((resolve) => { timer = setTimeout(resolve, deadlineMs); timer.unref?.(); });
  await Promise.race([Promise.all(Array.from({ length: Math.min(LOOKUP_CONCURRENCY, ids.length) }, worker)), timeout]);
  clearTimeout(timer);
  stopped = true; // след срока: никакви нови справки, късните отговори не пипат резултата
  return {
    present: ids.filter((id) => state.get(id) === "present"),
    unknown: ids.filter((id) => !state.has(id) || state.get(id) === "unknown"),
  };
}
