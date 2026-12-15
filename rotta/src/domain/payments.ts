import { addDays, daysBetween } from './deadlines.js';
import { lastDayOf } from './worktime/time.js';

/**
 * Плащанията и подизпълнителите (SPEC инв. 95): чистата логика без база. Датите са YYYY-MM-DD (денят в Италия).
 * Чл. 83-bis DL 112/2008: падеж до 60 дни от датата на фактурата (ал. 12), лихва след това (ал. 13), санкция след
 * 90-ия ден (ал. 14); подизпълнителят е проверен (ал. 4-bis–4-sexies). Чл. 6-ter D.Lgs. 286/2005: subvezione само
 * със съгласие. Сигналите са ориентировъчни; не е правен или данъчен съвет.
 */

export { daysBetween };

/** Законовият таван на падежа от датата на фактурата (чл. 83-bis, ал. 12). */
export const MAX_PAYMENT_DAYS = 60;
/** От кой ден от датата на фактурата текат лихвите (ал. 13) и рискът от санкция (ал. 14). */
export const INTEREST_FROM_DAY = MAX_PAYMENT_DAYS + 1;
export const SANCTION_FROM_DAY = 91;
/** Удостоверението за редовност важи за поръчки до 3 месеца след датата му (ал. 4-bis). */
export const REGULARITY_MONTHS = 3;

export type PaymentStage = 'OPEN' | 'OVERDUE' | 'INTEREST' | 'SANCTION';
export type PaymentWarning = 'DUE_OVER_60';
export type SubcontractWarning =
  'NO_CARRIER' | 'NO_ALBO' | 'REGULARITY_MISSING' | 'REGULARITY_STALE' | 'NO_CONSENT';

/** Дължимото: общата сума, при split payment — основата. Същото число е `ImportoPagamento` в XML-а. */
export function amountDueCents(inv: {
  totalCents: number;
  taxableCents: number;
  splitPayment: boolean;
}): number {
  return inv.splitPayment ? inv.taxableCents : inv.totalCents;
}

/** Месеци напред; при по-къс месец денят пада на последния му ден (30.11 + 3 → 28.02). */
export function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1)).toISOString().slice(0, 7);
  const last = Number(lastDayOf(target).slice(8));
  return `${target}-${String(Math.min(d, last)).padStart(2, '0')}`;
}

export type PaymentTerms = { paymentDays: number | null; paymentEndOfMonth: boolean };

/**
 * Падежът по условията на клиента: датата + дните. При DFFM („data fattura fine mese“) падежът е винаги последният
 * ден на месец: 30/60/90… са търговски месеци — краят на месеца на фактурата + N/30 месеца („fine mese
 * successivo“: 31.01 с 30 gg → 28.02); другите дни — датата + дните, после краят на онзи месец. Без дни — без
 * падеж. Четенето е договорно и се потвърждава от commercialista; не е данъчен съвет.
 */
export function defaultDueDate(issueDate: string, terms: PaymentTerms): string | null {
  const days = terms.paymentDays;
  if (days === null) return null;
  if (!terms.paymentEndOfMonth) return addDays(issueDate, days);
  const month =
    days % 30 === 0
      ? addMonths(`${issueDate.slice(0, 7)}-01`, days / 30)
      : addDays(issueDate, days);
  return lastDayOf(month.slice(0, 7));
}

/** Падеж над 60 дни от датата на фактурата (ал. 12) — предупреждение, не забрана. */
export const dueOver60 = (issueDate: string, dueDate: string | null): boolean =>
  dueDate !== null && daysBetween(issueDate, dueDate) > MAX_PAYMENT_DAYS;

export const dueWarnings = (issueDate: string, dueDate: string | null): PaymentWarning[] =>
  dueOver60(issueDate, dueDate) ? ['DUE_OVER_60'] : [];

/**
 * Условията на клиента дават ли падеж над 60 дни за някоя дата на фактурата. При DFFM разстоянието зависи от деня
 * и от дължината на месеците, затова се пробва всеки ден от две години (едната високосна).
 */
export function termsWarnings(terms: PaymentTerms): PaymentWarning[] {
  for (let day = '2027-01-01'; day < '2029-01-01'; day = addDays(day, 1)) {
    if (dueOver60(day, defaultDueDate(day, terms))) return ['DUE_OVER_60'];
  }
  return [];
}

/**
 * Етапът на неплатената фактура: OPEN до падежа (без падеж — до 60-ия ден), OVERDUE след него, INTEREST от 61-ия
 * ден от датата на фактурата, SANCTION от 91-ия. Падеж след 60-ия ден не отлага лихвата по ал. 13.
 */
export function paymentStage(input: { issueDate: string; dueDate: string | null; today: string }): {
  stage: PaymentStage;
  daysFromIssue: number;
  daysOverdue: number;
} {
  const daysFromIssue = daysBetween(input.issueDate, input.today);
  const due = input.dueDate ?? addDays(input.issueDate, MAX_PAYMENT_DAYS);
  const daysOverdue = Math.max(0, daysBetween(due, input.today));
  const stage: PaymentStage =
    daysFromIssue >= SANCTION_FROM_DAY
      ? 'SANCTION'
      : daysFromIssue >= INTEREST_FROM_DAY
        ? 'INTEREST'
        : daysOverdue > 0
          ? 'OVERDUE'
          : 'OPEN';
  return { stage, daysFromIssue, daysOverdue };
}

/** Платена е, когато сборът стигне дължимото; датата е на последното плащане. */
export function paidAtOf(
  payments: ReadonlyArray<{ paidOn: string; amountCents: number }>,
  dueCents: number,
): string | null {
  if (payments.length === 0) return null;
  const sum = payments.reduce((s, p) => s + p.amountCents, 0);
  if (sum < dueCents) return null;
  return payments.reduce((last, p) => (p.paidOn > last ? p.paidOn : last), payments[0]!.paidOn);
}

/**
 * Предупрежденията към разхода SUBCONTRACT: няма подизпълнител; няма номер в Albo; няма удостоверение за редовност
 * или е по-старо от 3 месеца към датата на курса; договорът с клиента към датата на курса няма съгласие за
 * subvezione (`consent === null` — курсът е без клиент, не се пита).
 */
export function subcontractWarnings(input: {
  tripDate: string;
  carrier: { alboNumber: string | null; regularityCheckedOn: string | null } | null;
  consent: boolean | null;
}): SubcontractWarning[] {
  if (!input.carrier) return ['NO_CARRIER'];
  const out: SubcontractWarning[] = [];
  if (!input.carrier.alboNumber) out.push('NO_ALBO');
  const checked = input.carrier.regularityCheckedOn;
  if (!checked) out.push('REGULARITY_MISSING');
  else if (addMonths(checked, REGULARITY_MONTHS) < input.tripDate) out.push('REGULARITY_STALE');
  if (input.consent === false) out.push('NO_CONSENT');
  return out;
}
