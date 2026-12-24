// backend/src/lib/textAtRest.js
// Текстът на тикетите и кандидатурите при покой — ЕДНО определение (К2, 3.18.0).
//
// Discord Developer Terms §5(c)(i): „encryption of the data at rest". Транскриптите вече минават през
// lib/transcriptAtRest.js; тук е останалият текст от хора: съобщенията в тикетите (content,
// originalContent, attachments), коментарът за обратна връзка, причината за затваряне, отговорите и
// бележката по кандидатура. Служебните бележки на нашия екип (adminNote, blacklistReason,
// VerificationAttempt.answer) НЕ се шифроват — решение на собственика.
//
// Форматът е `enc1:` + iv:authTag:тяло (lib/crypto.js, AES-256-GCM). Префиксът е задължителен: без него
// не различаваме стар открит текст, който случайно прилича на hex, от наш шифротекст — а двете искат
// противоположно поведение (открития се връща, неотворимият шифротекст става null).
import { encrypt, decrypt } from "./crypto.js";

const PREFIX = "enc1:";
const SEALED_RE = /^enc1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]*$/i;

// Един ред на процес: липсващ/сменен ключ е конфигурационна авария, не бива да залее лога.
let openFailureLogged = false;
function logOpenFailure(err) {
  if (openFailureLogged) return;
  openFailureLogged = true;
  // Само името на грешката — никога текст или шифротекст.
  console.error(`🔐 textAtRest: шифрован текст не се отвори (${err?.name || "Error"}). Провери ENCRYPTION_KEY. Този ред се показва веднъж на процес.`);
}

const isBlank = (v) => v === null || v === undefined || v === "";

/** Запечатва текст. null/undefined/"" → без промяна. Без ключ хвърля (никога не връща открит текст). */
export function sealText(s) {
  if (isBlank(s)) return s;
  return PREFIX + encrypt(String(s));
}

/** true само за наш шифротекст с префикс `enc1:`. */
export function isSealed(v) {
  return typeof v === "string" && SEALED_RE.test(v);
}

/** Отваря запечатан текст; стар открит текст се връща непроменен; неотворим шифротекст → null. */
export function openText(v) {
  if (isBlank(v)) return v;
  if (!isSealed(v)) return v;
  try {
    return decrypt(v.slice(PREFIX.length));
  } catch (err) {
    logOpenFailure(err);
    return null;
  }
}

/** Отговорите по кандидатура (Json колона) → низ `enc1:…`. */
export function sealAnswers(obj) {
  if (obj === null || obj === undefined) return obj;
  return PREFIX + encrypt(JSON.stringify(obj));
}

/** Низ `enc1:` → обект (или null при неотворим); стар обект и маркерът ERASED → без промяна. */
export function openAnswers(v) {
  if (v === null || v === undefined) return v;
  if (!isSealed(v)) return v;
  const plain = openText(v);
  if (plain === null) return null;
  try {
    return JSON.parse(plain);
  } catch (err) {
    logOpenFailure(err);
    return null;
  }
}

// Елемент на attachments: отваря се; неотворимият излиза като null и отпада (шифротекст не се сервира).
function openAttachments(list) {
  if (!Array.isArray(list)) return list;
  return list.map((a) => openText(a)).filter((a) => a !== null);
}

function openMessage(m) {
  if (!m || typeof m !== "object") return m;
  const out = { ...m };
  if ("content" in m) out.content = openText(m.content);
  if ("originalContent" in m) out.originalContent = openText(m.originalContent);
  if ("attachments" in m) out.attachments = openAttachments(m.attachments);
  return out;
}

/** Копие на тикета с отворени съобщения (content, originalContent, attachments). Входът не се мутира. */
export function openTicketMessages(ticket) {
  if (!ticket || typeof ticket !== "object") return ticket;
  const out = { ...ticket };
  if (Array.isArray(ticket.messages)) out.messages = ticket.messages.map(openMessage);
  return out;
}

/** Копие на кандидатурата с отворени answers и reviewNote. */
export function openApplication(row) {
  if (!row || typeof row !== "object") return row;
  const out = { ...row };
  if ("answers" in row) out.answers = openAnswers(row.answers);
  if ("reviewNote" in row) out.reviewNote = openText(row.reviewNote);
  return out;
}

/** Копие на тикета: съобщенията, feedbackComment, closeReason и вложената кандидатура — отворени. */
export function openTicket(ticket) {
  if (!ticket || typeof ticket !== "object") return ticket;
  const out = openTicketMessages(ticket);
  if ("feedbackComment" in ticket) out.feedbackComment = openText(ticket.feedbackComment);
  if ("closeReason" in ticket) out.closeReason = openText(ticket.closeReason);
  if (ticket.application && typeof ticket.application === "object") out.application = openApplication(ticket.application);
  return out;
}
