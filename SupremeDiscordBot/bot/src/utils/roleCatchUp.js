// bot/src/utils/roleCatchUp.js
// 3.23.0 (docs/TEMP_ROLES_SPEC.md, ВР8) — наваксва пропуснатото, докато ботът не е слушал. Discord не повтаря
// събитията след рестарт, затова състоянието се чете наново: кой има запис за роля и какво е станало с него.
//
// Датата на влизане от Discord различава двата случая, които отвън изглеждат еднакво („ролята я няма“):
//   влязъл е СЛЕД даването ѝ  → напуснал е и се е върнал → ролята се връща;
//   влязъл е ПРЕДИ това       → махнали са му я на ръка   → записът се трие.
// Дневникът за одит казва кой е бил изгонен или баннат: на него не се връща нищо.
import api from "./api.js";
import { fetchPunishments } from "./serverEventLog.js";
import { memberCacheWarmer } from "./memberCacheWarm.js";
import { freshMember, needsRecheck, recheckTemporary } from "./tempRoles.js";
import { dropUnverified, restoreSaved, settle, settleNow } from "./stickyRoles.js";
import { brandPending, clientsFor } from "../services/guildScope.js";
import {
  __test as gaps, ALL, addJob, backendDown, cold, heldAt, horizon, jobs, keyOf, leaveHandled, listening, oweForget, owed, recheckMember, unread, watchGaps,
} from "./roleGaps.js";

const TICK_MS = 30_000;
// Провалите чакат 1, 2, 4… обхода: общо около два часа, после чак следващото влизане или нова връзка.
const MAX_TRIES = 9;
const PARALLEL = 3; // сървъри наведнъж: бавен сървър не държи другите
const OWED_PER_PASS = 50; // лимитът на бота е 600 заявки в минута за всичко, което прави
// Записът за изгонване излиза със закъснение и снимката може да е направена миг след него.
const AUDIT_LAG_MS = 60_000;

let timer = null;
let starting = null;
const busy = new Set(); // сървъри, чиято проверка върви: огромен сървър се проверява с минути

/** За главния бот, преди login: първият `GuildAvailable` идва още при свързването. */
export function startRoleCatchUp(client, opts) {
  watchGaps(client, opts);
  timer ||= setInterval(runRoleCatchUp, TICK_MS);
  timer.unref?.();
}

/** Един обход. Не хвърля. Следващият не чака сървърите на предишния, а само не ги започва втори път. */
export function runRoleCatchUp() {
  starting ||= takeWork()
    .finally(() => { starting = null; })
    .then(checkAll)
    .catch((err) => console.error(`[role-check] ${err?.message}`));
  return starting;
}

/** Чакащите записи и изтривания, после сървърите, чийто ред е дошъл. */
async function takeWork() {
  let due, ids;
  try {
    for (const item of [...owed.values()].slice(0, OWED_PER_PASS)) await settle(item.serverId, item.userId);
    due = takeDue();
    if (!due.length) return [];
    ids = new Set((await api.get("/bot/role-check/servers")).data.serverIds);
  } catch (err) {
    console.warn(`[role-check] бекендът не отговаря: ${err?.message}`);
    return []; // не е провал на сървърите: чакат следващия обход
  }
  for (const client of cold) memberCacheWarmer.warmAll(client).catch(() => {});
  cold.clear();
  for (const { serverId } of due) busy.add(serverId);
  return due.map((d) => ({ ...d, held: ids.has(d.serverId) }));
}

async function checkAll(due) {
  const worker = async () => {
    for (let d = due.shift(); d; d = due.shift()) {
      let stop = false;
      try { stop = await checkDue(d); } finally { busy.delete(d.serverId); }
      // Бекендът мълчи или ни спира: останалите чакат следващия обход.
      if (stop) for (const { serverId } of due.splice(0)) busy.delete(serverId);
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
}

/** Чии изчаквания свършиха. Дошла ли е проверката на целия сървър, тя поема и всички останали в него. */
function takeDue() {
  const due = [];
  for (const [serverId, users] of jobs) {
    if (busy.has(serverId)) continue;
    const ready = new Map();
    for (const [userId, state] of users) if (state.wait > 0) state.wait--; else ready.set(userId, state);
    if (ready.size) due.push({ serverId, taken: ready.has(ALL) ? new Map(users) : ready, mark: unread.get(serverId) });
  }
  return due;
}

/** true = бекендът мълчи или ни спира. */
async function checkDue({ serverId, taken, mark, held }) {
  if (unread.get(serverId) !== mark) return; // нова връзка, докато питахме бекенда: следващият обход
  const guild = clientsFor(serverId).map((c) => c.guilds?.cache?.get?.(serverId)).find(Boolean);
  if (held) {
    if (brandPending(serverId)) return; // двата бота могат различни неща: проверява се веднъж, с двата
    if (guild && (guild.available === false || !listening(guild))) return; // срив на Discord; връзката още не е готова
  }
  const users = jobs.get(serverId);
  for (const [userId, state] of taken) if (users?.get(userId) === state) users.delete(userId); // по-нова заявка остава
  if (!users?.size) jobs.delete(serverId);
  if (!held || !guild) { // няма какво да се връща или ботът вече не е там
    unread.delete(serverId);
    return;
  }
  const whole = taken.get(ALL);
  try {
    const failed = await checkServer(guild, whole ? null : new Set(taken.keys()), mark);
    for (const userId of failed) retryLater(serverId, userId, (taken.get(userId) ?? whole).tries + 1);
  } catch (err) {
    console.warn(`[role-check] ${serverId}: ${err?.message}`);
    // Докато не се знае кой е бил наказан, опитите нямат край, но са най-много веднъж на час.
    if (whole) retryLater(serverId, ALL, unread.has(serverId) ? Math.min(whole.tries + 1, MAX_TRIES - 1) : whole.tries + 1);
    else for (const [userId, { tries }] of taken) retryLater(serverId, userId, tries + 1);
    return backendDown(err);
  }
}

function retryLater(serverId, userId, tries) {
  if (tries < MAX_TRIES) addJob(serverId, userId, { tries, wait: 2 ** (tries - 1) - 1 });
  else console.error(`[role-check] ${serverId}/${userId}: ролите не бяха оправени след ${tries} опита`);
}

/** Кой има записи: [{ userId, rows: временните му роли, savedAt: кога е запазена снимката (мс) или null }]. */
async function peopleOf(serverId, only) {
  const [one] = only?.size === 1 ? only : [];
  const { data } = await api.get(`/bot/role-check/${serverId}${one ? `?userId=${one}` : ""}`);
  const people = new Map();
  const person = (userId) => people.get(userId) || people.set(userId, { userId, rows: [], savedAt: null }).get(userId);
  for (const { userId, ...row } of data.temp) if (!only || only.has(userId)) person(userId).rows.push(row);
  for (const { userId, capturedAt } of data.saved) if (!only || only.has(userId)) person(userId).savedAt = Date.parse(capturedAt);
  return [...people.values()];
}

/** Кога му е дадена. Ред, който бекендът още се опитва да върне, няма час на потвърждение. */
const givenAt = (row) => Date.parse(row.appliedAt ?? row.createdAt);
/** Оттогава насам трябва да е прочетен дневникът, за да се знае, че не е наказан. */
const knownAt = (serverId, userId, row) => Math.max(givenAt(row), heldAt(serverId, userId, row.roleId));

/**
 * Чете кой от тези хора е бил изгонен или баннат и отбелязва изтриването — и за човек, който в момента го няма.
 * Връща докога назад е прочетен дневникът. Хвърля, ако не е отговорил: не се гадае.
 */
async function notePunishments(guild, people) {
  if (!people.length) return 0;
  const since = people.reduce((min, p) => Math.min(min, p.savedAt ?? Infinity, ...p.rows.map(givenAt)), Infinity);
  const { last, readBackTo } = await fetchPunishments(guild, since - AUDIT_LAG_MS);
  for (const p of people) {
    const at = last.get(p.userId) || 0;
    const saved = p.savedAt !== null && p.savedAt - AUDIT_LAG_MS < at;
    const kept = p.rows.filter((r) => givenAt(r) >= at);
    if (saved || kept.length < p.rows.length) oweForget(guild.id, p.userId, { at, saved });
    if (saved) p.savedAt = null;
    p.rows = kept;
  }
  return readBackTo;
}

/** Хората и докъде е прочетен дневникът. Целият сървър (`only` = null) → влизанията вече не чакат. */
async function readPunishments(guild, only, mark) {
  const people = await peopleOf(guild.id, only);
  const readBackTo = await notePunishments(guild, people);
  if (!only) {
    if (readBackTo) horizon.set(guild.id, readBackTo); else horizon.delete(guild.id);
    if (unread.get(guild.id) === mark) unread.delete(guild.id); // нова връзка междувременно има нов знак
  }
  return { people, readBackTo };
}

/** Връща хората, при които нещо се провали. Хвърля, когато не може да се продължи. */
async function checkServer(guild, only, mark) {
  const { people, readBackTo } = await readPunishments(guild, only, mark);
  // Снимки на напуснали може да има хиляди: кой е вътре се вижда от списъка с членове, а не с по една заявка.
  const listed = !only && people.some((p) => p.savedAt) ? await memberCacheWarmer.ensure(guild) : null;
  const failed = [];
  for (const p of people) {
    try { await checkPerson(guild, p, { readBackTo, only, listed }); } catch (err) {
      if (backendDown(err)) throw err;
      console.warn(`[role-check] ${guild.id}/${p.userId}: ${err?.message}`);
      failed.push(p.userId);
    }
  }
  if (listed === false) throw new Error("списъкът с членове не дойде");
  return failed;
}

async function checkPerson(guild, { userId, rows, savedAt }, { readBackTo, only, listed }) {
  // 1. Първо напускането и изтриването: нищо не се връща на човек, чието наказание още се обработва или чака.
  await leaveHandled(guild.id, userId);
  if (owed.get(keyOf(guild.id, userId))?.forgetAt && !(await settle(guild.id, userId))) throw new Error("изтриването още чака");
  // Дневникът не е прочетен толкова назад → за по-старото не знаем и не го пипаме. Непотвърдените са на бекенда.
  const left = rows.filter((r) => r.appliedAt && knownAt(guild.id, userId, r) >= readBackTo);
  const saved = savedAt !== null && savedAt >= readBackTo;

  // 2. Каквото е пропуснато, се довършва само за човек, който е в сървъра.
  if (!left.length && (!saved || (!only && !listed))) return;
  const member = listed ? guild.members.cache.get(userId) : await freshMember(guild, userId);
  if (!member) return;
  if (needsRecheck(member, left)) await recheckTemporary(guild, userId, left);
  if (!saved || member.user.bot) return;
  const { given, pending } = await restoreSaved(member);
  if (given.length) await dropUnverified(member, given);
  if (pending) throw new Error("запазена роля още чака");
}

/**
 * Влизане: свършено ли е с наказанията на човека (ВР8.4)? Обикновено — без нито една заявка. След пропуснато —
 * дневникът се чете веднага, веднъж за всички, които влизат. false = още не се знае; ролите му чакат обхода.
 */
export async function punishmentsHandled(guild, userId) {
  try {
    const mark = unread.get(guild.id);
    if (mark) {
      if (brandPending(guild.id)) throw new Error("собственият бот още се свързва, а може само той да вижда дневника");
      // Провалът остава записан: дотогава обходът проверява влезлите наведнъж, а не всеки сам.
      await (mark.reading ||= readPunishments(guild, null, mark).then(() => {}));
    }
    const oldest = horizon.get(guild.id);
    const tooOld = oldest && (await peopleOf(guild.id, new Set([userId])))
      .some(({ rows, savedAt }) => (savedAt ?? Infinity) < oldest || rows.some((r) => knownAt(guild.id, userId, r) < oldest));
    if (!tooOld && (await settleNow(guild.id, userId))) return true;
  } catch (err) {
    console.warn(`[role-check] ${guild.id}/${userId}: ${err?.message}`);
  }
  recheckMember(guild.id, userId);
  return false;
}

/** Само за тестове. */
export const __test = { reset() { gaps.reset(); starting = null; busy.clear(); } };
