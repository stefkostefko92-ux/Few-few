// backend/src/lib/auditLog.js
// Един безопасен път за писане в одитния дневник.
//
// ДЕФЕКТЪТ (продукция, 11.08.2026): `POST /api/bot/server/register` падаше с
// PrismaClientKnownRequestError. Причината: `AuditLog.actorId` има ВЪНШЕН КЛЮЧ
// към `User`, а ботът подава `guild.ownerId` — суров Discord ID. Собственик,
// който никога не е влизал в таблото, НЯМА ред в `User` → нарушение на външния
// ключ (P2003) и цялата регистрация се проваля.
//
// Забележи асиметрията, която го скри: `Server.ownerId` е обикновен стринг без
// външен ключ (затова приема дори "UNKNOWN"), а `AuditLog.actorId` е истинска
// връзка. Едно и също Discord ID минава на едното място и пада на другото.
//
// Класът е широк: девет места пишеха одит с Discord ID (затваряне, отваряне,
// изтриване и преименуване на тикет, ревю на кандидатура, entitlements). Всяко
// от тях чупеше СВОЯТА операция заради модератор, който ползва само Discord.
//
// Тук се решават и двата въпроса:
//   1. Непознат актьор → пише се като `actorTag`, а не като `actorId`. Следата
//      се запазва (кой е действал), без да лъжем схемата, че е наш потребител.
//   2. Одитът НИКОГА не проваля операцията. Дневникът е ВТОРИЧЕН: тикетът е
//      затворен, сървърът е регистриран. Ако записът не стане, това е повод за
//      лог, не за 500 към бота. (Същият клас като „едно лошо поле събаря
//      всичко" — вторичен провал не бива да убива главното действие.)
import { prisma } from "./prisma.js";
import { sealText, openText, isSealed } from "./textAtRest.js";

// ─── Свободен текст в одита (KA / KB4 / RT1 / LG3, 3.18.0) ───────────────────
// Текстът, който човек пише (причина за затваряне, бележка на ревюъра, причина при /escalate),
// е запечатан в източника (Ticket.closeReason, Application.reviewNote). В одита влиза САМО флаг:
// hasReason / hasNote — иначе шифроването в покой е обезсмислено от открито копие, живо 2 години.
// Действията са ИЗБРОЕНИ изрично: другаде `reason` е изброима стойност (requested_by_customer,
// NO_PROGRESS, deleted-flag) и остава непипната.
export const AUDIT_FREE_TEXT_ACTIONS = new Set([
  "TICKET_CLOSED", "TICKET_AUTO_CLOSED",
  "APPLICATION_APPROVED", "APPLICATION_DENIED",
]);
// ключ с текст → флаг, който го замества
export const AUDIT_TEXT_KEY_FLAGS = {
  note: "hasNote", reviewNote: "hasNote",
  reason: "hasReason", closeReason: "hasReason",
  feedbackComment: "hasComment",
};

// TICKET_ESCALATED е ИЗКЛЮЧЕНИЕ (решение на собственика 17.12.2026): причината от /escalate няма друг дом
// (не е в Ticket) и без нея се губи. Затова остава в одита, но САМО запечатана (metadata.reason = `enc1:…`)
// плюс флаг hasReason. Стар открит ред се чете непроменен (openText); v67 не го пипа.
// ABUSE_REPORT (RT318-4): reason и details на сигнала също се пазят запечатани, не в чист текст.
// DSR_ERASED / DSR_ERASE_FAILED (3.18.0, кръг 4): бележката на админа (z.string().max(500)) е нужна за
// отчетност по чл. 5(2) ОРЗД и таблото я показва (AdminOpsTabs), но е свободен текст в одит, живеещ 2 години →
// пази се САМО запечатана (metadata.note = `enc1:…`) + флаг hasNote. Стар открит ред се чете непроменен.
// Действие → кои ключове се запечатват (ключ с флаг в AUDIT_TEXT_KEY_FLAGS получава и флага; останалите
// ключове с текст на действието стават само флаг, както при AUDIT_FREE_TEXT_ACTIONS).
export const AUDIT_SEALED_TEXT_KEYS = {
  TICKET_ESCALATED: ["reason", "details"],
  ABUSE_REPORT: ["reason", "details"],
  DSR_ERASED: ["note"],
  DSR_ERASE_FAILED: ["note"],
};
export const AUDIT_SEALED_TEXT_ACTIONS = new Set(Object.keys(AUDIT_SEALED_TEXT_KEYS));

/** Метаданна без свободен текст: за целевите действия ключът с текст става булев флаг.
 *  Вече поставеният флаг печели; другите действия и не-обектните метаданни се връщат непроменени. */
export function scrubAuditMetadata(action, metadata) {
  const sealedAction = AUDIT_SEALED_TEXT_ACTIONS.has(action);
  if (!sealedAction && !AUDIT_FREE_TEXT_ACTIONS.has(action)) return metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return metadata;
  const out = { ...metadata };
  const sealedKeys = sealedAction ? AUDIT_SEALED_TEXT_KEYS[action] : [];
  for (const key of sealedKeys) {
    if (!(key in out)) continue;
    const text = out[key];
    const flag = AUDIT_TEXT_KEY_FLAGS[key];
    if (flag) {
      // ключ с флаг (reason, note): текстът → `enc1:…`, празното се маха, флагът казва дали е имало
      const has = typeof text === "string" ? text !== "" : Boolean(text);
      if (has) out[key] = isSealed(text) ? text : sealText(String(text));
      else delete out[key];
      out[flag] = has || Boolean(out[flag]);
    } else if (typeof text === "string" && text !== "") {
      if (!isSealed(text)) out[key] = sealText(text);
    } else if (!text) delete out[key];
  }
  for (const [key, flag] of Object.entries(AUDIT_TEXT_KEY_FLAGS)) {
    if (sealedKeys.includes(key)) continue;
    if (!(key in out)) continue;
    const has = Boolean(out[key]);
    delete out[key];
    out[flag] = flag in out ? Boolean(out[flag]) || has : has;
  }
  return out;
}

/** Отваря запечатания текст (причина, подробности, бележка) при показване (табло, износ). Стар открит текст → непроменен;
 *  неотворим шифротекст → reason: null; други действия и не-обекти се връщат същите. */
export function openAuditMetadata(action, metadata) {
  if (!AUDIT_SEALED_TEXT_ACTIONS.has(action)) return metadata;
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return metadata;
  const out = { ...metadata };
  for (const k of AUDIT_SEALED_TEXT_KEYS[action]) if (typeof out[k] === "string") out[k] = openText(out[k]);
  return out;
}

/**
 * Пише одитен запис, без да хвърля.
 *
 * @param {object} entry - същите полета като `prisma.auditLog.create({ data })`.
 *        `actorId` може да е Discord ID на човек, който не е наш потребител —
 *        тогава автоматично се премества в `actorTag`.
 * @returns {Promise<boolean>} дали записът е успял (за тестове/диагностика).
 */
/**
 * Системен етикет на актьор (`SYSTEM`, `BOT`, `STRIPE`, `SYSTEM_DUNNING_JOB` …) — само главни букви,
 * цифри и долна черта. Всичко друго (напр. потребителското име в Discord, което ботът подава като
 * `reviewerTag`) е лична информация и не влиза в одита, щом ID-то е известно (3.18.1, R3): текстовете
 * за `/privacy delete` казват, че в одита остава само числото. Discord имената на хора са с малки букви.
 */
export const isSystemActorTag = (t) => typeof t === "string" && /^[A-Z][A-Z0-9_]*$/.test(t);

export async function writeAudit(entry = {}) {
  const { actorId, actorTag: rawTag, ...rest } = entry;
  // Име на човек при известно ID не се пази — числото стига (3.18.1, R3). Без ID (трето ревю) името
  // става 'discord:unknown' — същото правило като v68, стъпка 3; 'discord:<id>' и системните остават.
  const human = rawTag != null && !isSystemActorTag(rawTag) && !String(rawTag).startsWith("discord:");
  const actorTag = human ? (actorId ? undefined : "discord:unknown") : rawTag;
  try {
    let resolvedId = null;
    let resolvedTag = actorTag;

    if (actorId) {
      // Търсене по първичен ключ — евтино, и се прави само когато има актьор.
      const known = await prisma.user.findUnique({
        where: { id: String(actorId) },
        select: { id: true },
      });
      if (known) {
        resolvedId = String(actorId);
      } else {
        // Пазим КОЙ е действал, без да нарушаваме външния ключ.
        resolvedTag = actorTag || `discord:${actorId}`;
      }
    }

    await prisma.auditLog.create({
      data: {
        ...rest,
        // Дълбока защита: дори повикващият да забрави, свободният текст не влиза открит.
        ...(rest.metadata !== undefined ? { metadata: scrubAuditMetadata(rest.action, rest.metadata) } : {}),
        actorId: resolvedId,
        actorTag: resolvedId ? (actorTag ?? null) : (resolvedTag ?? "SYSTEM"),
      },
    });
    return true;
  } catch (err) {
    // Никога не проваляме главната операция заради дневника.
    console.error(`[audit] записът пропадна (${entry.action || "?"}):`, err?.message);
    return false;
  }
}
