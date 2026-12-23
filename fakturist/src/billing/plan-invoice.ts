import type { Prisma } from '@prisma/client';
import {
  issueInTx,
  IssueRejected,
  SeriesExhausted,
  type IssueRequest,
  type IssueSettings,
} from '../documents/issue.js';
import { HttpError } from '../auth/guards.js';
import { lockOrganization } from '../accounts/transfer-core.js';
import { BillingError, VAT_RATE_PERCENT, type Interval } from './billing-core.js';
import { fromSofia, sofiaParts, sofiaToday } from '../time.js';

/**
 * Фактурата за платен план (SPEC 50): издава я Карбон Стелт (организацията от `billing.supplierOrgId`)
 * от името на собственика си, по серията си по подразбиране, в транзакцията на активирането. BT-7 е
 * датата на плащането (чл. 25, ал. 7 ЗДДС); платената сума е BT-113 → за плащане 0.
 */
// Датите на фактурата са по българско време: плащане в 00:30 на 1-во число е в новия данъчен период.
const isoDay = (date: Date) => sofiaToday(date);
export const bgDay = (date: Date) => isoDay(date).split('-').reverse().join('.');

function cents(value: number): string {
  return `${Math.floor(value / 100)}.${String(value % 100).padStart(2, '0')}`;
}

/**
 * Краят на периода: същият ден и час в София след месец/година, а когато го няма (31.01 → февруари; 29.02 →
 * година без него) — последният ден на целевия месец. По софийска дата: плащане на 01.03 в 00:30 е до 01.04,
 * макар по UTC още да е 28.02. `anchorDay` — денят, от който е започнала веригата (period.ts).
 */
export function addPeriod(from: Date, interval: Interval, anchorDay?: number): Date {
  const [y, m, d, ...time] = sofiaParts(from);
  const index = y * 12 + (m - 1) + (interval === 'YEAR' ? 12 : 1);
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return fromSofia([year, month, Math.min(anchorDay ?? d, lastDay), ...time]);
}

export async function issuePlanInvoice(
  tx: Prisma.TransactionClient,
  input: {
    supplierOrgId: string;
    payment: {
      id: string;
      provider: string;
      amountCents: number;
      netCents: number;
      creditCents: number;
      reference: string | null;
    };
    customer: {
      /** Фирмата, която е поръчала и платила — шкафчето ѝ получава фактурата и непотвърдена. */
      id: string;
      legalName: string;
      eik: string | null;
      vatNumber: string | null;
      addressStreet: string;
      addressCity: string;
      postalCode: string;
    };
    planName: string;
    interval: Interval;
    start: Date;
    end: Date;
    paidAt: Date;
    settings: IssueSettings;
  },
): Promise<string> {
  await lockOrganization(tx, input.supplierOrgId);
  const [owner, series, supplier] = await Promise.all([
    tx.membership.findFirst({
      where: { organizationId: input.supplierOrgId, role: 'OWNER' },
      orderBy: { createdAt: 'asc' },
      select: { userId: true },
    }),
    tx.documentSeries.findFirst({
      where: { organizationId: input.supplierOrgId, isDefault: true },
      select: { id: true },
    }),
    tx.organization.findUniqueOrThrow({
      where: { id: input.supplierOrgId },
      select: { iban: true, bic: true },
    }),
  ]);
  if (!owner || !series) throw new BillingError('noSupplier');
  const card = input.payment.provider === 'REVOLUT';
  const request: IssueRequest = {
    seriesId: series.id,
    typeCode: '380',
    issueDate: isoDay(new Date()),
    // Данъчното събитие е получаването на плащането (чл. 25, ал. 7 ЗДДС) — датата му, не обработката.
    taxPointDate: isoDay(input.paidAt),
    currency: 'EUR',
    // BT-10 — основанието на поръчката; Peppol (PEPPOL-EN16931-R003) иска референция на купувача.
    buyerReference: input.payment.reference ?? undefined,
    buyer: {
      name: input.customer.legalName,
      legalId: input.customer.eik ?? undefined,
      vatId: input.customer.vatNumber ?? undefined,
      address: {
        street: input.customer.addressStreet,
        city: input.customer.addressCity,
        postalCode: input.customer.postalCode,
        countryCode: 'BG',
      },
    },
    // Сметката на доставчика е реквизит и при карта (BG-09, когато е задължителна).
    payment: card
      ? { meansCode: '48', accountId: supplier.iban ?? undefined }
      : supplier.iban
        ? { meansCode: '30', accountId: supplier.iban, bic: supplier.bic ?? undefined }
        : { meansCode: '48' },
    notes: [
      card
        ? `Платено с карта на ${bgDay(input.paidAt)}.`
        : `Платено по банков път на ${bgDay(input.paidAt)}, основание ${input.payment.reference ?? ''}.`,
    ],
    precedingInvoices: [],
    // Прихванатото от предишния платен план — отстъпка на документа (основата и ДДС-ът са след нея).
    allowanceCharges:
      input.payment.creditCents > 0
        ? [
            {
              isCharge: false,
              amount: cents(input.payment.creditCents),
              reason: 'Приспадане на неизползвания платен период по предишния план',
              vat: { category: 'S', rate: String(VAT_RATE_PERCENT) },
            },
          ]
        : [],
    vatExemptions: [],
    prepaidAmount: cents(input.payment.amountCents),
    lines: [
      {
        id: '1',
        name: `Абонамент за Фактурист — план „${input.planName}“, ${bgDay(input.start)}–${bgDay(input.end)}`,
        quantity: '1',
        unitCode: input.interval === 'YEAR' ? 'ANN' : 'MON',
        netPrice: cents(input.payment.netCents + input.payment.creditCents),
        vat: { category: 'S', rate: String(VAT_RATE_PERCENT) },
        allowanceCharges: [],
        attributes: [],
      },
    ],
  } as IssueRequest;
  const issued = await issueInTx(
    tx,
    { organizationId: input.supplierOrgId, role: 'OWNER', viaFirmId: null, mandateId: null },
    owner.userId,
    request,
    { knownRecipientOrgId: input.customer.id },
    input.settings,
  ).catch((error: unknown) => {
    // Данните на доставчика или клиента не минават проверките, серията е изчерпана или издаващият няма
    // право: един код за панела и за писмото до мастъра (invoice-blocked.ts), не 500 (одит 2, №13).
    if (error instanceof IssueRejected) {
      throw new BillingError('invoiceRejected', [...new Set(error.issues.map((i) => i.rule))]);
    }
    if (error instanceof SeriesExhausted || error instanceof HttpError) {
      throw new BillingError('invoiceRejected');
    }
    throw error;
  });
  return issued.id;
}
