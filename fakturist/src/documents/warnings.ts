import { prisma } from '../db.js';
import {
  calculate,
  InvoiceInputSchema,
  validateDocument,
  type InvoiceInput,
  type Issue,
} from '../einvoice/index.js';
import { issueChecks } from './issue-checks.js';
import { issueSettings } from './issue-settings.js';
import { noteWarnings } from './preceding.js';

/**
 * Предупрежденията по току-що издаден документ (закъсняло издаване, падеж преди датата, непознат номер на
 * фактура…): не спират издаването, но човекът трябва да ги види веднага — докато документът още може да се
 * замени, преди да е стигнал до получателя.
 */
export async function issuedWarnings(document: {
  id: string;
  organizationId: string;
  taxInclusiveCents: bigint;
  input: unknown;
}): Promise<Issue[]> {
  const parsed = InvoiceInputSchema.safeParse(document.input);
  if (!parsed.success) return [];
  const input: InvoiceInput = parsed.data;
  const settings = await issueSettings();
  const calc = calculate(input);
  const rules = validateDocument(input, calc, {
    profile: settings.profile,
    issueDeadlineDays: settings.deadlineDays,
    requireBankAccount: settings.requireBankAccount,
  });
  const notes = await noteWarnings(
    prisma,
    document.organizationId,
    input,
    document.taxInclusiveCents,
    document.id,
  );
  return [...rules, ...issueChecks(input, calc), ...notes].filter((i) => i.severity === 'warning');
}
