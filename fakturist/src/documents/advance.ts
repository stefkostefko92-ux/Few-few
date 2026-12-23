import type { Prisma } from '@prisma/client';
import { calculate, type CalculationInput } from '../einvoice/calculate.js';
import { InvoiceInputSchema } from '../einvoice/model.js';
import {
  add,
  cmp,
  fromCents,
  isNegative,
  neg,
  toFixed,
  ZERO,
  type Dec,
} from '../einvoice/decimal.js';
import type { Issue } from '../einvoice/rules.js';
import { IssueRejected } from './issue-parts.js';
import { ADVANCE_LINE_PREFIX, referrers } from './references.js';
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
 * получател и валута, и не е приспадната в друга издадена фактура.
 */
const advanceIssue = (bg: string, en: string): Issue => ({
  rule: 'BG-ADV',
  severity: 'fatal',
  path: 'advance.number',
  message: { bg, en },
});
const reject = (bg: string, en: string): never => {
  throw new IssueRejected([advanceIssue(bg, en)]);
};
const notIssuedAdvance = () =>
  reject(
    'Няма издадена авансова фактура с този номер.',
    'There is no issued prepayment invoice with this number.',
  );
const otherCurrency = () =>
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
  if (request.typeCode !== '380') {
    reject(
      'Аванс се приспада само в окончателна фактура.',
      'An advance is deducted only in a final invoice.',
    );
  }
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
  if (!sameBuyer(input.buyer, request.buyer)) {
    reject(
      'Авансовата фактура е за друг получател.',
      'The prepayment invoice is for a different buyer.',
    );
  }
  const related = await referrers(
    tx,
    organizationId,
    { id: found.id, number: found.number! },
    replacing,
  );
  if (related.some((document) => document.typeCode === '380')) {
    reject(
      'Този аванс вече е приспаднат в друга фактура.',
      'This advance is already deducted in another invoice.',
    );
  }
  // Аванс, коригиран с известие: основата му вече не е тази от авансовата фактура — без автоматично
  // приспадане (редът се въвежда ръчно по сумите след известието).
  if (related.some((document) => isNote(document.typeCode))) {
    reject(
      'Към авансовата фактура има издадено известие — приспадането не се смята автоматично; въведете реда за приспадане ръчно.',
      'The prepayment invoice has an issued note — the deduction is not computed automatically; enter the deduction line by hand.',
    );
  }
  if (input.currency !== request.currency) otherCurrency();
  const name = `${ADVANCE_LINE_PREFIX} ${found.number} от ${day(found.issueDate)}`;
  // „Анулирай и издай нов“ носи реда за приспадане от стария документ — един аванс се приспада веднъж.
  const lines = request.lines.filter(
    (line) => !line.name.startsWith(`${ADVANCE_LINE_PREFIX} ${found.number}`),
  );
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

const isNote = (typeCode: string) => typeCode === '381' || typeCode === '383';
const ADVANCE_LINE = new RegExp(`^${ADVANCE_LINE_PREFIX} (\\d{10})(?!\\d)`);

/** Приспаднатото без ДДС по номер на авансова фактура — от редовете с текста на `deductAdvance`. */
function deductedByAdvance(input: CalculationInput): Map<string, Dec> {
  const deducted = new Map<string, Dec>();
  for (const line of calculate(input).lines) {
    const number = ADVANCE_LINE.exec(input.lines[line.index]!.name)?.[1];
    if (!number || !isNegative(line.net)) continue;
    deducted.set(number, add(deducted.get(number) ?? ZERO, neg(line.net)));
  }
  return deducted;
}

/**
 * Приспадането в готовия документ, откъдето и да е дошъл редът — от `deductAdvance`, от анулирания документ
 * или написан на ръка: общо по всички издадени фактури не може да надхвърли основата на аванса (с известията
 * към него), иначе ДДС се намалява два пъти (ревю, 23.12.2026). На части в няколко фактури може; аванс от
 * предишна програма не се познава и не се проверява.
 */
export async function checkAdvanceLines(
  tx: Prisma.TransactionClient,
  organizationId: string,
  request: IssueRequest,
  replacing?: string,
): Promise<void> {
  if (request.typeCode !== '380') return;
  for (const [number, amount] of deductedByAdvance(request)) {
    const advance = await tx.document.findFirst({
      where: { organizationId, number },
      select: { id: true, typeCode: true, status: true, currency: true, taxExclusiveCents: true },
    });
    if (!advance) continue;
    if (advance.typeCode !== '386' || advance.status !== 'ISSUED') notIssuedAdvance();
    if (advance.currency !== request.currency) otherCurrency();
    let total = amount;
    let base = advance.taxExclusiveCents;
    const target = { id: advance.id, number };
    for (const document of await referrers(tx, organizationId, target, replacing)) {
      if (document.typeCode === '383') base += document.taxExclusiveCents;
      else if (document.typeCode === '381') base -= document.taxExclusiveCents;
      else if (document.typeCode === '380') {
        const input = InvoiceInputSchema.parse(document.input);
        total = add(total, deductedByAdvance(input).get(number) ?? ZERO);
      }
    }
    if (cmp(total, fromCents(base)) > 0) {
      reject(
        `По аванс № ${number} се приспада повече от основата му (${toFixed(fromCents(base), 2)} ${advance.currency}) — вече е приспаднат в друга фактура или редът е за повече. Махнете реда за приспадане или поправете сумата.`,
        `More than the base of prepayment invoice No. ${number} (${toFixed(fromCents(base), 2)} ${advance.currency}) is deducted — it is already deducted in another invoice or the line is too large. Remove the deduction line or correct the amount.`,
      );
    }
  }
}
