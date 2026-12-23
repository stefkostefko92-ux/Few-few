import { prisma } from '../db.js';
import { audit } from '../audit.js';
import { kickOutbox } from '../mail/outbox.js';
import type { BillingError } from './billing-core.js';

/**
 * Платено с карта, но фактурата за плана не може да се издаде (одит 2, №13): данните на доставчика или на
 * клиента не минават проверките, серията е изчерпана или доставчик няма. Поръчката остава PENDING — след
 * поправката я активира проверката на висящите (до 48 часа) или бутонът „Провери в Revolut“. Мастърите
 * научават веднага, веднъж на плащане: под заключване на реда, по записа в одита.
 */
export async function noticeInvoiceBlocked(
  paymentId: string,
  paidAt: Date,
  error: BillingError,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paymentId} FOR UPDATE`;
    const payment = await tx.payment.findUniqueOrThrow({
      where: { id: paymentId },
      select: {
        status: true,
        organizationId: true,
        amountCents: true,
        currency: true,
        organization: { select: { legalName: true } },
      },
    });
    if (payment.status !== 'PENDING' && payment.status !== 'CANCELLED') return;
    const action = 'billing.payment.invoiceRejected';
    if (await tx.auditLog.findFirst({ where: { action, targetId: paymentId } })) return;
    await audit(tx, {
      actorId: null,
      organizationId: payment.organizationId,
      action,
      targetType: 'Payment',
      targetId: paymentId,
      details: { reason: error.code, rules: error.rules.join(', ') },
    });
    const masters = await tx.user.findMany({
      where: { platformRole: 'MASTER', disabledAt: null },
      select: { email: true },
    });
    await tx.notification.createMany({
      data: masters.map((m) => ({
        kind: 'master.planInvoice',
        toEmail: m.email,
        payload: {
          paymentId,
          legalName: payment.organization.legalName,
          amountCents: payment.amountCents,
          currency: payment.currency,
          paidAt: paidAt.toISOString(),
          rules: error.rules,
        },
      })),
    });
  });
  kickOutbox();
}
