/**
 * Ключовете на публичното API (SPEC инв. 104): видът на токена, обхватите и срокът. Чисти функции — токен, който
 * не е по формата, се отхвърля без заявка към базата.
 */

export const API_SCOPES = ['trips:read', 'orders:write', 'pod:read'] as const;
export type ApiScope = (typeof API_SCOPES)[number];

export const isApiScope = (s: string): s is ApiScope =>
  (API_SCOPES as readonly string[]).includes(s);

export const hasScope = (scopes: readonly string[], s: ApiScope): boolean => scopes.includes(s);

const PREFIX = 'rotta_';
const TOKEN = /^rotta_([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/;

/** `rotta_<id без тирета>.<тайна>` — id-то е UUID, тайната е 32 байта в base64url (43 знака). */
export function formatApiToken(id: string, secret: string): string {
  return `${PREFIX}${id.replaceAll('-', '')}.${secret}`;
}

export function parseApiToken(token: string): { id: string; secret: string } | null {
  const m = TOKEN.exec(token);
  if (!m) return null;
  const hex = m[1] ?? '';
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return { id, secret: m[2] ?? '' };
}

/** Видимото начало на ключа в списъка: префиксът и първите 8 знака на id-то. */
export const keyPrefix = (id: string): string => `${PREFIX}${id.replaceAll('-', '').slice(0, 8)}`;

/** Неотнет и неизтекъл; срокът е изключителен — в самия миг на изтичане ключът вече не става. */
export function keyUsable(
  k: { revokedAt: Date | null; expiresAt: Date | null },
  now: Date,
): boolean {
  if (k.revokedAt) return false;
  return !k.expiresAt || k.expiresAt.getTime() > now.getTime();
}

/** Най-късният срок: 2 календарни години напред (UTC). */
export function maxKeyExpiry(now: Date): Date {
  const d = new Date(now.getTime());
  d.setUTCFullYear(d.getUTCFullYear() + 2);
  return d;
}

/** Най-много неотнети ключа на фирма. */
export const MAX_ACTIVE_KEYS = 20;
