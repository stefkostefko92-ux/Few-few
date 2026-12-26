import type { Prisma } from '@prisma/client';
import { cmp, sub, toFixed, toPlain, ZERO, type Dec } from '../einvoice/decimal.js';
import { InvoiceInputSchema, type InvoiceInput } from '../einvoice/model.js';
import { notIssuedAdvance, onlyInFinal, otherBuyer, otherCurrency, reject } from './advance.js';
import { advanceUse, deductions, isNote, type AdvanceUse, type Group } from './advance-use.js';
import { deductedNumbers } from './references.js';
import { sameBuyer } from './same-buyer.js';

/**
 * Приспаднатото по един аванс не надхвърля основата му по никоя ставка — иначе ДДС се намалява два пъти
 * (ревю, 23.12.2026). Сметката се прави преди и след записа, откъдето и да идва промяната: ред от
 * `deductAdvance`, от анулирания документ или на ръка, известие към аванса, известие към окончателната, замяна на
 * известие, което е освободило аванса. Отказ само ако документът я влошава: поправка на старо двойно
 * приспадане трябва да минава. На части в няколко фактури може, и по аванс, издаден като обикновена фактура
 * (380). Аванс от предишна програма не се познава; ред с друг текст също (`advanceLineNumber`).
 */
export interface TouchedAdvance {
  id: string;
  number: string;
  input: Prisma.JsonValue;
  /** Приспаднатото над основата по ставка, преди записа. */
  over: Map<string, Dec>;
}

function overdrawn({ base, used }: AdvanceUse): Map<string, Dec> {
  const over = new Map<string, Dec>();
  for (const [key, group] of used) {
    const excess = sub(group.taxable, base.get(key)?.taxable ?? ZERO);
    if (cmp(excess, ZERO) > 0) over.set(key, excess);
  }
  return over;
}

/** Авансите, чиято сметка документът може да промени — по редовете му, а при известие и по фактурите му. */
async function touchedNumbers(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: InvoiceInput,
  replacedId: string | undefined,
): Promise<Set<string>> {
  const numbers = new Set(deductions(input).keys());
  if (!isNote(input.typeCode)) return numbers;
  const replaced = replacedId
    ? await tx.document.findFirst({
        where: { id: replacedId, organizationId },
        select: { input: true },
      })
    : null;
  const notes = [input, ...(replaced ? [InvoiceInputSchema.parse(replaced.input)] : [])];
  const targets = await tx.document.findMany({
    where: {
      organizationId,
      number: { in: notes.flatMap((note) => note.precedingInvoices.map((ref) => ref.number)) },
    },
    select: { number: true, input: true },
  });
  // Известието може да сочи до 20 фактури, а сметката на аванс обхожда документите — само за приспаднатите.
  const deducted = await deductedNumbers(
    tx,
    organizationId,
    targets.map((target) => target.number!),
  );
  for (const number of deducted) numbers.add(number);
  for (const source of [
    ...notes.slice(1),
    ...targets.map((t) => InvoiceInputSchema.parse(t.input)),
  ]) {
    for (const number of deductions(source).keys()) numbers.add(number);
  }
  return numbers;
}

/** Преди записа: проверява авансите от редовете на документа и запомня сметката на всички засегнати. */
export async function touchedAdvances(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: InvoiceInput,
  replacedId?: string,
): Promise<TouchedAdvance[]> {
  const own = input.typeCode === '381' ? null : deductions(input); // 381 връща приспаднатото
  const touched: TouchedAdvance[] = [];
  for (const number of await touchedNumbers(tx, organizationId, input, replacedId)) {
    const advance = await tx.document.findFirst({
      where: { organizationId, number },
      select: { id: true, typeCode: true, status: true, input: true },
    });
    if (!advance) continue;
    const issued = ['386', '380'].includes(advance.typeCode) && advance.status === 'ISSUED';
    if (own?.has(number)) {
      if (input.typeCode === '386') onlyInFinal();
      if (!issued) notIssuedAdvance();
      const paid = InvoiceInputSchema.parse(advance.input);
      if (!sameBuyer(paid.buyer, input.buyer)) otherBuyer();
      if (paid.currency !== input.currency) otherCurrency();
    }
    if (!issued) continue;
    const target = { id: advance.id, number, input: advance.input };
    touched.push({ ...target, over: overdrawn(await advanceUse(tx, organizationId, target)) });
  }
  return touched;
}

/** „ДДС 20 %“, а без начислен данък — и категорията по EN 16931. */
function vatLabel({ category, rate }: Group): string {
  if (category === 'S' && rate) return `ДДС ${toPlain(rate)} %`;
  return `ДДС 0 %, категория ${category}`;
}
const vatLabelEn = (group: Group) =>
  vatLabel(group).replace('ДДС', 'VAT').replace(' %', '%').replace('категория', 'category');

/** След записа (и след анулирането на заменения документ) — грешката връща цялата транзакция. */
export async function assertAdvanceLimits(
  tx: Prisma.TransactionClient,
  organizationId: string,
  input: InvoiceInput,
  touched: TouchedAdvance[],
): Promise<void> {
  for (const advance of touched) {
    const use = await advanceUse(tx, organizationId, advance);
    for (const [key, over] of overdrawn(use)) {
      if (cmp(over, advance.over.get(key) ?? ZERO) <= 0) continue;
      const amount = `${toFixed(use.base.get(key)?.taxable ?? ZERO, 2)} ${input.currency}`;
      const group = use.used.get(key)!;
      const [bg, en] = isNote(input.typeCode)
        ? [
            'авансът вече е приспаднат във фактура. Първо коригирайте нея.',
            'the advance is already deducted in an invoice. Correct that invoice first.',
          ]
        : [
            'вече е приспаднат в друга фактура, редът е за повече или е с друга ставка. Махнете реда за приспадане или поправете сумата и ставката.',
            'it is already deducted in another invoice, the line is too large or has a different rate. Remove the deduction line or correct the amount and the rate.',
          ];
      reject(
        `По аванс № ${advance.number} (${vatLabel(group)}) се приспада повече от основата му (${amount}) — ${bg}`,
        `More than the base (${amount}) of prepayment invoice No. ${advance.number} (${vatLabelEn(group)}) is deducted — ${en}`,
      );
    }
  }
}
