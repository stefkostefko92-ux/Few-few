import type { AcceptanceSubject } from '@prisma/client';
import { CONTRACT_VERSION } from '../contract/document.js';
import type { Tx } from '../http/deps.js';

/** Доказателството за приемането се пази 5 години след края на договора (условия т. 9.2; чл. 110 ЗЗД). */
export const ACCEPTANCE_KEEP_YEARS = 5;

/**
 * Записва приемането на действащата версия при включване на функция (условия т. 8.3): фирмата, данъчният номер,
 * името на приелия, версията и часа — отделно от записа на функцията, за да остане след изключването и изтриването.
 */
export async function recordAcceptance(
  tx: Tx,
  input: { companyId: string; userId: string; subject: AcceptanceSubject; at: Date },
): Promise<void> {
  const [company, user] = await Promise.all([
    tx.company.findUniqueOrThrow({
      where: { id: input.companyId },
      select: { name: true, legalName: true, vatNumber: true, taxCode: true },
    }),
    tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { name: true } }),
  ]);
  await tx.contractAcceptance.create({
    data: {
      companyRef: input.companyId,
      companyName: (company.legalName ?? company.name).trim(),
      companyTaxId: company.vatNumber ?? company.taxCode ?? null,
      subject: input.subject,
      contractVersion: CONTRACT_VERSION,
      acceptedAt: input.at,
      acceptedByName: user.name,
    },
  });
}

/**
 * При изтриването на фирмата: срокът на доказателствата започва да тече — приеманията и известията по т. 8.2
 * (SPEC инв. 110).
 */
export async function startAcceptanceDeadline(tx: Tx, companyId: string, now: Date): Promise<void> {
  const purgeAt = new Date(now);
  purgeAt.setUTCFullYear(purgeAt.getUTCFullYear() + ACCEPTANCE_KEEP_YEARS);
  const where = { companyRef: companyId, purgeAt: null };
  await tx.contractAcceptance.updateMany({ where, data: { purgeAt } });
  await tx.contractNoticeDelivery.updateMany({ where, data: { purgeAt } });
}
