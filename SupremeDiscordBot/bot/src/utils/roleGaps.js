// bot/src/utils/roleGaps.js
// 3.23.0 (docs/TEMP_ROLES_SPEC.md, ВР8) — бележникът на пропуснатото: къде и при кого ролите трябва да се
// проверят и какво още не знае бекендът. Само памет, без заявки; работата е в roleCatchUp.js и stickyRoles.js.
//
// Отделен файл е, защото в него пишат и събитията, и двата вида ботове: иначе clientManager.js, guildScope.js и
// проверката щяха да се внасят взаимно в кръг.
import { Events, Status } from "discord.js";
import { memberCacheWarmer } from "./memberCacheWarm.js";

const MAX_USERS = 500; // повече хора в един сървър → проверява се целият
const MAX_OWED = 5000; // дълъг срив на бекенда не бива да пълни паметта
const MAX_HELD = 5000;

/** Целият сървър, а не отделен човек. */
export const ALL = "*";
/** serverId → Map(човек или ALL → { tries, wait }). Опитите са на човек: чужд случай не ги нулира (ВР8.13). */
export const jobs = new Map();
/** serverId → знак на връзката, при която са се загубили събития: пропуснатите наказания още не са прочетени. */
export const unread = new Map();
/** serverId → докога назад стигна дневникът, ако е по-дълъг, отколкото четем. За по-стар запис не се знае. */
export const horizon = new Map();
/** "сървър:човек" → { roleIds, at }: излязъл е сам пред очите ни, с тези роли. Само за сървър с `horizon`. */
const held = new Map();
export function noteHeld(serverId, userId, roleIds, at) {
  if (!horizon.has(serverId)) return;
  held.delete(keyOf(serverId, userId));
  if (held.size >= MAX_HELD) held.delete(held.keys().next().value);
  held.set(keyOf(serverId, userId), { roleIds, at });
}
/** Кога сме видели ролята при него за последно; 0 = не сме. Наказан преди това нямаше да я носи. */
export function heldAt(serverId, userId, roleId) {
  const seen = held.get(keyOf(serverId, userId));
  return seen?.roleIds.includes(roleId) ? seen.at : 0;
}
/** "сървър:човек" → какво да се запише или изтрие в бекенда (stickyRoles.js, settle). */
export const owed = new Map();
/** Клиентите, на които Discord е изчистил списъка с членове, докато вървят. */
export const cold = new Set();

export const keyOf = (serverId, userId) => `${serverId}:${userId}`;

export function addJob(serverId, userId, state = { tries: 0, wait: 0 }) {
  if (!jobs.has(serverId)) jobs.set(serverId, new Map());
  const users = jobs.get(serverId);
  const key = users.size < MAX_USERS || users.has(userId) ? userId : ALL;
  // Новото събитие започва отначало; провал на стар опит не бави по-ново събитие за същия човек.
  if (!(users.get(key)?.tries <= state.tries)) users.set(key, state);
}
export const recheckMember = (serverId, userId) => addJob(serverId, userId);
/** Загубени са събития: проверяват се всички, а дотогава не се знае кой е бил наказан. */
export function recheckServer(serverId) {
  unread.set(serverId, {});
  addJob(serverId, ALL);
}

/** Бекендът мълчи или ни спира (429): следващите заявки ще свършат по същия начин. */
export const backendDown = (err) => err?.response?.status === 429 || (!!err?.isAxiosError && !err.response);

function owe(serverId, userId, change) {
  const key = keyOf(serverId, userId);
  const old = owed.get(key);
  owed.delete(key); // най-новото отива най-отзад
  if (owed.size >= MAX_OWED) owed.delete(oldestOwed());
  owed.set(key, { serverId, userId, forgetAt: 0, forgetSaved: false, roleIds: null, leftAt: 0, ...old, ...change(old), tries: 0 });
}
/** Препълни ли се, първо се жертва запис на роли: забравено наказание е по-лошо. */
function oldestOwed() {
  for (const [key, item] of owed) if (!item.forgetAt) return key;
  return owed.keys().next().value;
}
/** Напуснал е в `leftAt` с тези роли. */
// Старите роли още не са записани, значи и не са върнати: пазят се заедно с новите. Часът остава първият — иначе
// роля, чийто срок е изтекъл между двете напускания, би останала завинаги.
export const oweSaved = (serverId, userId, roleIds, leftAt = Date.now()) => owe(serverId, userId, (old) => (
  old?.roleIds ? { roleIds: [...new Set([...old.roleIds, ...roleIds])] } : { roleIds, leftAt }));
/** Наказан е в `at`: временните му роли отпреди това си отиват, а с `saved` — и снимката. Чакащ запис отпреди това — също. */
export const oweForget = (serverId, userId, { at = Date.now(), saved = true } = {}) => owe(serverId, userId, (old) => ({
  forgetAt: Math.max(at, old?.forgetAt ?? 0), forgetSaved: saved || !!old?.forgetSaved, ...(old?.leftAt <= at && { roleIds: null }),
}));

/** Не се знае още дали не е наказан: пропуснато събитие, чакащо изтриване или напускане, което тъкмо се обработва (ВР8.4). */
export const mustWait = (serverId, userId) => unread.has(serverId) || leaving.has(keyOf(serverId, userId))
  || !!owed.get(keyOf(serverId, userId))?.forgetAt;
/** Докато връзката не е готова, discord.js не съобщава за влизания и напускания: пропуснатото още расте. */
export const listening = (guild) => (guild.shard?.status ?? Status.Ready) === Status.Ready;

// Напускането чака одитния дневник около секунда. Влязъл пак в това време, човекът си връщаше временната роля,
// а после изгонването триеше записа ѝ → роля без срок.
const leaving = new Map();
export function trackLeave(serverId, userId, work) {
  const key = keyOf(serverId, userId);
  const all = Promise.allSettled([leaving.get(key), work]).then(() => { if (leaving.get(key) === all) leaving.delete(key); });
  leaving.set(key, all);
  return work;
}
export const leaveHandled = (serverId, userId) => leaving.get(keyOf(serverId, userId));

/**
 * `GuildAvailable` идва при старт, при нова връзка без продължение и след срив на Discord — точно когато събития
 * са се загубили и discord.js е изчистил членовете на сървъра. При продължена връзка (Resume) не идва.
 */
export function watchGaps(client, { serverId = null } = {}) {
  client.on(Events.GuildAvailable, (guild) => {
    if (serverId && guild.id !== serverId) return; // бранд ботът работи само за своя сървър
    memberCacheWarmer.forget(guild);
    if (client.isReady?.()) cold.add(client); // при старт списъкът така или иначе се тегли
    recheckServer(guild.id);
  });
}

/** Само за тестове. */
export const __test = { reset() { for (const m of [jobs, unread, horizon, held, owed, cold, leaving]) m.clear(); } };
