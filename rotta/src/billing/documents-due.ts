import { addDays, romeDate } from '../domain/deadlines.js';

/**
 * Сроковете за документите по плащане от Revolut (SPEC инв. 66): фактурата — до 5 дни от получаването на парите
 * (чл. 113, ал. 4 ЗДДС), кредитното известие — до 5 дни от по-късното от връщането и фактурата (чл. 115). Срокът е
 * календарен ден в Рим (`YYYY-MM-DD`), не миг: изтича в края на петия ден, и при смяна на часовото време.
 */

export const DOC_DAYS = 5;

type Due = {
  status: string;
  reviewReason: string | null;
  completedAt: Date | null;
  invoicedAt: Date | null;
  refundedAt: Date | null;
  creditNotedAt: Date | null;
};

/** Парите са дошли: платено, или за проверка след прочетена платена поръчка (не „непрочетено“). */
export const moneyIn = (p: { status: string; reviewReason: string | null }): boolean =>
  p.status === 'COMPLETED' || (p.status === 'TO_REVIEW' && p.reviewReason !== 'UNREAD');

/** Фактурата се дължи и за плащане, върнато преди нея: парите са дошли, после — кредитното известие. */
export function invoiceDueOn(p: Due): string | null {
  if (!p.completedAt || p.invoicedAt) return null;
  if (!moneyIn(p) && p.status !== 'REFUNDED') return null;
  return addDays(romeDate(p.completedAt), DOC_DAYS);
}

export function creditNoteDueOn(p: Due): string | null {
  if (!p.refundedAt || !p.invoicedAt || p.creditNotedAt) return null;
  const from = p.refundedAt.getTime() >= p.invoicedAt.getTime() ? p.refundedAt : p.invoicedAt;
  return addDays(romeDate(from), DOC_DAYS);
}
