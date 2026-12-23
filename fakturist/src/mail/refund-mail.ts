import { z } from 'zod';
import { money } from '../http/view.js';
import { bgDate } from '../time.js';
import { unverifiedRefundMail } from './unverified-refund-mail.js';

/**
 * Писмото до мастърите „върнете пари“ (`src/billing/refund-notice.ts`): колко, на кого, защо и до кога.
 * Самото връщане е ръчно — в Revolut Business или с превод; Фактурист не пипа плащането.
 */
const Refund = z.object({
  reason: z.enum(['mismatch', 'superseded', 'creditStale', 'legalRefused']),
  /** Прекратена от проверката на фирмите (src/verification/lifecycle.ts) — свой текст. */
  cause: z.literal('unverified').optional(),
  organizationId: z.string().min(1).max(100),
  legalName: z.string().min(1).max(300),
  paymentId: z.string().max(100).nullable(),
  amountCents: z.number().int().positive(),
  paidCents: z.number().int().nonnegative(),
  creditedCents: z.number().int().nonnegative().default(0),
  currency: z.string().length(3),
  paidAt: z.string().max(40).nullable(),
  dueBy: z.string().max(40).nullable(),
});

const WHY = {
  mismatch: {
    bg: 'платената сума или поръчката не съвпадат с поръчаното',
    en: 'the amount paid or the order does not match what was ordered',
  },
  superseded: {
    bg: 'вече е активен друг платен план, а поръчката е заменена или не приспада от него',
    en: 'another paid plan is already active and the order was replaced or does not deduct from it',
  },
  creditStale: {
    bg: 'приспаднатото неизползвано време е от план, който вече не е действащ',
    en: 'the unused time deducted is from a plan that is no longer current',
  },
} as const;

const PlanInvoice = z.object({
  paymentId: z.string().min(1).max(100),
  legalName: z.string().min(1).max(300),
  amountCents: z.number().int().positive(),
  currency: z.string().length(3),
  paidAt: z.string().max(40),
  rules: z.array(z.string().max(60)).max(100),
});

/** Платено с карта, но фактурата за плана не минава проверките (`src/billing/invoice-blocked.ts`). */
export function planInvoiceMail(
  payload: unknown,
  bg: boolean,
  base: string,
): { subject: string; paragraphs: string[] } {
  const p = PlanInvoice.parse(payload);
  const amount = money(p.amountCents, p.currency, bg ? 'bg' : 'en');
  const paidOn = bgDate(new Date(p.paidAt));
  const rules = p.rules.length > 0 ? ` (${p.rules.join(', ')})` : '';
  const link = `${base}/admin/r/payments/${p.paymentId}`;
  return bg
    ? {
        subject: `Фактурист — платено, но планът не е активиран: ${p.legalName}`,
        paragraphs: [
          `${p.legalName} плати ${amount} с карта на ${paidOn}, но фактурата за плана не може да се издаде${rules}. Планът не е активен.`,
          'Проверете данните на фирмата-доставчик (ДДС номер, адрес, серия) и на клиента.',
          `До 48 часа от поръчката опитваме сами на всеки 10 минути. След това натиснете „Провери в Revolut“ в плащането: ${link}`,
        ],
      }
    : {
        subject: `Fakturist — paid, but the plan is not active: ${p.legalName}`,
        paragraphs: [
          `${p.legalName} paid ${amount} by card on ${paidOn}, but the invoice for the plan cannot be issued${rules}. The plan is not active.`,
          'Check the data of the supplier company (VAT number, address, series) and of the customer.',
          `For 48 hours after the order we retry every 10 minutes. After that, press “Check with Revolut” in the payment: ${link}`,
        ],
      };
}

export function refundMail(
  payload: unknown,
  bg: boolean,
  base: string,
): { subject: string; paragraphs: string[] } {
  const r = Refund.parse(payload);
  const locale = bg ? 'bg' : 'en';
  const amount = money(r.amountCents, r.currency, locale);
  const paid = money(r.paidCents, r.currency, locale);
  const paidOn = r.paidAt ? bgDate(new Date(r.paidAt)) : null;
  const due = r.dueBy ? bgDate(new Date(r.dueBy)) : null;
  const link = r.paymentId
    ? `${base}/admin/r/payments/${r.paymentId}`
    : `${base}/admin/r/organizations/${r.organizationId}`;
  if (r.cause === 'unverified') {
    return unverifiedRefundMail({ legalName: r.legalName, amount, paid, paidOn, link }, bg);
  }
  if (r.reason === 'legalRefused') {
    const credited = money(r.creditedCents, r.currency, locale);
    const plus =
      r.creditedCents === 0
        ? ''
        : bg
          ? ` и ${credited}, приспаднати от предишния план`
          : ` and ${credited} deducted from the previous plan`;
    return {
      subject: bg
        ? `Фактурист — връщане на неизползвания период: ${r.legalName}`
        : `Fakturist — refund of the unused period: ${r.legalName}`,
      paragraphs: bg
        ? [
            `${r.legalName} прекрати ползването, без да приеме новата версия на общите условия.`,
            `По т. 11 и 15 от общите условия връщаме платеното за неизползвания период — ориентировъчно ${amount} (от ${paid}${paidOn ? `, платени на ${paidOn}` : ''}${plus}, пропорционално на оставащото време).`,
            `Сверете сумата и я върнете в Revolut Business или с превод (${link}). Фактурист не пипа плащането сам.`,
          ]
        : [
            `${r.legalName} ended the service without accepting the new version of the terms.`,
            `Under points 11 and 15 of the terms we refund what was paid for the unused period — about ${amount} (of ${paid}${paidOn ? ` paid on ${paidOn}` : ''}${plus}, in proportion to the time left).`,
            `Check the amount and refund it in Revolut Business or by bank transfer (${link}). Fakturist does not touch the payment on its own.`,
          ],
    };
  }
  const why = WHY[r.reason][locale];
  return {
    subject: bg
      ? `Фактурист — върнете плащане${due ? ` до ${due}` : ''}: ${r.legalName}`
      : `Fakturist — refund a payment${due ? ` by ${due}` : ''}: ${r.legalName}`,
    paragraphs: bg
      ? [
          `Плащане с карта от ${r.legalName}${paidOn ? ` (${paidOn})` : ''} за ${amount} не активира план: ${why}.`,
          `По т. 6 от общите условия връщаме го по същия път${due ? ` до ${due}` : ''}. Направете връщането в Revolut Business (${link}).`,
        ]
      : [
          `A card payment from ${r.legalName}${paidOn ? ` (${paidOn})` : ''} of ${amount} did not activate a plan: ${why}.`,
          `Under point 6 of the terms we refund it the same way${due ? ` by ${due}` : ''}. Make the refund in Revolut Business (${link}).`,
        ],
  };
}
