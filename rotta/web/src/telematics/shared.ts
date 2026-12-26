import { ApiError } from '@/api/client';
import type { Provider } from '@/api/telematics';
import type { MessageKey } from '@/i18n/it';
import { intErrorKey } from '@/integrations/shared';

/** Помощниците на телематиката в уеба (SPEC инв. 109): грешките на сървъра и имената на доставчиците. */

const CODES: Record<string, MessageKey> = {
  TELEMATICS_AUTH_FAILED: 'tele.err.TELEMATICS_AUTH_FAILED',
  TELEMATICS_UNREACHABLE: 'tele.err.TELEMATICS_UNREACHABLE',
  TELEMATICS_BUSY: 'tele.err.TELEMATICS_BUSY',
  TELEMATICS_UNIT_TAKEN: 'tele.err.TELEMATICS_UNIT_TAKEN',
  TELEMATICS_CLAUSE_REQUIRED: 'tele.err.TELEMATICS_CLAUSE_REQUIRED',
  MODULE_OFF: 'tele.err.MODULE_OFF',
};

/** Кодът от сървъра → думите на телематиката; иначе общите думи на „Integrazioni“ (повторен вход, без връзка…). */
export const teleErrorKey = (e: unknown): MessageKey =>
  e instanceof ApiError ? (CODES[e.code] ?? intErrorKey(e)) : intErrorKey(e);

/** Имената на марките — не се превеждат. */
export const PROVIDER_NAME: Record<Provider, string> = { WEBFLEET: 'Webfleet', GEOTAB: 'Geotab' };
