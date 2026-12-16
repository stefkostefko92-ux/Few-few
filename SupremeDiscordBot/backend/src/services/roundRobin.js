// backend/src/services/roundRobin.js
// Round-Robin ticket assignment.
//
// Р5 (3.17.0): разпределя се по ИЗРИЧЕН списък с хора от екипа (`roundRobinStaffIds`,
// до 25 ID-та, избрани в таблото). Преди ботът теглеше ЦЕЛИЯ списък с членове на сървъра
// (`List Guild Members`, до 10 страници по 1000) и филтрираше по роля — това иска
// привилегирования GUILD_MEMBERS intent и мести данни за хиляди хора заради един тикет.
// Сега: за всеки кандидат по ред една справка `Get Guild Member` (още ли е в сървъра, бот
// ли е) — данни само за изброените хора от екипа.
//
// Празен списък → никой не се назначава (таблото го казва). `roundRobinRoleId` остава в
// схемата до махането на колоната (expand/contract), но тук не се чете.

import { prisma } from "../lib/prisma.js";
import { getServerTier } from "../lib/premium.js";
import { discordRequest } from "../lib/discordRest.js";

// Колко души най-много се проверяват за един тикет. Напуснал човек в списъка струва една
// заявка; таванът пази пътя за създаване на тикет от верига справки, когато списъкът е стар.
const MAX_CHECKS = 5;
// Общ бюджет за всички справки (ревю на Кодаджията, 16.12.2026). Ботът чака отговора на
// POST /bot/ticket/create най-много 10 s (bot/src/utils/api.js); без бюджет 5 справки по 5 s
// (плюс повторенията при 429 в discordRequest) го надхвърлят и остава тикет без канал.
const BUDGET_MS = 4000;
const MIN_TIMEOUT_MS = 500;

/** Обещанието или `false`, ако не стигне за `ms` — без да оставя висящ таймер. */
function withDeadline(promise, ms) {
  let timer;
  const late = new Promise((resolve) => { timer = setTimeout(() => resolve(false), ms); });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * Pick the next assignee for a ticket using round-robin over the explicit staff list.
 * Updates roundRobinIndex atomically to handle concurrent tickets correctly.
 *
 * @param {string} serverId
 * @param {string} botToken - Discord bot token (Get Guild Member)
 * @returns {Promise<string|null>} - Discord user ID of the assignee, or null
 */
export async function pickNextAssignee(serverId, botToken) {
  try {
    const server = await prisma.server.findUnique({
      where: { id: serverId },
      select: { roundRobinEnabled: true, roundRobinStaffIds: true, roundRobinIndex: true },
    });
    const staff = Array.isArray(server?.roundRobinStaffIds) ? server.roundRobinStaffIds : [];
    if (!server?.roundRobinEnabled || !staff.length) return null;
    // Ефективен tier (собствен план + trial + agency) — суровият isPremium
    // изпуска agency-покрити сървъри.
    const { isPremium } = await getServerTier(serverId);
    if (!isPremium) return null;

    // Atomically advance the counter at the DB level. A read-then-write here
    // would race: two concurrent tickets could read the same index and get
    // assigned to the same person. `increment` is a single atomic SQL UPDATE,
    // so each concurrent call receives a distinct sequential value.
    const updated = await prisma.server.update({
      where: { id: serverId },
      data: { roundRobinIndex: { increment: 1 } },
      select: { roundRobinIndex: true },
    });
    const n = staff.length;
    const start = ((updated.roundRobinIndex - 1) % n + n) % n;

    const deadline = Date.now() + BUDGET_MS;
    for (let k = 0; k < Math.min(n, MAX_CHECKS); k++) {
      const left = deadline - Date.now();
      if (left <= 0) break; // бюджетът свърши — тикетът остава неназначен
      const userId = staff[(start + k) % n];
      if (await withDeadline(isAssignable(serverId, userId, botToken, Math.max(MIN_TIMEOUT_MS, left)), left)) {
        // KD3 (финално ревю, 16.12.2026): прескочихме k души → броячът отива след избрания.
        // Иначе следващият тикет почваше пак от прескочения и същият човек поемаше двоен
        // дял, докато напусналият стои в списъка. Условно (KB2): само ако никой друг тикет не е
        // взел индекс, докато чакахме Discord — иначе +k падаше върху чуждия индекс и прескачаше
        // жив човек. При съвпадение с друг тикет корекцията просто отпада (поведението отпреди KD3).
        if (k > 0) {
          await prisma.server.updateMany({
            where: { id: serverId, roundRobinIndex: updated.roundRobinIndex },
            data: { roundRobinIndex: { increment: k } },
          }).catch(() => {});
        }
        return userId;
      }
    }
    return null;
  } catch (err) {
    console.error("[Round-Robin] Error picking assignee:", err.message);
    return null;
  }
}

/** Още ли е в сървъра и човек ли е (не бот). Една заявка Get Guild Member. */
async function isAssignable(guildId, userId, botToken, timeoutMs) {
  try {
    const res = await discordRequest({
      method: "get",
      url: `https://discord.com/api/v10/guilds/${guildId}/members/${userId}`,
      headers: { Authorization: `Bot ${botToken}` },
      timeout: Math.min(5000, timeoutMs),
    });
    return Boolean(res?.data?.user && !res.data.user.bot);
  } catch (err) {
    // 404 = напуснал сървъра (очаквано, прескачаме). Друго — логваме без данни за човека.
    if (err?.response?.status !== 404) {
      console.warn(`[Round-Robin] Get Guild Member failed (${err?.response?.status ?? err?.message}) — skipping`);
    }
    return false;
  }
}
