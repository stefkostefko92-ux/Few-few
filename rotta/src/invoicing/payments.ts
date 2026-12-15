import type { Prisma, PrismaClient } from '@prisma/client';
import { amountDueCents, paidAtOf } from '../domain/payments.js';
import { dbDate, isoDate } from '../domain/worktime/time.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { audit } from '../services/audit.js';

/**
 * Плащанията по издадена фактура (SPEC инв. 95). Фактурата се заключва (`FOR UPDATE`) при добавяне и триене, така
 * че две едновременни плащания не минават дължимото. `paidAt` се извежда наново след всяка промяна.
 */

type Tx = Prisma.TransactionClient;

async function lockInvoice(tx: Tx, companyId: string, id: string): Promise<void> {
  const locked = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "Invoice"
    WHERE "id" = ${id}::uuid AND "companyId" = ${companyId}::uuid
    FOR UPDATE`;
  if (!locked.length) throw notFound();
}

/** `paidAt` от редовете: датата на последното плащане, когато сборът стигне дължимото. */
async function refreshPaidAt(tx: Tx, invoiceId: string): Promise<void> {
  const inv = await tx.invoice.findUniqueOrThrow({
    where: { id: invoiceId },
    select: {
      totalCents: true,
      taxableCents: true,
      splitPayment: true,
      payments: { select: { paidOn: true, amountCents: true } },
    },
  });
  const paidOn = paidAtOf(
    inv.payments.map((p) => ({ paidOn: isoDate(p.paidOn), amountCents: p.amountCents })),
    amountDueCents(inv),
  );
  await tx.invoice.update({
    where: { id: invoiceId },
    data: { paidAt: paidOn ? dbDate(paidOn) : null },
  });
}

export async function addInvoicePayment(
  db: PrismaClient,
  input: {
    companyId: string;
    invoiceId: string;
    userId: string;
    paidOn: string;
    amountCents: number;
    note: string | null;
    today: string;
  },
): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockInvoice(tx, input.companyId, input.invoiceId);
    const inv = await tx.invoice.findUniqueOrThrow({
      where: { id: input.invoiceId },
      select: {
        status: true,
        issueDate: true,
        totalCents: true,
        taxableCents: true,
        splitPayment: true,
        payments: { select: { amountCents: true } },
      },
    });
    if (inv.status !== 'ISSUED') throw conflict('NOT_ISSUED');
    if (input.paidOn > input.today) throw new HttpError(400, 'FUTURE_DATE');
    if (input.paidOn < isoDate(inv.issueDate)) throw new HttpError(400, 'BEFORE_ISSUE');
    const paid = inv.payments.reduce((s, p) => s + p.amountCents, 0);
    if (paid + input.amountCents > amountDueCents(inv)) throw conflict('OVERPAID');
    const row = await tx.invoicePayment.create({
      data: {
        companyId: input.companyId,
        invoiceId: input.invoiceId,
        paidOn: dbDate(input.paidOn),
        amountCents: input.amountCents,
        note: input.note,
        createdById: input.userId,
      },
    });
    await refreshPaidAt(tx, input.invoiceId);
    await audit(tx, {
      companyId: input.companyId,
      action: 'invoice.payment.add',
      entity: 'Invoice',
      entityId: input.invoiceId,
      actorUserId: input.userId,
      meta: { paymentId: row.id },
    });
  });
}

export async function deleteInvoicePayment(
  db: PrismaClient,
  input: { companyId: string; invoiceId: string; paymentId: string; userId: string },
): Promise<void> {
  await db.$transaction(async (tx) => {
    await lockInvoice(tx, input.companyId, input.invoiceId);
    const { count } = await tx.invoicePayment.deleteMany({
      where: { id: input.paymentId, invoiceId: input.invoiceId, companyId: input.companyId },
    });
    if (count === 0) throw notFound();
    await refreshPaidAt(tx, input.invoiceId);
    await audit(tx, {
      companyId: input.companyId,
      action: 'invoice.payment.delete',
      entity: 'Invoice',
      entityId: input.invoiceId,
      actorUserId: input.userId,
      meta: { paymentId: input.paymentId },
    });
  });
}
