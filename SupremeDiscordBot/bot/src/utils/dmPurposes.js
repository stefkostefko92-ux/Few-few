// bot/src/utils/dmPurposes.js
// К11.3 (docs/AGENCY_REMOVAL_SPEC.md) — ЛС само с цел, страната на бота.
//
// КОПИЕ на ключовете на backend/src/lib/dmPurposes.js (пакетите не споделят код).
// Паритетът се пази от __tests__/dmUserPurpose.test.js: ботът приема ТОЧНО тези
// ключове. Нова цел = нов ред и в двата файла.
export const DM_PURPOSES = Object.freeze({
  PAYMENT_FAILED: true,
  PREMIUM_OFF_DUNNING: true,
  SCA_REQUIRED: true,
  SLA_BREACH: true,
  SECURITY_ALERT: true,
});

/** Само собствени ключове (не `in`): "constructor"/"__proto__" не са цели. */
export function isAllowedDmPurpose(purpose) {
  return typeof purpose === "string" && Object.prototype.hasOwnProperty.call(DM_PURPOSES, purpose);
}

export const SNOWFLAKE_RE = /^\d{17,20}$/;
const TITLE_MAX = 256;
const DESCRIPTION_MAX = 4096;
const FIELDS_MAX = 25;

/**
 * Проверка на тялото на /internal/dm-user. @returns {string|null} причина за 400 или null.
 */
export function validateDmBody(body) {
  const { userId, embed, purpose } = body && typeof body === "object" ? body : {};
  if (!isAllowedDmPurpose(purpose)) return "purpose not allowed";
  if (typeof userId !== "string" || !SNOWFLAKE_RE.test(userId)) return "userId must be a snowflake";
  if (!embed || typeof embed !== "object" || Array.isArray(embed)) return "embed (object) required";
  if (embed.title !== undefined && (typeof embed.title !== "string" || embed.title.length > TITLE_MAX)) return "embed.title too long";
  if (embed.description !== undefined && (typeof embed.description !== "string" || embed.description.length > DESCRIPTION_MAX)) return "embed.description too long";
  if (embed.fields !== undefined && (!Array.isArray(embed.fields) || embed.fields.length > FIELDS_MAX)) return "embed.fields too many";
  return null;
}
