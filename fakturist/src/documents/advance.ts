import type { Prisma } from '@prisma/client';
import { calculate } from '../einvoice/calculate.js';
import { InvoiceInputSchema } from '../einvoice/model.js';
import { toFixed } from '../einvoice/decimal.js';
import type { Issue } from '../einvoice/rules.js';
import { advanceUse } from './advance-use.js';
import { IssueRejected } from './issue-parts.js';
import { ADVANCE_LINE_PREFIX, advanceLineNumber } from './references.js';
import { sameBuyer } from './same-buyer.js';
import type { IssueRequest } from './issue.js';

/**
 * Приспадане на аванс в окончателната фактура (казусът — Данъчника, 14.11.2026; не е правен съвет):
 * данъкът върху аванса е станал изискуем при плащането (чл. 25, ал. 7 ЗДДС), окончателната облага само
 * остатъка. По EN 16931 — ред с количество −1 и положителна цена (BR-27 забранява само отрицателна цена),
 * със същата категория и ставка като аванса; препратка BG-3 (BT-25/BT-26) към авансовата фактура.
 * BT-113 („предплатено“) не става: не намалява основата и ДДС-ът би се начислил втори път.
 *
 * Под заключването на фирмата (issueInTx): авансът е издадена фактура 386 на същата фирма, за същия
 * получател и валута, и не е приспадната в друга издадена фактура (освен ако тя е изцяло кредитирана).
 */
const advanceIssue = (bg: string, en: string): Issue => ({
  rule: 'BG-ADV',
  severity: 'fatal',
  path: 'advance.number',
  message: { bg, en },
});
export const reject = (bg: string, en: string): never => {
  throw new IssueRejected([advanceIssue(bg, en)]);
};
export const notIssuedAdvance = () =>
  reject(
    'Няма издадена авансова фактура с този номер.',
    'There is no issued prepayment invoice with this number.',
  );
export const onlyInFinal = () =>
  reject(
    'Аванс се приспада само в окончателна фактура.',
    'An advance is deducted only in a final invoice.',
  );
export const otherBuyer = () =>
  reject(
    'Авансовата фактура е за друг получател.',
    'The prepayment invoice is for a different buyer.',
  );
export const otherCurrency = () =>
  reject(
    'Авансовата фактура е в друга валута.',
    'The prepayment invoice is in a different currency.',
  );

/** Проформата не е данъчен документ — в нея няма какво да се приспадне. */
export const ADVANCE_IN_PROFORMA = advanceIssue(
  'Аванс се приспада само във фактура. Издайте фактура или изчистете номера на авансовата фактура.',
  'An advance is deducted only in an invoice. Issue an invoice or clear the prepayment invoice number.',
);

function day(date: Date): string {
  const [y, m, d] = date.toISOString().slice(0, 10).split('-');
  return `${d}.${m}.${y}`;
}

export async function deductAdvance(
  tx: Prisma.TransactionClient,
  organizationId: string,
  request: IssueRequest,
  advanceNumber: string,
  /** „Анулирай и издай нов“: заменяната фактура още е издадена, но приспадането минава в новата. */
  replacing?: string,
): Promise<IssueRequest> {
  if (request.typeCode !== '380') onlyInFinal();
  const number = /^\d{1,10}$/.test(advanceNumber) ? advanceNumber.padStart(10, '0') : advanceNumber;
  const advance = await tx.document.findFirst({
    where: { organizationId, number },
    select: {
      id: true,
      number: true,
      typeCode: true,
      status: true,
      issueDate: true,
      input: true,
    },
  });
  if (!advance || advance.typeCode !== '386' || advance.status !== 'ISSUED') notIssuedAdvance();
  const found = advance!;
  const input = InvoiceInputSchema.parse(found.input);
  if (!sameBuyer(input.buyer, request.buyer)) otherBuyer();
  const use = await advanceUse(
    tx,
    organizationId,
    { id: found.id, number: found.number!, input: found.input },
    replacing,
  );
  if (use.deducted) {
    reject(
      'Този аванс вече е приспаднат в друга фактура.',
      'This advance is already deducted in another invoice.',
    );
  }
  // Аванс, коригиран с известие: основата му вече не е тази от авансовата фактура — без автоматично
  // приспадане (редът се въвежда ръчно по сумите след известието).
  if (use.corrected) {
    reject(
      'Към авансовата фактура има издадено известие — приспадането не се смята автоматично; въведете реда за приспадане ръчно.',
      'The prepayment invoice has an issued note — the deduction is not computed automatically; enter the deduction line by hand.',
    );
  }
  if (input.currency !== request.currency) otherCurrency();
  const name = `${ADVANCE_LINE_PREFIX} ${found.number} от ${day(found.issueDate)}`;
  // „Анулирай и издай нов“ носи реда за приспадане от стария документ — един аванс се приспада веднъж.
  const lines = request.lines.filter((line) => advanceLineNumber(line.name) !== found.number);
  const deductions = calculate(input).breakdown.map((group, i) => ({
    id: String(lines.length + i + 1),
    name,
    quantity: '-1',
    unitCode: 'C62',
    netPrice: toFixed(group.taxable, 2),
    vat: group.rate
      ? { category: group.category, rate: toFixed(group.rate, 2) }
      : { category: group.category },
    allowanceCharges: [],
    attributes: [],
  }));
  // Основанието за нулева ставка или освобождаване на аванса трябва да е и в окончателната (BR-*-10).
  const exemptions = [
    ...request.vatExemptions,
    ...input.vatExemptions.filter(
      (e) => !request.vatExemptions.some((own) => own.category === e.category),
    ),
  ];
  const reference = {
    number: found.number!,
    issueDate: found.issueDate.toISOString().slice(0, 10),
  };
  return {
    ...request,
    lines: [...lines.map((line, i) => ({ ...line, id: String(i + 1) })), ...deductions],
    vatExemptions: exemptions,
    precedingInvoices: [
      reference,
      ...request.precedingInvoices.filter((p) => p.number !== found.number),
    ],
  };
}
