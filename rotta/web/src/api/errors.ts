import type { MessageKey } from '@/i18n/it';
import { ApiError } from './client';

/**
 * Общите думи за отговор, който не е код от домейна: без връзка, изчезнало, изтекъл абонамент, без право,
 * твърде много опити, невалидни полета. Всичко друго е общото „не стана“ — никога сурово „{code}“.
 */
export function errorKey(e: unknown): MessageKey {
  if (!(e instanceof ApiError)) return 'error.generic';
  if (e.status === 0) return 'error.offline';
  if (e.status === 400 && e.code === 'VALIDATION') return 'error.validation';
  if (e.status === 402) return 'error.expired';
  if (e.status === 403) return 'error.forbidden';
  if (e.status === 404) return 'error.notFound';
  if (e.status === 429) return 'error.rateLimited';
  return 'error.generic';
}

/** Полетата, които сървърът е отхвърлил (`issues`), за да се оцветят: „taxCode“, „stops.0.name“. */
export const invalidFields = (e: unknown): ReadonlySet<string> =>
  new Set(e instanceof ApiError ? e.fields : []);
