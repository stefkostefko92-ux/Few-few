// bot/src/utils/stickyRoles.js
// „Лепкавите роли“ (v45, „пазач на роли“): запазване, връщане и изтриване при наказание. Един път за събитията и за
// проверката след пропуснато (roleCatchUp.js, 3.23.0).
import api from "./api.js";
import { isRoleSafeToSelfAssign } from "./reactionRoles.js";
import { brandPending, canManageRole, clientsFor } from "../services/guildScope.js";
import { forgetMember } from "./tempRoles.js";
import { backendDown, keyOf, noteHeld, oweForget, oweSaved, owed } from "./roleGaps.js";

const pathOf = (serverId, userId) => `/bot/member-roles/${serverId}/${userId}`;

/** Сървърът през всеки наш бот, който е в него; пръв е този, който видя човека. */
const viewsOf = (guild, client) => [...new Set([guild, ...clientsFor(guild.id, client).map((c) => c.guilds?.cache?.get?.(guild.id))])].filter(Boolean);

/**
 * Дава запазените роли и забравя снимката. `given` са ID-тата на дадените; `pending` — нещо чака нов опит, а кога,
 * решава този, който вика (ВР8.13). Никога не хвърля.
 *
 * Минава през същия гард като автоматичните роли, и то по по-силна причина: снимката е от миналото, а
 * междувременно ролята може да е получила опасни права или да е вдигната над бота. Връща се каквото е безопасно
 * СЕГА. Спряната не се помни повече (ВР8.10); падналата заради Discord чака следващата проверка.
 */
export async function restoreSaved(member) {
  const { guild, id: userId } = member;
  const given = [], waiting = [], refused = [];
  try {
    const { data } = await api.get(pathOf(guild.id, userId));
    const saved = Array.isArray(data?.roleIds) ? data.roleIds : [];
    if (!saved.length) return { given, pending: false };
    const views = viewsOf(guild, member.client);
    for (const roleId of saved) {
      if (member.roles.cache.has(roleId)) { given.push(roleId); continue; }
      const safe = views.filter((g) => isRoleSafeToSelfAssign(g.roles.cache.get(roleId), g.members.me));
      if (!safe.length) { refused.push(roleId); continue; }
      const view = safe.find((g) => canManageRole(g, roleId));
      if (!view) { waiting.push(roleId); continue; } // няма Manage Roles: сигурен отказ, а отказите се броят
      try {
        const target = view === guild ? member : await view.members.fetch({ user: userId, force: true });
        await target.roles.add(roleId, "Sticky roles — restored on rejoin");
        given.push(roleId);
      } catch (err) {
        waiting.push(roleId);
        console.warn(`[sticky-roles] ролята ${roleId} не беше върната на ${userId}: ${err?.message}`);
      }
    }
    // Собственият бот на сървъра още се свързва: той може да е над ролята (ВР8.11).
    if (refused.length && brandPending(guild.id)) waiting.push(...refused.splice(0));
    if (refused.length) {
      console.warn(`[sticky-roles] guild ${guild.id}: ${refused.length} роли не се връщат (изтрити, на интеграция, с опасни права или над бота)`);
    }
    // Само в снимката, която прочетохме: изгонен междувременно не бива да я получи наново, а новата от второ
    // напускане не бива да се изтрие.
    const { capturedAt } = data;
    if (!waiting.length) await api.delete(pathOf(guild.id, userId) + (capturedAt ? `?capturedAt=${capturedAt}` : ""));
    else if (waiting.length < saved.length) await api.post(pathOf(guild.id, userId), { roleIds: waiting, capturedAt });
    return { given, pending: waiting.length > 0 };
  } catch (err) {
    // И когато само изтриването е паднало: останалата снимка щеше да върне роля, махната по-късно на ръка.
    console.warn(`[sticky-roles] връщането за ${userId} пропадна: ${err?.message}`);
    return { given, pending: true };
  }
}

/**
 * Роли, които панелите за верификация махат от човек, който вече е верифициран
 * (държи ВСИЧКИ grantRoleIds на поне един панел). Fail-open: при недостъпен
 * бекенд не се пропуска нищо (автоматичните роли се дават както преди).
 */
export async function rolesRemovedByVerified(guildId, heldRoleIds) {
  const out = new Set();
  try {
    const { data } = await api.get(`/verification/bot/server/${guildId}/roles`);
    for (const p of Array.isArray(data?.panels) ? data.panels : []) {
      const grants = Array.isArray(p.grantRoleIds) ? p.grantRoleIds : [];
      if (!grants.length || !grants.every((r) => heldRoleIds.has(r))) continue;
      for (const r of Array.isArray(p.removeRoleIds) ? p.removeRoleIds : []) out.add(r);
    }
  } catch (err) {
    console.warn(`[autorole] ролите на верификацията за guild ${guildId} са недостъпни (${err?.message})`);
  }
  return out;
}

/**
 * Върнати СЛЕД влизането: междувременно той може да е получил автоматичната „Unverified“, която верификацията маха.
 * Заедно с върнатата „Verified“ достъпът зависи от каналите (З3). Бележи се само грешката: ролите вече са върнати.
 */
export async function dropUnverified(member, given) {
  const extra = [...(await rolesRemovedByVerified(member.guild.id, new Set([...member.roles.cache.keys(), ...given])))]
    .filter((id) => member.roles.cache.has(id) && !given.includes(id));
  for (const roleId of extra) {
    if (!canManageRole(member.guild, roleId)) continue;
    await member.roles.remove(roleId, "Verified role restored")
      .catch((err) => console.warn(`[sticky-roles] ролята ${roleId} не беше махната от ${member.id}: ${err?.message}`));
  }
}

// ─── Запис и изтриване ───────────────────────────────────────────────────────
// Първо се отбелязва какво трябва да стане, после се праща. Така по-новото винаги отменя по-старото, което още чака
// (бан след напускане, второ напускане), а несвършеното не се губи, когато бекендът мълчи.
const MAX_SETTLE_TRIES = 240; // около два часа: бекендът отговаря, но с грешка

async function send(key, item) {
  const { serverId, userId, forgetAt, forgetSaved, roleIds, leftAt } = item;
  try {
    if (forgetSaved) await api.delete(pathOf(serverId, userId));
    if (forgetAt) await forgetMember(serverId, userId, new Date(forgetAt).toISOString());
    if (roleIds) await api.post(pathOf(serverId, userId), { roleIds, leftAt: new Date(leftAt).toISOString() });
  } catch (err) {
    if (backendDown(err)) throw err;
    console.warn(`[sticky-roles] ${key}: ${err?.message}`);
    item.tries++;
    // 4xx е окончателен отговор: повторението няма да го смени.
    if (!(err?.response?.status < 500) && item.tries < MAX_SETTLE_TRIES) {
      if (owed.get(key) === item && owed.delete(key)) owed.set(key, item); // най-отзад: не държи останалите
      return false;
    }
  }
  if (owed.get(key) === item) owed.delete(key);
  return true;
}

/**
 * Праща чакащото за човека: първо изтриването, после записът. true = готово; false = остава за нов опит.
 * За един човек — една по една: иначе запис, който още пътува, надживява изтриването след бан.
 * Хвърля само когато бекендът мълчи или ни спира — тогава няма смисъл да се пита и за следващия.
 */
const sending = new Map();
export function settle(serverId, userId) {
  const key = keyOf(serverId, userId);
  const work = Promise.resolve(sending.get(key)).catch(() => {}).then(() => {
    const item = owed.get(key);
    return !item || send(key, item);
  });
  sending.set(key, work);
  const done = () => { if (sending.get(key) === work) sending.delete(key); };
  work.then(done, done);
  return work;
}

/** Веднага, ако може; иначе следващият обход (roleCatchUp.js). true = нищо не чака. Никога не хвърля. */
export async function settleNow(serverId, userId) {
  try { return await settle(serverId, userId); } catch (err) {
    console.warn(`[sticky-roles] ${serverId}:${userId} чака бекенда: ${err?.message}`);
    return false;
  }
}

/** Напуснал е сам: ролите се пазят за връщането му. */
export function saveRoles(serverId, userId, roleIds, leftAt) {
  noteHeld(serverId, userId, roleIds, leftAt);
  oweSaved(serverId, userId, roleIds, leftAt);
  return settleNow(serverId, userId);
}

/** Изгонен, баннат или отбанен: нито запазените, нито временните роли се връщат. */
export function forgetRoles(serverId, userId) {
  oweForget(serverId, userId);
  return settleNow(serverId, userId);
}
