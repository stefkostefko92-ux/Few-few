// backend/src/lib/archiveToken.js
// Public archive pages are reachable without auth, so every link must carry
// an unguessable token (cuids are not secrets; transcripts contain PII).

import { randomBytes, timingSafeEqual } from "crypto";
import { prisma } from "./prisma.js";

export function newArchiveToken() {
  return randomBytes(16).toString("hex");
}

export function tokenizedArchiveUrl(ticketId, token) {
  return token ? `/archive/ticket/${ticketId}?t=${token}` : null;
}

// К5.5 — срок на живот на публичния линк към транскрипта (оповестен в политиката).
export const ARCHIVE_LINK_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

/** Токенът има срок в бъдещето (null/липсващ/минал → не е годен). */
export function archiveTokenFresh(ticket, now = new Date()) {
  const exp = ticket?.archiveTokenExpiresAt;
  if (!exp) return false;
  const t = exp instanceof Date ? exp.getTime() : new Date(exp).getTime();
  return Number.isFinite(t) && t > now.getTime();
}

/**
 * Return the ticket's archive token, generating and persisting one if missing or expired (К5.3).
 * Валиден токен се връща без запис — срокът не се удължава.
 */
// `client` — транзакция, когато редът вече е заключен от нея (lib/ticketClose.js): запис през
// глобалния prisma би чакал същата транзакция, а тя — него.
export async function ensureArchiveToken(ticketId, existingToken = undefined, client = prisma) {
  // Явен null = редът е прочетен без токен → направо нов (без излишно четене).
  if (existingToken !== null) {
    // Низът не е достатъчен: срокът се чете от базата, та подаденият токен да не заобикаля изтичането.
    const t = await client.ticket.findUnique({
      where: { id: ticketId },
      select: { archiveToken: true, archiveTokenExpiresAt: true },
    });
    if (t?.archiveToken && archiveTokenFresh(t)) return t.archiveToken;
  }
  const token = newArchiveToken();
  await client.ticket.update({
    where: { id: ticketId },
    data: { archiveToken: token, archiveTokenExpiresAt: new Date(Date.now() + ARCHIVE_LINK_DAYS * DAY_MS) },
  });
  return token;
}

/**
 * Constant-shape check used by the public viewer routes.
 */
export function archiveTokenMatches(ticket, providedToken, now = new Date()) {
  const stored = ticket?.archiveToken;
  if (!stored || providedToken == null) return false;
  // К5.2: изтекъл или без срок линк е неразличим от грешния токен.
  if (!archiveTokenFresh(ticket, now)) return false;
  const a = Buffer.from(String(stored));
  const b = Buffer.from(String(providedToken));
  // timingSafeEqual хвърля при различна дължина — дължината на токена е
  // публична (32 hex знака), затова сравнението ѝ първо не изтича тайна.
  // Константно-времево като останалия таен-сравнителен код (topgg/bot secret).
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
