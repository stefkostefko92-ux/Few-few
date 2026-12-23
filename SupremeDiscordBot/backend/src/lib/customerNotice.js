// backend/src/lib/customerNotice.js
// 3.18.0 — К17.2: служебно известие по имейл до собствениците на сървърите.
//
// Получатели са собствениците (`Server.ownerId`) с потвърден имейл — в `users.email`
// се пази само потвърден (К17.4), затова празен низ или null значи „няма имейл“.
// Дублите падат и по собственик (много сървъри), и по адрес (без значение от регистъра).
// Писмата тръгват ПОСЛЕДОВАТЕЛНО, по едно на получател — никой не вижда чужд адрес.
//
// KB1 (ревю на 3.18.0): пращането вървеше в HTTP заявката — nginx връща 504 след 60 s, пращането
// продължава, а нов клик пращаше писмата на всички втори път. Сега:
//   1. хеш = sha256 на (тема, текст) — без аудитория (F5); одит CUSTOMER_NOTICE_STARTED със същия хеш през
//      последните 24 ч → DUPLICATE_NOTICE (проверката е по базата — рестарт не я нулира);
//   2. CUSTOMER_NOTICE_STARTED { hash, subject, audience, recipients } се пише ПРЕДИ цикъла; ако не
//      се запише, нищо не тръгва (без следа няма защита от двойно пращане);
//   3. цикълът върви във фона (`done`), маршрутът отговаря веднага; накрая CUSTOMER_NOTICE_FINISHED
//      { hash, sent, failed }.
//
// Одитът носи темата, хеша и броя, НИКОГА адрес; логът — само броячи.
import { createHash } from "node:crypto";
import { prisma } from "./prisma.js";
import { writeAudit } from "./auditLog.js";
import { effectivePremiumWhere } from "./premium.js";
import { mailEnabled, sendMail } from "./mailer.js";

export const NOTICE_AUDIENCES = Object.freeze(["paying_owners", "all_owners"]);
const PAGE = 500;
const DUPLICATE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** Код за грешка, която маршрутът превежда в отговор. */
export class CustomerNoticeError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "CustomerNoticeError";
    this.code = code;
  }
}

// Едно пращане наведнъж в процеса — двоен клик в конзолата не праща известието два пъти.
// Държи се до края на фоновия цикъл, не до отговора на заявката.
let inFlight = false;

/** Отпечатък на известието: (тема, текст) — БЕЗ аудитория (F5: paying_owners и после all_owners
 *  иначе праща два пъти на платилите). JSON масивът не позволява „a|b“+„c“ = „a“+„b|c“. */
export function noticeHash({ subject, text }) {
  return createHash("sha256").update(JSON.stringify([String(subject), String(text)])).digest("hex");
}

/** Уникалните ownerId на сървърите от аудиторията, на страници по `id` (keyset). */
async function ownerIds(audience, now) {
  // „Платен“ = ефективно платен (собствен план, гратис, жив абонамент, активен грант).
  const where = audience === "paying_owners" ? effectivePremiumWhere(now) : {};
  const owners = new Set();
  let cursor = null;
  for (;;) {
    // KB3: `id > последния`, не `cursor`+`skip` — изтрит курсорен ред спираше обхождането тихо.
    // AND, за да не презапише евентуален ключ `id` в условието на аудиторията.
    const rows = await prisma.server.findMany({
      where: cursor === null ? where : { AND: [where, { id: { gt: cursor } }] },
      select: { id: true, ownerId: true },
      orderBy: { id: "asc" },
      take: PAGE,
    });
    for (const r of rows) if (r.ownerId) owners.add(String(r.ownerId));
    if (rows.length < PAGE) break;
    cursor = rows[rows.length - 1].id;
  }
  return [...owners];
}

/** Адресите на собствениците (без дубли по адрес) и броят без имейл. */
async function resolveRecipients(ids) {
  const emailById = new Map();
  for (let i = 0; i < ids.length; i += PAGE) {
    const users = await prisma.user.findMany({
      where: { id: { in: ids.slice(i, i + PAGE) } },
      select: { id: true, email: true },
    });
    for (const u of users) emailById.set(u.id, u.email);
  }
  const seen = new Set();
  const to = [];
  let skippedNoEmail = 0;
  for (const id of ids) {
    const email = typeof emailById.get(id) === "string" ? emailById.get(id).trim() : "";
    // Собственик без ред в users (не е влизал в таблото) също е „без имейл“.
    if (!email) { skippedNoEmail++; continue; }
    const key = email.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    to.push(email);
  }
  return { to, skippedNoEmail };
}

/** Фоновият цикъл. Никога не хвърля: грешка → лог (без адреси) и броене като failed. */
async function deliver({ to, subject, text, hash, actorId }) {
  const tally = { sent: 0, failed: 0 };
  try {
    for (const address of to) {
      let r;
      try { r = await sendMail({ to: address, subject, text }); } catch { r = { ok: false }; }
      if (r?.ok) tally.sent++; else tally.failed++;
    }
  } catch (err) {
    console.error(`[customer-notice] цикълът спря: ${err?.name || "error"}`);
  }
  try {
    const ok = await writeAudit({ actorId, action: "CUSTOMER_NOTICE_FINISHED", targetId: hash, metadata: { hash, ...tally } });
    if (!ok) console.error("[customer-notice] одитът CUSTOMER_NOTICE_FINISHED не се записа");
  } catch {
    console.error("[customer-notice] одитът CUSTOMER_NOTICE_FINISHED не се записа");
  }
  console.log(`[customer-notice] край: sent=${tally.sent} failed=${tally.failed}`);
  return tally;
}

/**
 * Преброява (`dryRun`) или ЗАПОЧВА служебно известие.
 * dryRun → `{ recipients, sent: 0, failed: 0, skippedNoEmail }`.
 * Иначе → `{ status: "started", hash, recipients, skippedNoEmail, done }`, където `done` е фоновият
 * цикъл (никога не отхвърля) → `{ sent, failed }`. Маршрутът НЕ го чака.
 * `force: true` (RT318-3) пропуска САМО проверката за дубли (изход при изцяло провалено пращане);
 * `inFlight` важи и при force; пише се одит CUSTOMER_NOTICE_FORCED (без текста).
 * @throws {CustomerNoticeError} INVALID_AUDIENCE, MAIL_DISABLED, NOTICE_IN_PROGRESS, DUPLICATE_NOTICE,
 *         AUDIT_FAILED (STARTED не се записа — нищо не е тръгнало).
 */
export async function sendCustomerNotice({ subject, text, audience, dryRun = false, force = false, actorId = null } = {}) {
  if (!NOTICE_AUDIENCES.includes(audience)) throw new CustomerNoticeError("INVALID_AUDIENCE", "Unknown audience");
  if (dryRun) {
    const { to, skippedNoEmail } = await resolveRecipients(await ownerIds(audience, new Date()));
    return { recipients: to.length, sent: 0, failed: 0, skippedNoEmail };
  }
  // Затворено при съмнение: без включена поща нищо не тръгва и нищо не се одитира.
  if (!mailEnabled()) throw new CustomerNoticeError("MAIL_DISABLED", "Mail is disabled");
  if (inFlight) throw new CustomerNoticeError("NOTICE_IN_PROGRESS", "Another notice is being sent");

  inFlight = true; // синхронно, преди първия await — два паралелни клика не минават и двата
  let handedOff = false;
  try {
    const hash = noticeHash({ subject, text });
    if (!force) {
      const since = new Date(Date.now() - DUPLICATE_WINDOW_MS);
      const dup = await prisma.auditLog.findFirst({
        where: { action: "CUSTOMER_NOTICE_STARTED", targetId: hash, createdAt: { gte: since } },
        select: { id: true },
      });
      if (dup) throw new CustomerNoticeError("DUPLICATE_NOTICE", "This notice was already sent in the last 24 hours");
    }

    const { to, skippedNoEmail } = await resolveRecipients(await ownerIds(audience, new Date()));
    if (force) {
      // Без следа няма насилствено пращане; текстът и темата не влизат в одита — само хешът.
      const forced = await writeAudit({ actorId, action: "CUSTOMER_NOTICE_FORCED", targetId: hash, metadata: { hash, audience, recipients: to.length } });
      if (!forced) throw new CustomerNoticeError("AUDIT_FAILED", "The forced notice could not be recorded; nothing was sent");
    }
    const started = await writeAudit({
      actorId,
      action: "CUSTOMER_NOTICE_STARTED",
      targetId: hash,
      metadata: { hash, subject, audience, recipients: to.length, skippedNoEmail },
    });
    if (!started) throw new CustomerNoticeError("AUDIT_FAILED", "The notice could not be recorded; nothing was sent");

    const done = deliver({ to, subject, text, hash, actorId }).finally(() => { inFlight = false; });
    handedOff = true;
    return { status: "started", hash, recipients: to.length, skippedNoEmail, done };
  } finally {
    if (!handedOff) inFlight = false;
  }
}
