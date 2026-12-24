import type { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { audit } from '../audit.js';
import type { OrgAccess } from '../auth/guards.js';
import { orgHasFeature } from '../billing/entitlements.js';
import { recordPaymentInTx, removePaymentInTx } from '../documents/payments.js';
import { BANK_NOTE, BANK_NOTE_REF } from '../system-text.js';

/**
 * Сверката с банката (SPEC 54): внесените постъпления (import.ts) → предложение по номер на
 * фактура в основанието и остатъка → потвърждение от човек → плащане по документа (`source: BANK`) в
 * същата транзакция. Пропускане и отмяна. Само с план `bank-matching`; пише, който може да издава.
 */
export class ReconcileError extends Error {
  constructor(readonly code: 'feature' | 'duplicate' | 'notFound' | 'state' | 'currency') {
    super(code);
  }
}

/** Сверката е по план — и импортът, и свързването, пропускането и отмяната. */
export async function requireBankFeature(access: OrgAccess): Promise<void> {
  const allowed = await orgHasFeature(access.organizationId, 'bank-matching', {
    viaFirmId: access.viaFirmId,
  });
  if (!allowed) throw new ReconcileError('feature');
}

async function lockLine(tx: Prisma.TransactionClient, organizationId: string, id: string) {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "BankLine" WHERE "id" = ${id} AND "organizationId" = ${organizationId}
    FOR UPDATE`;
  if (rows.length !== 1) throw new ReconcileError('notFound');
  return tx.bankLine.findUniqueOrThrow({ where: { id } });
}

/** Потвърждение: редът става плащане по документа (номерът — от предложението или въведен). */
export async function matchLine(
  access: OrgAccess,
  actorId: string,
  lineId: string,
  documentNumber: string,
): Promise<void> {
  const number = documentNumber.trim().padStart(10, '0');
  await requireBankFeature(access);
  await prisma.$transaction(async (tx) => {
    const line = await lockLine(tx, access.organizationId, lineId);
    if (line.status !== 'NEW') throw new ReconcileError('state');
    const doc = await tx.document.findFirst({
      where: { organizationId: access.organizationId, number },
      select: { id: true, currency: true },
    });
    if (!doc) throw new ReconcileError('notFound');
    if (doc.currency !== line.currency) throw new ReconcileError('currency');
    const { paymentId } = await recordPaymentInTx(tx, {
      organizationId: access.organizationId,
      documentId: doc.id,
      amountCents: line.amountCents,
      paidOn: line.bookingDate.toISOString().slice(0, 10),
      source: 'BANK',
      note: line.bankRef ? `${BANK_NOTE_REF}${line.bankRef}` : BANK_NOTE,
      actorId,
    });
    await tx.bankLine.update({
      where: { id: line.id },
      data: { status: 'MATCHED', documentPaymentId: paymentId, decidedAt: new Date() },
    });
  });
}

export async function ignoreLine(
  access: OrgAccess,
  actorId: string,
  lineId: string,
): Promise<void> {
  await requireBankFeature(access);
  await prisma.$transaction(async (tx) => {
    const line = await lockLine(tx, access.organizationId, lineId);
    if (line.status !== 'NEW') throw new ReconcileError('state');
    await tx.bankLine.update({
      where: { id: line.id },
      data: { status: 'IGNORED', decidedAt: new Date() },
    });
    await audit(tx, {
      actorId,
      organizationId: access.organizationId,
      action: 'bank.line.ignored',
      targetType: 'BankLine',
      targetId: line.id,
    });
  });
}

/** Отмяна: свързаният ред — плащането се маха от документа; пропуснатият — пак „нов“. */
export async function undoLine(access: OrgAccess, actorId: string, lineId: string): Promise<void> {
  await requireBankFeature(access);
  await prisma.$transaction(async (tx) => {
    const line = await lockLine(tx, access.organizationId, lineId);
    if (line.status === 'IGNORED') {
      await tx.bankLine.update({
        where: { id: line.id },
        data: { status: 'NEW', decidedAt: null },
      });
      await audit(tx, {
        actorId,
        organizationId: access.organizationId,
        action: 'bank.line.restored',
        targetType: 'BankLine',
        targetId: line.id,
      });
      return;
    }
    if (line.status !== 'MATCHED' || !line.documentPaymentId) throw new ReconcileError('state');
    const payment = await tx.documentPayment.findUniqueOrThrow({
      where: { id: line.documentPaymentId },
      select: { id: true, documentId: true },
    });
    await removePaymentInTx(tx, {
      organizationId: access.organizationId,
      documentId: payment.documentId,
      paymentId: payment.id,
      actorId,
      source: 'BANK',
    });
  });
}

/**
 * „Изтрий извлечението“: несвързаните редове си отиват; свързаните остават без наредителя, сметката и
 * основанието — ключът им пази от повторно внасяне на същия превод (иначе той пак е „нов“ и се свързва
 * втори път; ревюто на Кодаджията). Извлечението остава, докато има свързани редове (отпечатъкът му спира
 * същия файл). Плащанията по документите (счетоводният запис) остават.
 */
export async function deleteStatement(
  access: OrgAccess,
  actorId: string,
  statementId: string,
): Promise<{ removed: number; kept: number }> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "BankStatement"
      WHERE "id" = ${statementId} AND "organizationId" = ${access.organizationId} FOR UPDATE`;
    if (found.length !== 1) throw new ReconcileError('notFound');
    const removed = await tx.bankLine.deleteMany({
      where: { statementId, status: { not: 'MATCHED' } },
    });
    const kept = await tx.bankLine.updateMany({
      where: { statementId, status: 'MATCHED' },
      data: { counterparty: null, counterpartyIban: null, remittance: '' },
    });
    if (kept.count === 0) await tx.bankStatement.delete({ where: { id: statementId } });
    await audit(tx, {
      actorId,
      organizationId: access.organizationId,
      action: 'bank.statement.deleted',
      targetType: 'BankStatement',
      targetId: statementId,
      details: { removed: removed.count, kept: kept.count },
    });
    return { removed: removed.count, kept: kept.count };
  });
}
