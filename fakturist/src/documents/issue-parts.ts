import type { Prisma } from '@prisma/client';
import type { InvoiceInput, Issue } from '../einvoice/index.js';
import { EAS_BG_VAT } from '../einvoice/codes.js';
import type { Delivery } from '../inbox/deliver.js';

/** Какво връща издаването — на страницата, на API-то и на графика. */
export type IssueResult = {
  id: string;
  number: string;
  warnings: Issue[];
  delivery: Delivery | null;
};

/** Общото на издаването: грешките, доставчикът от данните на фирмата, кои видове се издават. */
export class IssueRejected extends Error {
  constructor(readonly issues: Issue[]) {
    super('Документът не минава проверките');
  }
}

export const PEPPOL_NO_RECEIVER: Issue = {
  rule: 'PEPPOL-RECEIVER',
  severity: 'fatal',
  path: 'buyer.electronicAddress',
  message: {
    bg: 'За Peppol е нужен електронният адрес на получателя (напр. 9926 и ДДС номерът му).',
    en: 'Peppol needs the buyer electronic address (e.g. 9926 and their VAT number).',
  },
};

export const PEPPOL_UNREACHABLE: Issue = {
  rule: 'PEPPOL-RECEIVER',
  severity: 'fatal',
  path: 'buyer.electronicAddress',
  message: {
    bg: 'Получателят не може да получава е-фактури през Peppol на този адрес. Проверете адреса или издайте документа без изпращане през Peppol.',
    en: 'The buyer cannot receive e-invoices through Peppol at this address. Check the address or issue the document without sending it through Peppol.',
  },
};

export class SeriesExhausted extends Error {
  constructor() {
    super('Серията е изчерпана');
  }
}

type Seller = InvoiceInput['seller'];

export function sellerOf(org: {
  legalName: string;
  eik: string | null;
  vatNumber: string | null;
  addressStreet: string;
  addressCity: string;
  postalCode: string;
  countryCode: string;
  email: string | null;
  eAddressScheme: string | null;
  eAddressValue: string | null;
}): Seller {
  return {
    name: org.legalName,
    legalId: org.eik ?? undefined,
    vatId: org.vatNumber ?? undefined,
    address: {
      street: org.addressStreet,
      city: org.addressCity,
      postalCode: org.postalCode,
      countryCode: org.countryCode,
    },
    electronicAddress:
      org.eAddressScheme && org.eAddressValue
        ? { scheme: org.eAddressScheme, value: org.eAddressValue }
        : org.vatNumber
          ? { scheme: EAS_BG_VAT, value: org.vatNumber }
          : undefined,
    contact: org.email ? { email: org.email } : undefined,
  };
}

/**
 * Видовете, които български доставчик издава оттук. 384 („коригираща фактура“) няма в ЗДДС — грешка се
 * поправя с известие (чл. 115) или с анулиране и нов документ (чл. 116); иначе ДДС се начислява втори
 * път. 389 („самофактура“) се издава от получателя от името на доставчика (чл. 113, ал. 11) — тук
 * издателят е самият доставчик. Ядрото продължава да ги чете във входящите е-фактури.
 */
export const ISSUABLE_TYPES = ['380', '381', '383', '386'] as const;

export function notIssuable(typeCode: string): Issue | null {
  if ((ISSUABLE_TYPES as readonly string[]).includes(typeCode)) return null;
  return {
    rule: 'BG-TYPE',
    severity: 'fatal',
    path: 'typeCode',
    message: {
      bg: 'Този вид документ не се издава по ЗДДС: поправката е с кредитно или дебитно известие (чл. 115) или с анулиране и нов документ (чл. 116).',
      en: 'This document type is not issued under the Bulgarian VAT Act: corrections use a credit or debit note (Art. 115) or cancellation and a new document (Art. 116).',
    },
  };
}

/** Номерът на основния документ, както е въведен: само цифри до 10 → десетразряден (чл. 114, ал. 1, т. 2). */
export function normalizePreceding<T extends { number: string }>(ref: T): T {
  return /^\d{1,10}$/.test(ref.number) ? { ...ref, number: ref.number.padStart(10, '0') } : ref;
}

/**
 * Кредитно и дебитно известие посочват основанието за издаването си (чл. 115, ал. 4, т. 2 ЗДДС) — в
 * бележката (BT-22); формата го пише като „Основание за известието: …“, API-то — в `notes`.
 */
export function noteWithoutReason(input: Pick<InvoiceInput, 'typeCode' | 'notes'>): Issue | null {
  if (input.typeCode !== '381' && input.typeCode !== '383') return null;
  if (input.notes.some((note) => note.trim().length > 0)) return null;
  return {
    rule: 'BG-NOTE',
    severity: 'fatal',
    path: 'preceding.reason',
    message: {
      bg: 'Посочете основанието за известието (чл. 115, ал. 4, т. 2 ЗДДС) — напр. „върната стока“ или „отстъпка след фактурата“.',
      en: 'State the reason for the note (Art. 115(4)(2) VAT Act) — e.g. “returned goods” or “discount after the invoice”.',
    },
  };
}

/**
 * Заключванията на издаването: фирмата, после заменяният документ (ако има). FOR NO KEY UPDATE, не FOR
 * UPDATE: издаванията пак се редят едно след друго, а записите с външен ключ към фирмата (плащане, одит,
 * шкафче от друга фирма) не чакат — иначе deadlock (40P01 → 500). Заменяният документ се заключва веднага
 * след фирмата — преди одита (advisory заключването), в същия ред като плащането по него
 * (src/documents/payments.ts).
 */
export async function lockForIssue(
  tx: Prisma.TransactionClient,
  organizationId: string,
  replacesId: string | undefined,
): Promise<void> {
  const orgs = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Organization" WHERE "id" = ${organizationId} FOR NO KEY UPDATE`;
  if (orgs.length !== 1) throw new Error('Фирмата не съществува');
  if (replacesId) {
    await tx.$queryRaw`
      SELECT "id" FROM "Document" WHERE "id" = ${replacesId}
        AND "organizationId" = ${organizationId} FOR NO KEY UPDATE`;
  }
}

/** Номерът на пълномощното, по което издава кантората, към момента на издаването (одит 3, №12). */
export async function mandateRef(
  tx: Prisma.TransactionClient,
  mandateId: string | null,
): Promise<string | null> {
  if (!mandateId) return null;
  const mandate = await tx.clientMandate.findUniqueOrThrow({
    where: { id: mandateId },
    select: { documentRef: true },
  });
  return mandate.documentRef;
}
