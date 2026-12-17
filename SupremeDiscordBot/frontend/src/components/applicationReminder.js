// frontend/src/components/applicationReminder.js
// 3.13.0 — напомнянето за нерешена кандидатура (спец А9/А10, docs/APPLICATION_REVIEW_SPEC.md).
// Без DOM — тества се директно (frontend няма jsdom).

export const REMINDER_MAX_HOURS = 720; // 30 дни — същият таван като в бекенда (forms.js)

/** Полето „след (часа)“ → стойност за API: празно/невалидно → null (изключено). */
export function reminderHoursToPayload(raw) {
  const s = String(raw ?? "").trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1) return null;
  return Math.min(n, REMINDER_MAX_HOURS);
}

/**
 * Напомнянето работи само с роли И часове. Едното без другото е тиха грешка в
 * настройката — таблото я казва на глас.
 */
export function reminderIncomplete(roleCsv, rawHours) {
  const hasRoles = String(roleCsv || "").split(",").some((x) => x.trim());
  const hasHours = reminderHoursToPayload(rawHours) !== null;
  return hasRoles !== hasHours;
}
