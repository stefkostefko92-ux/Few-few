// bot/src/utils/tempRoles.js
// 3.20.0 — временни роли (/tr, /trleft, таблото). Критерии: docs/TEMP_ROLES_SPEC.md.
//
// Ботът решава ДАЛИ (само той вижда правата и йерархията на живо), бекендът пази срока. Редът при даване:
// запис → роля → потвърждение. Прекъсне ли нещо по средата, остава запис без роля (безвреден, пада сам),
// никога роля без срок.
import { PermissionFlagsBits } from "discord.js";
import api from "./api.js";
import { roleAssignabilityReason } from "./reactionRoles.js";
import { guildsFor, canManageRole, brandPending, connectingError, BOT_CONNECTING } from "../services/guildScope.js";
import { leaveHandled, listening, mustWait, recheckMember } from "./roleGaps.js";
import { t } from "../i18n/index.js";

/** Всички причини за отказ. Текстът е в i18n: `tr.err.<КОД>` тук и `temp.err.<КОД>` в таблото. */
export const TEMP_ROLE_CODES = [
  "NO_PERMISSION", "ACTOR_NOT_MEMBER", "ROLE_MISSING", "ROLE_EVERYONE", "ROLE_MANAGED", "ROLE_DANGEROUS",
  "ROLE_ABOVE_BOT", "ROLE_ABOVE_YOU", "BOT_NO_PERMISSION", "BOT_NOT_IN_SERVER", "BOT_CONNECTING",
  "MEMBER_MISSING", "TEMP_ROLE_LIMIT", "CONFLICT", "UNAVAILABLE",
];
const ASSIGN_REASONS = { managed: "ROLE_MANAGED", dangerous: "ROLE_DANGEROUS", above_bot: "ROLE_ABOVE_BOT" };
// Окончателни откази на Discord; всичко друго (таймаут, 5xx) е неясно.
const DISCORD_REFUSALS = { 50013: "BOT_NO_PERMISSION", 10007: "MEMBER_MISSING", 10013: "MEMBER_MISSING", 10011: "ROLE_MISSING" };
const GONE = new Set([10007, 10013]); // Unknown Member / Unknown User

const refuse = (code) => ({ ok: false, code });
function codeOf(err) {
  if (err?.code === BOT_CONNECTING) return "BOT_CONNECTING";
  const own = err?.response?.data?.code;
  return TEMP_ROLE_CODES.includes(own) ? own : DISCORD_REFUSALS[err?.code] || "UNAVAILABLE";
}
/** Нито една от функциите долу не хвърля: командата и таблото получават код. */
const safely = (fn) => async (...args) => {
  try { return await fn(...args); } catch (err) {
    const code = codeOf(err);
    if (code === "UNAVAILABLE") console.warn(`[temp-roles] ${err?.code ?? "?"} ${err?.message ?? err}`);
    return refuse(code);
  }
};

/** Сървърът през наш бот, който може да пипа ролята; ако никой не може — през първия, за да се каже защо. */
async function guildAndRole(client, serverId, roleId) {
  const guilds = await guildsFor(serverId, client, { strict: true });
  const able = guilds.find((g) => canManageRole(g, roleId));
  // Главният не може, а собственият бот на сървъра още се свързва → „премести ролята ми“ би бил грешен съвет.
  if (!able && guilds.length && brandPending(serverId)) throw connectingError();
  const guild = able || guilds[0] || null;
  if (!guild) return { guild: null, role: null };
  const role = guild.roles.cache.get(roleId)
    || await guild.roles.fetch(roleId).catch((err) => { if (err?.code === 10011) return null; throw err; });
  return { guild, role: role || null };
}

/** Членът направо от Discord — отнето право или напуснал човек важат веднага. null = не е в сървъра. */
export const freshMember = (guild, userId) => guild.members.fetch({ user: userId, force: true })
  .catch((err) => { if (GONE.has(err?.code)) return null; throw err; });

/** Право да раздава роли на ниво СЪРВЪР: в канал същият бит значи „Manage Permissions“. */
function canManageRoles(guild, actor) {
  if (actor.id === guild.ownerId) return true;
  if (actor.permissions.has(PermissionFlagsBits.Administrator)) return true;
  return actor.permissions.has(PermissionFlagsBits.ManageRoles) && !actor.isCommunicationDisabled?.();
}
const outranks = (guild, actor, role) => actor.id === guild.ownerId || role.comparePositionTo(actor.roles.highest) < 0;

/** Може ли `actor` да даде ролята през бота? null = да. */
export function tempRoleBlocker({ guild, actor, role }) {
  if (!canManageRoles(guild, actor)) return "NO_PERMISSION";
  if (!role) return "ROLE_MISSING";
  if (role.id === guild.id) return "ROLE_EVERYONE";
  const me = guild.members.me;
  if (!me?.permissions?.has(PermissionFlagsBits.ManageRoles)) return "BOT_NO_PERMISSION";
  const reason = roleAssignabilityReason(role, me);
  if (reason) return ASSIGN_REASONS[reason];
  return outranks(guild, actor, role) ? null : "ROLE_ABOVE_YOU";
}

/** Единственото място тук, което дава роля. Връща причината, ако гардът я спре. */
async function giveRole(guild, member, role, reason) {
  const blocked = roleAssignabilityReason(role, guild.members.me);
  if (blocked) return ASSIGN_REASONS[blocked];
  // Сигурен отказ; Discord брои отказите (3.23.0, ВР8.13).
  if (!guild.members.me?.permissions?.has(PermissionFlagsBits.ManageRoles)) return "BOT_NO_PERMISSION";
  await member.roles.add(role, reason);
  // Ролята е пак дадена → следващото махане на ръка е истинско. Чак СЛЕД даването и само ако наше махане не върви.
  const key = keyOf(guild.id, member.id, role.id);
  if (!removing.has(key)) ownRemovals.delete(key);
  return null;
}

/**
 * Потвърждава дадената роля. false = записът вече го няма. Бекендът може да се рестартира точно сега, затова се
 * пробва още два пъти; и тогава ролята остава, а бекендът брои реда за даден след 5 минути (lib/tempRoles.js).
 */
async function confirmGrant(serverId, id, body) {
  for (const wait of [1_000, 3_000, null]) {
    try {
      await api.post(`/bot/temp-roles/${serverId}/${id}/applied`, body);
      return true;
    } catch (err) {
      if (err?.response?.status === 404) return false;
      if (wait === null) console.warn(`[temp-roles] записът ${id} не беше потвърден: ${err?.message}`);
      else await new Promise((done) => { setTimeout(done, wait); });
    }
  }
  return true;
}

// ─── Даване и смяна на срока ─────────────────────────────────────────────────
export const grantTempRole = safely(async (client, { serverId, actorId, userId, roleId, hours, via }) => {
  const { guild, role } = await guildAndRole(client, serverId, roleId);
  if (!guild) return refuse("BOT_NOT_IN_SERVER");
  const actor = await freshMember(guild, actorId);
  if (!actor) return refuse("ACTOR_NOT_MEMBER");
  const blocker = tempRoleBlocker({ guild, actor, role });
  if (blocker) return refuse(blocker);
  await leaveHandled(serverId, userId); // току-що изгонен и върнал се: новият запис не бива да се изтрие с изгонването
  const member = await freshMember(guild, userId);
  if (!member) return refuse("MEMBER_MISSING");
  const had = member.roles.cache.has(roleId);

  const { data: saved } = await api.put(`/bot/temp-roles/${serverId}`, { userId, roleId, hours, grantedById: actorId });
  watch(serverId, userId);
  const extended = !saved.created;
  const undo = async (code) => {
    await api.post(`/bot/temp-roles/${serverId}/${saved.id}/rollback`, { previous: saved.previous, expiresAt: saved.expiresAt })
      .catch((err) => console.warn(`[temp-roles] записът ${saved.id} не беше върнат: ${err?.message}`));
    return refuse(code);
  };
  try {
    // Дава се и ако човекът я има: махане, което тъкмо върви, не бива да го остави без роля (ВР1.5).
    const blocked = await giveRole(guild, member, role, `Temporary role for ${hours} h, given by ${actor.user.username} (${actorId})`);
    if (blocked) return undo(blocked);
  } catch (err) {
    if (DISCORD_REFUSALS[err?.code]) return undo(DISCORD_REFUSALS[err.code]);
    // Неясен провал: Discord може вече да е дал ролята. Не можем ли да проверим, срокът ОСТАВА — по-добре
    // запис без роля, отколкото роля без срок.
    const now = await freshMember(guild, userId).catch(() => undefined);
    // Имал я е завинаги → ролята и така е у него; записаният срок само би му я отнел.
    if (now === undefined) return had && !extended ? undo("UNAVAILABLE") : refuse("UNAVAILABLE");
    if (!now?.roles.cache.has(roleId)) return undo("UNAVAILABLE");
  }
  if (!(await confirmGrant(serverId, saved.id, { hours, via, extended, expiresAt: saved.expiresAt }))) {
    // Някой е махнал записа, докато ролята се даваше (таблото, бан, /privacy delete). Без него никой няма да я
    // свали след срока → пада сега, освен ако човекът я е имал и преди, без срок.
    if (!had || extended) {
      const taken = await takeRole({ guild, role }, { serverId, userId, roleId }, "Temporary role record was removed").catch(() => null);
      if (!taken?.ok) console.error(`[temp-roles] роля ${roleId} остана без срок в ${serverId}: ${taken?.code ?? "Discord не отговори"}`);
    }
    return refuse("CONFLICT");
  }
  return { ok: true, expiresAt: saved.expiresAt, hadRole: had && !extended, extended };
});

// ─── Махане ──────────────────────────────────────────────────────────────────
// Нашето махане идва обратно като събитие guildMemberUpdate. Без тази бележка то изглеждаше като ръчно и
// триеше записа, преди задачата да види дали срокът не е удължен междувременно.
const OWN_REMOVAL_MS = 60_000;
const ownRemovals = new Map(); // "сървър:човек:роля" → докога важи
const removing = new Set(); // махания, на които Discord още не е отговорил
const keyOf = (...ids) => ids.join(":");
function markOwnRemoval(key) {
  const now = Date.now();
  for (const [k, until] of ownRemovals) { if (until <= now) ownRemovals.delete(k); else break; }
  ownRemovals.delete(key);
  ownRemovals.set(key, now + OWN_REMOVAL_MS);
}
const isOwnRemoval = (key) => (ownRemovals.get(key) || 0) > Date.now();

async function takeRole({ guild, role }, { serverId, userId, roleId }, reason) {
  const member = await freshMember(guild, userId);
  if (!member || !role) return { ok: true }; // няма човек или роля → няма какво да се маха
  const blocked = role.managed ? "ROLE_MANAGED"
    : !guild.members.me?.permissions?.has(PermissionFlagsBits.ManageRoles) ? "BOT_NO_PERMISSION"
      : !canManageRole(guild, roleId) ? "ROLE_ABOVE_BOT" : null;
  // Не можем да я свалим, но човекът вече я няма → свършено. Иначе редът чака и сваля роля, дадена по-късно завинаги.
  if (blocked) return member.roles.cache.has(roleId) ? refuse(blocked) : { ok: true };
  const key = keyOf(serverId, userId, roleId);
  markOwnRemoval(key);
  removing.add(key);
  try {
    // Без проверка в кеша дали я има: махането е безвредно, а остарял кеш би оставил ролята завинаги.
    await member.roles.remove(roleId, reason);
    return { ok: true };
  } catch (err) {
    if (GONE.has(err?.code) || err?.code === 10011) return { ok: true };
    ownRemovals.delete(key);
    throw err;
  } finally {
    removing.delete(key);
  }
}

/** Срокът мина (задачата в бекенда). Опасна вече роля също пада — гардът пази даването, не махането. */
export const expireTempRole = safely(async (client, ids, reason = "Temporary role expired") => {
  // Отказ на роля от магазина става ред в бекенда → човекът се следи отсега, за да се хване ръчно махане.
  watch(ids.serverId, ids.userId);
  const found = await guildAndRole(client, ids.serverId, ids.roleId);
  if (!found.guild) return refuse("BOT_NOT_IN_SERVER");
  return takeRole(found, ids, reason);
});

/** Махане преди срока от таблото: същото право и йерархия като при даването. */
export const removeTempRole = safely(async (client, { actorId, ...ids }) => {
  const found = await guildAndRole(client, ids.serverId, ids.roleId);
  if (!found.guild) return refuse("BOT_NOT_IN_SERVER");
  const actor = await freshMember(found.guild, actorId);
  if (!actor) return refuse("ACTOR_NOT_MEMBER");
  if (!canManageRoles(found.guild, actor)) return refuse("NO_PERMISSION");
  if (found.role && !outranks(found.guild, actor, found.role)) return refuse("ROLE_ABOVE_YOU");
  return takeRole(found, ids, `Temporary role removed early by ${actor.user.username} (${actorId})`);
});

/** Срокът е удължен, докато ролята падаше → човекът си я получава обратно (ВР3.4). */
export const restoreTempRole = safely(async (client, { serverId, userId, roleId }) => {
  if (mustWait(serverId, userId)) return refuse("BOT_CONNECTING"); // може да е бил изгонен; бекендът пробва пак (ВР8.4)
  const { guild, role } = await guildAndRole(client, serverId, roleId);
  if (!guild) return refuse("BOT_NOT_IN_SERVER");
  if (!listening(guild)) return refuse("BOT_CONNECTING");
  if (!role) return refuse("ROLE_MISSING");
  const member = await freshMember(guild, userId);
  if (!member) return refuse("MEMBER_MISSING"); // ще я получи при влизане
  const blocked = await giveRole(guild, member, role, "Temporary role extended");
  return blocked ? refuse(blocked) : { ok: true };
});

// ─── Кои хора следим ─────────────────────────────────────────────────────────
// Събитията за членове са за ВСИЧКИ хора; без този списък всяка смяна на псевдоним щеше да пита бекенда.
// Нови хора влизат само оттук (watch), затова старият списък е най-много по-дълъг от истинския.
const WATCH_TTL_MS = 30 * 60_000;
const WATCH_RETRY_MS = 30_000; // бекендът не отговори → не го питаме на всяко събитие
const watched = new Map(); // serverId → { users: Set | null, until }
const loading = new Map();

function watch(serverId, userId) {
  const add = () => watched.get(serverId)?.users?.add(userId);
  add();
  loading.get(serverId)?.then(add); // списък, прочетен точно преди записа, още не го носи
}

/** true/false; null = бекендът не отговори и не знаем. */
export async function isWatched(serverId, userId) {
  const hit = watched.get(serverId);
  if (hit && hit.until > Date.now()) return hit.users ? hit.users.has(userId) : null;
  if (!loading.has(serverId)) {
    loading.set(serverId, api.get(`/bot/temp-roles/${serverId}/members`)
      .then(({ data }) => (Array.isArray(data?.userIds) ? new Set(data.userIds) : null), () => null)
      .then((users) => { watched.set(serverId, { users, until: Date.now() + (users ? WATCH_TTL_MS : WATCH_RETRY_MS) }); })
      .finally(() => loading.delete(serverId)));
  }
  await loading.get(serverId);
  return watched.get(serverId)?.users?.has(userId) ?? null;
}

// ─── Събития ─────────────────────────────────────────────────────────────────
// Задачата минава всяка минута: роля с по-малко оставащо време може да загуби записа си, докато Discord я дава.
const RESTORE_MIN_MS = 60_000;

const pathOf = (serverId, userId) => `/bot/temp-roles/${serverId}/member/${userId}`;
/** Активните записи на човека: [{ roleId, expiresAt, appliedAt }]. */
async function activeRoles(serverId, userId) {
  const { data } = await api.get(pathOf(serverId, userId));
  return Array.isArray(data?.roles) ? data.roles : [];
}

/** Дава липсващите роли и допълва `given`. Хвърля само ако бекендът не отговори. */
async function giveMissing(guild, member, roles, given = []) {
  const missing = [];
  for (const { roleId, expiresAt } of roles) {
    if (new Date(expiresAt) - Date.now() < RESTORE_MIN_MS) continue;
    const role = guild.roles.cache.get(roleId) || await guild.roles.fetch(roleId).catch(() => null);
    // Провал на една роля не спира другите (3.22.1).
    const blocked = await (role ? giveRole(guild, member, role, "Temporary role, restored on rejoin").catch(codeOf) : "ROLE_MISSING");
    if (!blocked) { given.push(roleId); continue; }
    console.warn(`[temp-roles] ролята ${roleId} не беше върната в ${guild.id}: ${blocked}`);
    missing.push(roleId);
  }
  if (given.length) await confirmGiven(guild, member.id, given);
  // Потвърден запис без роля стоеше до края на срока; така задачата в бекенда пробва пак.
  if (missing.length) await api.post(`${pathOf(guild.id, member.id)}/missing`, { roleIds: missing });
  return given;
}

/**
 * Ролите са у човека → часът на потвърждение става „сега“. Останал ли е старият, по-късно махане на ръка би
 * изглеждало като напускане (ВР8.7). Изчезнал запис значи, че никой няма да свали ролята → тя пада веднага.
 */
async function confirmGiven(guild, userId, given) {
  const { data } = await api.post(`${pathOf(guild.id, userId)}/restored`, { roleIds: given });
  if (!Array.isArray(data?.roleIds)) return;
  for (const roleId of given.filter((id) => !data.roleIds.includes(id))) {
    given.splice(given.indexOf(roleId), 1);
    const taken = await takeRole({ guild, role: guild.roles.cache.get(roleId) }, { serverId: guild.id, userId, roleId }, "Temporary role record was removed").catch(() => null);
    if (!taken?.ok) console.error(`[temp-roles] роля ${roleId} остана без срок в ${guild.id}: ${taken?.code ?? "Discord не отговори"}`);
  }
}

/** Човек влезе пак: активните му временни роли се връщат. Връща ID-тата им. Никога не хвърля. */
export async function restoreOnJoin(member) {
  const { guild, id: userId } = member;
  const given = [];
  try {
    if ((await isWatched(guild.id, userId)) === false) return given;
    await giveMissing(guild, member, await activeRoles(guild.id, userId), given);
  } catch (err) {
    console.warn(`[temp-roles] връщането за ${userId} пропадна: ${err?.message}`);
    recheckMember(guild.id, userId);
  }
  return given;
}

// ─── Проверка на пропуснатото (ВР8, вика се от roleCatchUp.js) ───────────────
/** Влязъл е след потвърждението на ролята → напускал е сървъра. Без дата на влизане не се знае нищо. */
const cameBack = (member, row) => member.joinedTimestamp > Date.parse(row.appliedAt);

/** Има ли какво да се оправя у човека? `rows`: [{ roleId, appliedAt }]. */
export const needsRecheck = (member, rows) => !!member.joinedTimestamp
  && rows.some((r) => !member.roles.cache.has(r.roleId) || cameBack(member, r));

/** Трие точно тези записи; роля, дадена наново междувременно, има друг час и остава. */
export async function dropTemporary(serverId, userId, rows) {
  if (rows.length) await api.post(`${pathOf(serverId, userId)}/drop`, { roles: rows.map(({ roleId, appliedAt }) => ({ roleId, appliedAt })) });
}

/** Връща или забравя ролите от `rows` според това дали човекът е излизал. Хвърля при провал. */
export async function recheckTemporary(guild, userId, rows) {
  // Записите се четат ПРЕДИ човека: роля, дадена между двете, се вижда у него, а не изглежда махната.
  const seen = new Set(rows.map((r) => keyOf(r.roleId, r.appliedAt)));
  const current = (await activeRoles(guild.id, userId)).filter((r) => r.appliedAt && seen.has(keyOf(r.roleId, r.appliedAt)));
  const member = await freshMember(guild, userId);
  if (!member?.joinedTimestamp) return;
  const has = (r) => member.roles.cache.has(r.roleId);
  const lost = current.filter((r) => !has(r) && !isOwnRemoval(keyOf(guild.id, userId, r.roleId)));
  await dropTemporary(guild.id, userId, lost.filter((r) => !cameBack(member, r)));
  const held = current.filter((r) => has(r) && cameBack(member, r)).map((r) => r.roleId);
  if (held.length) await confirmGiven(guild, userId, held);
  await giveMissing(guild, member, lost.filter((r) => cameBack(member, r)));
}

/** Наказан е в `before`: даденото преди това си отива, даденото след него остава. Хвърля → stickyRoles.js го помни. */
export async function forgetMember(serverId, userId, before) {
  if ((await isWatched(serverId, userId)) !== false) await api.delete(`${pathOf(serverId, userId)}?before=${before}`);
}

/** Ролята е изтрита от сървъра → няма какво да пада. */
export async function forgetRole(serverId, roleId) {
  await api.delete(`/bot/temp-roles/${serverId}/role/${roleId}`)
    .catch((err) => console.warn(`[temp-roles] записите за роля ${roleId} не бяха изтрити: ${err?.message}`));
}

/**
 * Ролята е махната на ръка → записът си отива. Иначе роля, дадена по-късно завинаги, щеше да падне по стария срок.
 * Истината се пита от Discord: събитието може да е по-старо от даване, което тъкмо е минало.
 */
export async function noteRolesChanged(oldMember, newMember) {
  try {
    const { guild, id: userId } = newMember;
    const own = (roleId) => isOwnRemoval(keyOf(guild.id, userId, roleId));
    // Частичен стар член (извън кеша) не казва какво е имал → проверяваме.
    if (!oldMember.partial) {
      const lost = [...(oldMember.roles?.cache?.keys() ?? [])].filter((id) => !newMember.roles.cache.has(id) && !own(id));
      if (!lost.length) return;
    }
    const watchedNow = await isWatched(guild.id, userId);
    if (watchedNow === null) recheckMember(guild.id, userId); // бекендът мълчи → пита се пак, щом отговори
    if (!watchedNow) return;
    const checkedAt = new Date().toISOString(); // преди четенето: роля, дадена след него, не се пипа
    const now = await guild.members.fetch({ user: userId, force: true });
    const ours = [...ownRemovals.keys()].filter((k) => k.startsWith(`${keyOf(guild.id, userId)}:`)).map((k) => k.split(":")[2]).filter(own);
    const roleIds = [...new Set([...now.roles.cache.keys(), ...ours])].filter((id) => id !== guild.id);
    await api.post(`${pathOf(guild.id, userId)}/sync`, { roleIds, checkedAt });
  } catch (err) {
    console.warn(`[temp-roles] сверката на ролите пропадна: ${err?.message}`);
    recheckMember(newMember.guild.id, newMember.id);
  }
}

// ─── Текст ───────────────────────────────────────────────────────────────────
/** „2 дни и 5 часа“, „5 часа и 12 минути“. Закръгля нагоре: „0 минути“ би значело, че вече е паднала. */
export function formatLeft(ms, lang) {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  const d = Math.floor(minutes / 1440), h = Math.floor((minutes % 1440) / 60), m = minutes % 60;
  const parts = d ? [["d", d], ["h", h]] : [["h", h], ["m", m]];
  return new Intl.ListFormat(lang).format(parts.filter(([, n]) => n).map(([u, n]) => formatFor(n, u, lang)));
}

/** „1 ден“, „2 дни“. Формите в превода са разделени с | : едно | много, а на полски едно | няколко | много. */
export function formatFor(n, unit, lang) {
  const forms = t(`tr.for.${unit}`, lang).split("|");
  return `${n} ${forms[{ one: 0, few: 1 }[new Intl.PluralRules(lang).select(n)] ?? forms.length - 1]}`;
}

/** Само за тестове. */
export const __test = { reset() { ownRemovals.clear(); removing.clear(); watched.clear(); loading.clear(); } };
