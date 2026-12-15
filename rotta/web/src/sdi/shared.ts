import { ApiError } from '@/api/client';
import type { MessageKey } from '@/i18n/it';
import { intErrorKey } from '@/integrations/shared';
import { COMPANY_TZ, isIsoDate } from '@/lib/format';

/** Помощниците на SdI в уеба (SPEC инв. 106): грешките на сървъра, причините за неуспех, датите. */

const CODES: Record<string, MessageKey> = {
  SDI_KEY_FORMAT: 'sdi.err.SDI_KEY_FORMAT',
  SDI_KEY_INVALID: 'sdi.err.SDI_KEY_INVALID',
  SDI_UNREACHABLE: 'sdi.err.SDI_UNREACHABLE',
  SEQ_BACKWARDS: 'sdi.err.SEQ_BACKWARDS',
  MODULE_OFF: 'sdi.err.MODULE_OFF',
  NOT_ISSUED: 'sdi.err.NOT_ISSUED',
  SDI_NO_KEY: 'sdi.err.SDI_NO_KEY',
  SDI_ALREADY_SENT: 'sdi.err.SDI_ALREADY_SENT',
  SDI_FILE_NAME_TAKEN: 'sdi.err.SDI_FILE_NAME_TAKEN',
  SDI_KEY_CHANGED: 'sdi.err.SDI_KEY_CHANGED',
  SDI_MANAGED: 'sdi.err.SDI_MANAGED',
  MARKED_SENT: 'sdi.err.MARKED_SENT',
};

/** Кодът от сървъра → думите на SdI; иначе общите думи на „Integrazioni“ (повторен вход, без връзка…). */
export const sdiErrorKey = (e: unknown): MessageKey =>
  e instanceof ApiError ? (CODES[e.code] ?? intErrorKey(e)) : intErrorKey(e);

const FAIL: Record<string, MessageKey> = {
  COMPANY_ELSEWHERE: 'sdi.fail.COMPANY_ELSEWHERE',
  REQUEST: 'sdi.fail.REQUEST',
  KEY: 'sdi.fail.KEY',
  USAGE_LIMIT: 'sdi.fail.USAGE_LIMIT',
  KEY_CHANGED: 'sdi.fail.KEY_CHANGED',
  UNREACHABLE: 'sdi.fail.UNREACHABLE',
  NAME_TAKEN: 'sdi.fail.NAME_TAKEN',
  NO_KEY: 'sdi.fail.NO_KEY',
  MODULE_OFF: 'sdi.fail.MODULE_OFF',
  NOT_FOUND: 'sdi.fail.NOT_FOUND',
};

/** Причината на опита (`error`) с думи; непозната — „errore sconosciuto“, никога суровият код. */
export const failKey = (reason: string | null): MessageKey =>
  (reason ? FAIL[reason] : undefined) ?? 'sdi.fail.OTHER';

/** Миг (ISO) като дата в зоната на фирмата: „2 dic 2026“. */
export const instantDate = (iso: string, tag: string): string =>
  new Date(iso).toLocaleDateString(tag, { dateStyle: 'medium', timeZone: COMPANY_TZ });

/** Календарна дата `YYYY-MM-DD` без смяна на деня; друго (непознат формат от SdI) — както е. */
export function calendarDate(iso: string, tag: string): string {
  if (!isIsoDate(iso)) return iso;
  const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(tag, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
}

/** Ключът на Invoicetronic, както го приема сървърът (инв. 106): проверка преди заявката, не вместо нея. */
export const SDI_KEY_RE = /^ik_(live|test)_[\x21-\x39\x3b-\x7e]{16,248}$/;
