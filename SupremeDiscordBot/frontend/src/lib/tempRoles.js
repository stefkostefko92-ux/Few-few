// frontend/src/lib/tempRoles.js
// 3.20.0 — правилата на страницата „Временни роли“ (сортиране, оставащо време, часове), отделно от
// изгледа, за да се проверяват без браузър. Критерии: docs/TEMP_ROLES_SPEC.md (ВР5).

export const MAX_HOURS = 8760; // една година — същата граница като в /tr
export const PAGE_SIZE = 50; // човек + кой я е дал = до 100 имена на страница
export const DURATION_PRESETS = [
  { hours: 1, label: "temp.preset.h1" },
  { hours: 24, label: "temp.preset.d1" },
  { hours: 168, label: "temp.preset.d7" },
  { hours: 720, label: "temp.preset.d30" },
];
/** Причините за отказ от бота (bot/src/utils/tempRoles.js) + когато самият бот не отговаря. */
export const TEMP_ROLE_CODES = [
  "NO_PERMISSION", "ACTOR_NOT_MEMBER", "ROLE_MISSING", "ROLE_EVERYONE", "ROLE_MANAGED", "ROLE_DANGEROUS",
  "ROLE_ABOVE_BOT", "ROLE_ABOVE_YOU", "BOT_NO_PERMISSION", "BOT_NOT_IN_SERVER", "BOT_CONNECTING",
  "MEMBER_MISSING", "TEMP_ROLE_LIMIT", "CONFLICT", "UNAVAILABLE", "BOT_OFFLINE",
];

const HOUR = 3_600_000;
const MINUTE = 60_000;

export function hoursValid(v) {
  if (v === "" || v === null || v === undefined) return false;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= MAX_HOURS;
}

/** Часовете, които остават, закръглени нагоре — начална стойност при „Промени времето“. */
export const hoursLeft = (expiresAt, now) =>
  Math.min(MAX_HOURS, Math.max(1, Math.ceil((new Date(expiresAt).getTime() - now) / HOUR)));

/** Двете най-големи единици: „2 д 3 ч“, „5 ч 12 мин“. Под минута → „1 мин“; изтекла → null. */
export function timeLeft(ms, t) {
  if (!(ms > 0)) return null;
  const minutes = Math.max(1, Math.floor(ms / MINUTE));
  const d = Math.floor(minutes / 1440);
  const h = Math.floor((minutes % 1440) / 60);
  const m = minutes % 60;
  const parts = d ? [["d", d], ["h", h]] : [["h", h], ["m", m]];
  return parts.filter(([, n]) => n > 0).map(([u, n]) => t(`temp.unit.${u}`, { n })).join(" ");
}

export const nextSort = (sort, key) =>
  ({ key, dir: sort.key === key && sort.dir === "asc" ? "desc" : "asc" });

/**
 * По оставащо време или по роля. При роля: по име, а вътре в една роля — първо изтичащият по-рано,
 * в двете посоки. Роля без име (изтрита) стои накрая. Връща нов масив.
 */
export function sortTempRoles(list, { key, dir }, roleName, lang) {
  const sign = dir === "desc" ? -1 : 1;
  const byTime = (a, b) => new Date(a.expiresAt) - new Date(b.expiresAt);
  if (key !== "role") return [...list].sort((a, b) => sign * byTime(a, b));
  const collator = new Intl.Collator(lang, { sensitivity: "base", numeric: true });
  return [...list].sort((a, b) => {
    const [x, y] = [roleName(a.roleId), roleName(b.roleId)];
    if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || byTime(a, b);
    // Две роли с еднакво име са различни роли: ID-то ги държи отделно една от друга.
    return sign * (collator.compare(x, y) || a.roleId.localeCompare(b.roleId)) || byTime(a, b);
  });
}
