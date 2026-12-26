import type { Prisma } from '@prisma/client';
import { calculate, groupKey, type VatBreakdown } from '../einvoice/calculate.js';
import { add, isNegative, isZero, neg, type Dec } from '../einvoice/decimal.js';
import { InvoiceInputSchema, type InvoiceInput } from '../einvoice/model.js';
import { advanceLineNumber, referrers } from './references.js';

/**
 * Сметката на един аванс по категория и ставка: основата му с известията към него срещу приспаднатото в
 * издадените документи. По ставка, не общо — ред с друга ставка намалява друг данък (ревю, 23.12.2026).
 */
export type Group = Pick<VatBreakdown, 'category' | 'rate' | 'taxable'>;
export type Groups = Map<string, Group>;

export const isNote = (typeCode: string) => typeCode === '381' || typeCode === '383';

function addGroup(groups: Groups, { category, rate, taxable }: Group, sign: 1 | -1 = 1): void {
  const key = groupKey(category, rate);
  const amount: Dec = sign === 1 ? taxable : neg(taxable);
  const had = groups.get(key);
  groups.set(key, { category, rate, taxable: had ? add(had.taxable, amount) : amount });
}

function addAll(groups: Groups, from: Iterable<Group>, sign: 1 | -1 = 1): void {
  for (const group of from) addGroup(groups, group, sign);
}

/** Приспаднатото в документа по номер на авансова фактура. */
export function deductions(input: InvoiceInput): Map<string, Groups> {
  const found = new Map<string, Groups>();
  for (const { index, net, category, rate } of calculate(input).lines) {
    const number = advanceLineNumber(input.lines[index]!.name);
    if (!number || !isNegative(net)) continue;
    const groups = found.get(number) ?? new Map<string, Group>();
    addGroup(groups, { category, rate, taxable: neg(net) });
    found.set(number, groups);
  }
  return found;
}

type Related = { id: string; number: string; typeCode: string; input: InvoiceInput; line?: Groups };
const allZero = (groups: Groups) => [...groups.values()].every((group) => isZero(group.taxable));

/**
 * Окончателните, които вече не държат аванса: известията към тях свеждат сумата им до нула по всяка ставка
 * или връщат с реда точно приспаднатото. Фактура за 0,00 (изцяло платена с аванса) се освобождава само по
 * реда — всяко известие с нулев сбор би я „покрило“. Известие към няколко фактури не се дели между тях,
 * затова не освобождава.
 */
async function releasedInvoices(
  tx: Prisma.TransactionClient,
  invoices: Related[],
  advanceNumber: string,
): Promise<Set<string>> {
  const notes = await tx.document.findMany({
    where: {
      precedingId: { in: invoices.map((invoice) => invoice.id) },
      status: 'ISSUED',
      typeCode: { in: ['381', '383'] },
    },
    select: { precedingId: true, typeCode: true, input: true },
  });
  const released = new Set<string>();
  for (const invoice of invoices) {
    const own = notes
      .filter((note) => note.precedingId === invoice.id)
      .map((note) => ({ ...note, input: InvoiceInputSchema.parse(note.input) }));
    if (own.length === 0 || own.some((note) => note.input.precedingInvoices.length > 1)) continue;
    const amount: Groups = new Map();
    addAll(amount, calculate(invoice.input).breakdown);
    const forNothing = allZero(amount);
    const deducted: Groups = new Map(invoice.line);
    for (const note of own) {
      const sign = note.typeCode === '383' ? 1 : -1;
      addAll(amount, calculate(note.input).breakdown, sign);
      addAll(deducted, deductions(note.input).get(advanceNumber)?.values() ?? [], sign);
    }
    if ((!forNothing && allZero(amount)) || (invoice.line && allZero(deducted))) {
      released.add(invoice.number);
    }
  }
  return released;
}

export interface AdvanceUse {
  base: Groups;
  used: Groups;
  /** Приспаднат е в издадена фактура, която още го държи. */
  deducted: boolean;
  /** Има известие към самия аванс. */
  corrected: boolean;
}

export async function advanceUse(
  tx: Prisma.TransactionClient,
  organizationId: string,
  advance: { id: string; number: string; input: Prisma.JsonValue },
  exceptId?: string,
): Promise<AdvanceUse> {
  const related = (await referrers(tx, organizationId, advance, exceptId)).map((document) => {
    const input = InvoiceInputSchema.parse(document.input);
    const line = deductions(input).get(advance.number);
    return { ...document, input, ...(line ? { line } : {}) };
  });
  const toAdvance = related.filter(
    ({ typeCode, input }) =>
      isNote(typeCode) && input.precedingInvoices.some((ref) => ref.number === advance.number),
  );
  const invoices = related.filter(
    ({ typeCode, line }) => typeCode === '380' || (!isNote(typeCode) && line),
  );
  const released = await releasedInvoices(tx, invoices, advance.number);

  const base: Groups = new Map();
  addAll(base, calculate(InvoiceInputSchema.parse(advance.input)).breakdown);
  for (const note of toAdvance) {
    // Старо известие и към друга фактура: частта за аванса не се знае — намалява го, не го увеличава.
    if (note.typeCode === '383' && note.input.precedingInvoices.length > 1) continue;
    addAll(base, calculate(note.input).breakdown, note.typeCode === '383' ? 1 : -1);
  }
  const used: Groups = new Map();
  for (const document of related) {
    if (!document.line || toAdvance.includes(document)) continue;
    const { precedingInvoices: refs } = document.input;
    const free = isNote(document.typeCode)
      ? refs.length === 1 && released.has(refs[0]!.number)
      : released.has(document.number);
    // Кредитно известие с реда връща приспаднатото; фактура и дебитно известие го добавят.
    if (!free) addAll(used, document.line.values(), document.typeCode === '381' ? -1 : 1);
  }
  return {
    base,
    used,
    deducted: invoices.some((invoice) => !released.has(invoice.number)),
    corrected: toAdvance.length > 0,
  };
}
