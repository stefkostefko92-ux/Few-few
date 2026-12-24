// backend/src/lib/encryptionKeyCheck.js
// VP4(3), 3.18.0 — решение на собственика: fail-closed при сменен ENCRYPTION_KEY.
//
// Защо: текстът при покой е `enc1:` + AES-256-GCM с ENCRYPTION_KEY (lib/textAtRest.js). Ако backend-ът
// тръгне с друг ключ, старите редове стават null при четене, а новите се запечатват с новия ключ — в
// базата остават ДВА ключа и няма как да се разбере кой ред с кой е. Затова при старт взимаме извадка от
// запечатани редове и опитваме да ги отворим. Не се отваря НИТО ЕДИН → health отговаря 503
// { encryption: "key_mismatch" }, собственикът получава известие и в лога има ред.
//
// RT318-1 (3.18.0): един ред не е присъда. Стар открит текст, започващ с `enc1:`, даваше
// no_sealed_rows завинаги, а един повреден ред при верен ключ — 503 на health (DoS). Сега: до 20 най-нови
// реда на колона, филтър по формата (isSealed), ok ако се отваря ПОНЕ ЕДИН, key_mismatch само ако не се
// отваря нито един. Без `enc1:` редове — резервно колоните без префикс (customBotToken, mfaSecret,
// транскрипт — формата на lib/crypto.js). no_sealed_rows не се кешира (само ok/key_mismatch), но в
// прозорец от 60 s не се пита базата пак — health е публичен и без лимитер.
//
// Заявките са с таван (take) и нарочно не са ограничени по serverId: това е проверка на конфигурацията
// на процеса, не четене на данни на клиент — съдържанието не излиза от функцията (връща само статус).
// Нито ключът, нито шифротекстът влизат в лог или известие.
import { prisma } from "./prisma.js";
import { alertOwner, ALERT_KINDS } from "./securityAlerts.js";
import { isSealed, openText } from "./textAtRest.js";
import { RETENTION_MARKER_PREFIX } from "./transcriptAtRest.js";

const PREFIX = "enc1:";
const SAMPLE = 20;
// Транскриптите са големи — по-малка извадка.
const TRANSCRIPT_SAMPLE = 3;
const NO_ROWS_RECHECK_MS = 60_000;
export const ENCRYPTION_KEY_MISMATCH_ALERT = ALERT_KINDS.ENCRYPTION_KEY_MISMATCH;

/** "unchecked" | "ok" | "key_mismatch" — кешират се само окончателните присъди. */
let status = "unchecked";
let noRowsAt = null;
let inflight = null;

const newest = { orderBy: { createdAt: "desc" } };

/** Запечатаните с префикс `enc1:` (lib/textAtRest.js): съобщения, после причини за затваряне. */
async function sealedSamples(db) {
  const where = (col) => ({ where: { [col]: { startsWith: PREFIX } }, select: { [col]: true }, ...newest, take: SAMPLE });
  const msgs = await db.ticketMessage.findMany(where("content"));
  const reasons = await db.ticket.findMany(where("closeReason"));
  return [...msgs.map((r) => r.content), ...reasons.map((r) => r.closeReason)].filter(isSealed);
}

/** Колоните без префикс (lib/crypto.js: iv:authTag:тяло). Към тях добавяме `enc1:`, за да ползваме isSealed/openText. */
async function unprefixedSamples(db) {
  const notNull = (col, take = SAMPLE) => ({ where: { [col]: { not: null } }, select: { [col]: true }, ...newest, take });
  const bots = await db.server.findMany(notNull("customBotToken"));
  const mfa = await db.user.findMany(notNull("mfaSecret"));
  const transcripts = await db.ticket.findMany({
    where: { archiveHtml: { not: null }, NOT: { archiveHtml: { startsWith: RETENTION_MARKER_PREFIX } } },
    select: { archiveHtml: true }, ...newest, take: TRANSCRIPT_SAMPLE,
  });
  return [...bots.map((r) => r.customBotToken), ...mfa.map((r) => r.mfaSecret), ...transcripts.map((r) => r.archiveHtml)]
    .map((v) => PREFIX + v)
    .filter(isSealed);
}

/**
 * Проверява дали текущият ENCRYPTION_KEY отваря запечатаните редове. Хвърля само при недостъпна база.
 * @returns {Promise<"ok"|"no_sealed_rows"|"key_mismatch">}
 */
export async function checkEncryptionKey({ db = prisma, alert = alertOwner } = {}) {
  let samples = await sealedSamples(db);
  if (samples.length === 0) samples = await unprefixedSamples(db);
  if (samples.length === 0) return "no_sealed_rows"; // не се кешира — данни може да се появят
  if (samples.some((v) => openText(v) !== null)) {
    status = "ok";
    return status;
  }
  status = "key_mismatch";
  console.error("🔐 [encryption] ENCRYPTION_KEY не отваря запечатаните редове в базата — health връща 503 (key_mismatch). Върни предишния ключ; не пиши нови данни с този.");
  try {
    await alert(
      ENCRYPTION_KEY_MISMATCH_ALERT,
      "ENCRYPTION_KEY не съвпада с базата",
      "Backend-ът тръгна с ключ, който не отваря запечатания текст в базата. Нови записи с него ще смесят два ключа. Health връща 503, докато не се върне предишният ключ и backend-ът се рестартира.",
    );
  } catch { /* известието е страничен ефект */ }
  return status;
}

/**
 * Проверката веднъж на процес (за старт и за health). Кешират се само ok/key_mismatch. no_sealed_rows
 * се помни NO_ROWS_RECHECK_MS, после се проверява пак. Недостъпна база → "unknown" и не се запомня —
 * следващото извикване опитва пак (health вече отчита базата сам).
 */
export async function ensureEncryptionKeyChecked({ now = Date.now, ...deps } = {}) {
  if (status !== "unchecked") return status;
  if (noRowsAt !== null && now() - noRowsAt < NO_ROWS_RECHECK_MS) return "no_sealed_rows";
  if (!inflight) {
    inflight = checkEncryptionKey(deps)
      .then((r) => { noRowsAt = r === "no_sealed_rows" ? now() : null; return r; })
      .catch((err) => {
        console.error(`[encryption] проверката на ключа не можа да прочете базата: ${err?.code || err?.name || "error"}`);
        return "unknown";
      })
      .finally(() => { inflight = null; });
  }
  return inflight;
}

/** true само след проверка, която е видяла неотворим запечатан ред. */
export function encryptionKeyMismatch() {
  return status === "key_mismatch";
}
