// bot/src/utils/accessGate.js
// Вратата на формата (тикет или кандидатура) — едно определение за всички входове:
// бутон и меню на панел, модал, `form_direct:` (/form spawn и таблото), /apply, /new и
// последната проверка в createTicketFromPanel. docs/BLOCKED_ROLES_SPEC.md.
//
//   член с КОЯТО И ДА Е забранена роля → отказ (първо; побеждава задължителните)
//   липсва задължителна роля           → отказ
//   иначе                              → минава
//
// Синхронна (без мрежа): вика се преди първия отговор, в рамките на 3-те секунди.
import { t } from "../i18n/index.js";

const roleSet = (list) => (Array.isArray(list) ? list.filter((r) => typeof r === "string" && r) : []);

/**
 * @param {object} p
 * @param {import('discord.js').GuildMember} p.member
 * @param {{requireVerifiedRoleIds?: string[], blockedRoleIds?: string[], verificationDeniedMessage?: string|null}|null} p.settings
 * @param {string} p.lang
 * @returns {{allowed: true} | {allowed: false, reason: "blocked"|"missing", message: string, missing?: string[]}}
 */
export function checkAccessGate({ member, settings, lang }) {
  const s = settings && typeof settings === "object" ? settings : {};
  const blocked = roleSet(s.blockedRoleIds);
  const required = roleSet(s.requireVerifiedRoleIds);
  if (!blocked.length && !required.length) return { allowed: true };

  const has = (r) => !!member?.roles?.cache?.has?.(r);
  const custom = typeof s.verificationDeniedMessage === "string" && s.verificationDeniedMessage.trim()
    ? s.verificationDeniedMessage
    : null;

  // Без член ролите не могат да се проверят → отказ (fail closed): иначе забранените
  // роли биха минали (ревю на 3.12 — празен кеш, напуснал сървъра).
  if (!member?.roles?.cache) {
    return { allowed: false, reason: "missing", missing: required, message: custom || t("verify.gateBlocked", lang) };
  }

  if (blocked.some(has)) {
    return { allowed: false, reason: "blocked", message: custom || t("verify.gateForbidden", lang) };
  }
  const missing = required.filter((r) => !has(r));
  if (missing.length) {
    return { allowed: false, reason: "missing", missing, message: custom || t("verify.gateBlocked", lang) };
  }
  return { allowed: true };
}

/** Вратата на форма, дошла от `/bot/server/:id` (настройките вече нормализирани от бекенда). */
export function formGateSettings(form) {
  const s = form?.ticketSettings;
  return s && typeof s === "object" && !Array.isArray(s) ? s : {};
}

/** Има ли изобщо врата (за да не се взима членът по мрежата без нужда). */
export function hasAccessGate(settings) {
  const s = settings && typeof settings === "object" ? settings : {};
  return roleSet(s.blockedRoleIds).length > 0 || roleSet(s.requireVerifiedRoleIds).length > 0;
}
