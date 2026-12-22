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
//
// 3.17.1 — white-label: справката вървеше винаги с токена на ГЛАВНИЯ бот. На сървър, където е
// само ботът на клиента, Discord отговаря „Unknown guild“/„Missing access“ за всеки човек →
// всички се прескачаха и тикетите оставаха неназначени, без грешка. Сега: активен white-label
// (тарифа + запазен токен + не е спрян) → първо ботът на клиента, после главният.

import { prisma } from "../lib/prisma.js";
import { getServerTier } from "../lib/premium.js";
import { discordRequest } from "../lib/discordRest.js";
import { decrypt } from "../lib/crypto.js";

// Discord, JSON Error Codes (официалната документация, проверено 16.12.2026):
//   10007 „Unknown member“ — човекът не е в сървъра (прескачаме го, без втори бот);
//   10004 „Unknown guild“, 403 (50001 „Missing access“), 401 — ТОЗИ бот не вижда сървъра →
//   следващият бот, а този не се пита повече за тикета.
// Друго (изтекло време, 5xx, 429 след повторенията) не казва нищо за бота → следващият бот
// само за този човек; при един бот — прескачане на човека, както преди 3.17.1.
const UNKNOWN_MEMBER = 10007;
const UNKNOWN_GUILD = 10004;
const botCannotSee = (status, code) => status === 401 || status === 403 || (status === 404 && code === UNKNOWN_GUILD);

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
 * @param {{ supportRoleIds?: string[] }} [opts] - К10 (3.18.0): поддръжни роли на панела или
 *   формата. Зададени → получава тикет само член с поне една от тях; празни/липсващи → както преди.
 * @returns {Promise<string|null>} - Discord user ID of the assignee, or null
 */
export async function pickNextAssignee(serverId, botToken, opts = {}) {
  try {
    // К10.1: само непразни низове; точно съвпадение по ID (не по префикс).
    const rawRoles = Array.isArray(opts?.supportRoleIds) ? opts.supportRoleIds : [];
    const supportRoleIds = rawRoles.filter((r) => typeof r === "string" && r.length > 0);
    const server = await prisma.server.findUnique({
      where: { id: serverId },
      select: {
        roundRobinEnabled: true, roundRobinStaffIds: true, roundRobinIndex: true,
        customBotToken: true, customBotPausedAt: true,
      },
    });
    const staff = Array.isArray(server?.roundRobinStaffIds) ? server.roundRobinStaffIds : [];
    if (!server?.roundRobinEnabled || !staff.length) return null;
    // Ефективен tier (собствен план + trial + грант) — суровият isPremium
    // може да изостане за сървър с активен грант.
    const { isPremium, hasWhiteLabel } = await getServerTier(serverId);
    if (!isPremium) return null;
    const bots = lookupBots(server, hasWhiteLabel, botToken);
    if (!bots.length) return null; // няма с какво да проверим → без справки и без местене на брояча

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
    const blind = new Set(); // ботове, които не виждат сървъра — не ги питаме пак за този тикет
    for (let k = 0; k < Math.min(n, MAX_CHECKS); k++) {
      const left = deadline - Date.now();
      if (left <= 0) break; // бюджетът свърши — тикетът остава неназначен
      const userId = staff[(start + k) % n];
      if (await withDeadline(isAssignable(serverId, userId, bots, blind, deadline, supportRoleIds), left)) {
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

/**
 * С кои ботове се прави справката, по ред: ботът на клиента (само при активен white-label —
 * тарифа, запазен токен, не е спрян от админ конзолата), после главният. Същото условие като
 * `GET /api/bot/server/:id/token`, което вдига white-label клиента в бота.
 */
function lookupBots(server, hasWhiteLabel, mainToken) {
  const bots = [];
  if (hasWhiteLabel && server.customBotToken && !server.customBotPausedAt) {
    try {
      const token = decrypt(server.customBotToken);
      if (token) bots.push({ token, label: "white-label" });
    } catch {
      // Без токена и без шифротекста в лога — само че проверката минава към главния бот.
      console.warn("[Round-Robin] white-label токенът не се дешифрира — проверката върви с главния бот");
    }
  }
  if (mainToken && !bots.some((b) => b.token === mainToken)) bots.push({ token: mainToken, label: "главен" });
  return bots;
}

/**
 * Още ли е в сървъра и човек ли е (не бот). Една заявка Get Guild Member на бот; следващият
 * бот се пита само ако този не е отговорил (`blind` пази ботовете, които не виждат сървъра,
 * за целия тикет). `deadline` е общият бюджет на тикета: резервната справка получава само
 * остатъка и не тръгва, ако той е под MIN_TIMEOUT_MS (RR3171-1 — `withDeadline` не отменя
 * започнатото, затова иначе тя висеше след срока, когато никой не я чака).
 */
async function isAssignable(guildId, userId, bots, blind, deadline, supportRoleIds = []) {
  let asked = false;
  for (let i = 0; i < bots.length; i++) {
    if (blind.has(i)) continue;
    const remaining = deadline - Date.now();
    if (asked && remaining < MIN_TIMEOUT_MS) return false;
    asked = true;
    try {
      const res = await discordRequest({
        method: "get",
        url: `https://discord.com/api/v10/guilds/${guildId}/members/${userId}`,
        headers: { Authorization: `Bot ${bots[i].token}` },
        timeout: Math.min(5000, Math.max(MIN_TIMEOUT_MS, remaining)),
      });
      if (!res?.data?.user || res.data.user.bot) return false;
      if (!supportRoleIds.length) return true;
      // К10.2: без `roles` в отговора няма доказателство за роля → прескачаме (затворено при съмнение).
      const roles = res.data.roles;
      return Array.isArray(roles) && roles.some((r) => supportRoleIds.includes(String(r)));
    } catch (err) {
      const status = err?.response?.status;
      const code = err?.response?.data?.code;
      // „Unknown member“ = напуснал сървъра (очаквано, прескачаме човека, без втори бот).
      if (status === 404 && code === UNKNOWN_MEMBER) return false;
      if (botCannotSee(status, code)) blind.add(i);
      // Логваме без токена и без данни за човека. 404 без код мълчи, както преди 3.17.1.
      if (!(status === 404 && code === undefined)) {
        console.warn(`[Round-Robin] Get Guild Member с ${bots[i].label} бот не мина (${status ?? err?.message}${code ? `/${code}` : ""})`);
      }
    }
  }
  return false;
}
