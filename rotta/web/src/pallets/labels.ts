import { ApiError } from '@/api/client';
import { errorKey } from '@/api/errors';
import type { PalletType } from '@/api/cargo-schemas';
import type { Translate } from '@/i18n/I18n';

/** Текстовете на палетите, общи за страницата, детайла на курса и „Scadenze“ (SPEC инв. 100). */

/** „EPAL“, „EUR-UIC“ или марката, написана на ръка при „Altro“. */
export const palletTypeText = (t: Translate, type: PalletType, name: string | null): string =>
  type === 'OTHER' && name ? name : t(`pal.type.${type}`);

const CODES = [
  'VOUCHER_CLOSED',
  'WRONG_DIRECTION',
  'TOO_MANY',
  'FUTURE_DATE',
  'PALLET_TYPE_NAME',
  'STOP_OPEN',
  'NO_PALLETS',
  'PALLETS_RETURNED',
  'VOUCHER_OPEN',
  'ANONYMIZED',
] as const;
type Code = (typeof CODES)[number];
const isCode = (c: string): c is Code => (CODES as readonly string[]).includes(c);

/** Грешката като текст: кодовете на палетите със свой текст, профилът — с липсващите полета. */
export function palletError(t: Translate, e: unknown): string {
  if (e instanceof ApiError && e.code === 'PROFILE_INCOMPLETE') {
    const fields = e.fields
      .filter((f): f is 'taxId' | 'email' => f === 'taxId' || f === 'email')
      .map((f) => t(`pal.err.${f}`));
    return t('pal.err.PROFILE_INCOMPLETE', {
      fields: (fields.length ? fields : [t('pal.err.taxId'), t('pal.err.email')]).join(', '),
    });
  }
  if (e instanceof ApiError && isCode(e.code)) return t(`pal.err.${e.code}`);
  return t(errorKey(e));
}

/**
 * Последната стойност е по-стара от 12 месеца: ал. 12 изключва чл. 17-ter, ако системата не я е обновила
 * 12 месеца. Само напомняне — може просто новата да не е въведена.
 */
export function isValueStale(publishedOn: string, today: string): boolean {
  const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
  return publishedOn < yearAgo;
}
