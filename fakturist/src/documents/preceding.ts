import type { Prisma } from '@prisma/client';
import { InvoiceInputSchema, type InvoiceInput, type Issue } from '../einvoice/index.js';
import { NOTE_TYPES } from '../einvoice/codes.js';
import { advanceUse } from './advance-use.js';
import { IssueRejected } from './issue-parts.js';
import { sameBuyer } from './same-buyer.js';

/** Видовете, към които се издава известие: фактура и авансова фактура (и старите 384). */
const NOTE_TARGETS = ['380', '386', '384'];

type Text = { bg: string; en: string };
const isNoteType = (typeCode: string) => (NOTE_TYPES as readonly string[]).includes(typeCode);
const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/**
 * Датата на фактурата в известието (чл. 115, ал. 4 ЗДДС): за номер на документ на фирмата — от записа, ако
 * формата не я е подала. Чужд номер (предишна програма) остава както е — правилото BG-06 иска датата.
 */
export async function withPrecedingDates(
  tx: Prisma.TransactionClient,
  organizationId: string,
  refs: InvoiceInput['precedingInvoices'],
): Promise<InvoiceInput['precedingInvoices']> {
  return Promise.all(
    refs.map(async (ref) => {
      if (ref.issueDate) return ref;
      const own = await tx.document.findFirst({
        where: { organizationId, number: ref.number },
        select: { issueDate: true },
      });
      return own ? { ...ref, issueDate: isoDay(own.issueDate) } : ref;
    }),
  );
}

const reject = (path: string, message: Text): never => {
  throw new IssueRejected([{ rule: 'BG-06', severity: 'fatal', path, message }]);
};

const OWN_SELECT = {
  id: true,
  status: true,
  typeCode: true,
  issueDate: true,
  taxInclusiveCents: true,
  input: true,
} as const;
type Own = Prisma.DocumentGetPayload<{ select: typeof OWN_SELECT }>;

/** Известието е към тази фактура: същата дата, същият получател и същата валута (чл. 115 ЗДДС). */
function checkTarget(own: Own, input: NoteInput, index: number): void {
  const at = `precedingInvoices.${index}`;
  if (own.status !== 'ISSUED' || !NOTE_TARGETS.includes(own.typeCode)) {
    reject(`${at}.number`, {
      bg: 'Документът с този номер е анулиран или не е фактура — известието се издава към издадена фактура (чл. 115 ЗДДС).',
      en: 'The document with this number is cancelled or is not an invoice — a note refers to an issued invoice (Art. 115 VAT Act).',
    });
  }
  const { number, issueDate } = input.precedingInvoices[index]!;
  const recorded = isoDay(own.issueDate);
  if (issueDate && issueDate !== recorded) {
    const shown = recorded.split('-').reverse().join('.');
    reject(`${at}.issueDate`, {
      bg: `Датата на фактура № ${number} е ${shown} — поправете я или проверете номера.`,
      en: `Invoice No. ${number} is dated ${shown} — correct the date or check the number.`,
    });
  }
  const target = InvoiceInputSchema.safeParse(own.input);
  if (!target.success) return;
  if (!sameBuyer(target.data.buyer, input.buyer)) {
    reject(`${at}.number`, {
      bg: 'Фактурата с този номер е за друг получател — известието се издава до получателя на фактурата.',
      en: 'The invoice with this number is for a different buyer — a note goes to the buyer of the invoice.',
    });
  }
  if (target.data.currency !== input.currency) {
    reject('currency', {
      bg: `Фактурата с този номер е в друга валута (${target.data.currency}).`,
      en: `The invoice with this number is in a different currency (${target.data.currency}).`,
    });
  }
}

type NoteInput = Pick<InvoiceInput, 'typeCode' | 'precedingInvoices' | 'buyer' | 'currency'>;

/**
 * Предупрежденията към известие: непознат номер и кредит над сумата на фактурата. Второто не е отказ — след
 * приспаднат аванс поправката към окончателната фактура може да надхвърля остатъка ѝ. `exceptId` е самото
 * известие, когато вече е издадено (страницата му).
 */
export async function noteWarnings(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: Pick<InvoiceInput, 'typeCode' | 'precedingInvoices'>,
  taxInclusiveCents: bigint,
  exceptId?: string,
): Promise<Issue[]> {
  if (!isNoteType(input.typeCode)) return [];
  const warnings: Issue[] = [];
  const warn = (path: string, message: Text) =>
    warnings.push({ rule: 'BG-06', severity: 'warning', path, message });
  for (const [index, ref] of input.precedingInvoices.entries()) {
    const path = `precedingInvoices.${index}.number`;
    const own = await tx.document.findFirst({
      where: { organizationId, number: ref.number },
      select: { id: true, taxInclusiveCents: true },
    });
    if (!own) {
      warn(path, {
        bg: 'Във Фактурист няма фактура с този номер — ако е от предишната ви програма, всичко е наред; иначе проверете номера.',
        en: 'Fakturist has no invoice with this number — fine if it is from your previous software; otherwise check the number.',
      });
      continue;
    }
    if (input.typeCode !== '381' || input.precedingInvoices.length > 1) continue;
    const notes = await tx.document.groupBy({
      by: ['typeCode'],
      where: {
        organizationId,
        precedingId: own.id,
        status: 'ISSUED',
        typeCode: { in: ['381', '383'] },
        ...(exceptId ? { id: { not: exceptId } } : {}),
      },
      _sum: { taxInclusiveCents: true },
    });
    const sumOf = (type: string) =>
      notes.find((row) => row.typeCode === type)?._sum.taxInclusiveCents ?? 0n;
    if (sumOf('381') + taxInclusiveCents > own.taxInclusiveCents + sumOf('383')) {
      warn(path, {
        bg: 'Кредитните известия са за повече от сумата на фактурата — проверете сумата, освен ако коригирате и приспаднат аванс.',
        en: 'The credit notes exceed the invoice total — check the amount, unless you are also correcting a deducted advance.',
      });
    }
  }
  return warnings;
}

/**
 * Известие (чл. 115 ЗДДС): посоченият номер, ако е на документ на фирмата, трябва да е издадена (неанулирана)
 * фактура до същия получател, в същата валута и с тази дата — иначе отказ. Номер, който не е на фирмата, е
 * фактура от предишна програма — минава с предупреждение. Връща документа за връзката (първия посочен).
 */
export async function precedingDocument(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: NoteInput,
  taxInclusiveCents: bigint,
): Promise<{ linked: { id: string } | null; warnings: Issue[] }> {
  const isNote = isNoteType(input.typeCode);
  let linked: { id: string } | null = null;
  for (const [index, ref] of input.precedingInvoices.entries()) {
    const own = await tx.document.findFirst({
      where: { organizationId, number: ref.number },
      select: OWN_SELECT,
    });
    if (isNote && own) {
      checkTarget(own, input, index);
      if (own.typeCode === '386' && input.precedingInvoices.length > 1) {
        // Каква част от сумата е за аванса, няма къде да се запише — а от нея зависи колко се приспада.
        reject(`precedingInvoices.${index}.number`, {
          bg: `Фактура № ${ref.number} е за аванс — издайте отделно известие само към нея.`,
          en: `Invoice No. ${ref.number} is for an advance — issue a separate note against it alone.`,
        });
      }
      // Приспаднатият аванс не се коригира с известие: окончателната фактура вече е приспаднала
      // основата му (src/documents/advance.ts) — поправката е известие към окончателната.
      const target = { id: own.id, number: ref.number, input: own.input };
      if (own.typeCode === '386' && (await advanceUse(tx, organizationId, target)).deducted) {
        reject(`precedingInvoices.${index}.number`, {
          bg: 'Авансът вече е приспаднат в окончателна фактура — издайте известието към нея.',
          en: 'The advance is already deducted in a final invoice — issue the note against that invoice.',
        });
      }
    }
    if (index === 0 && own) linked = { id: own.id };
  }
  return {
    linked,
    warnings: await noteWarnings(tx, organizationId, input, taxInclusiveCents),
  };
}
