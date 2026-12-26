import { prisma } from '../db.js';

/**
 * Срокът на плащанията за план (политиката: „10 години, считано от 1 януари на годината след плащането“ —
 * чл. 12, ал. 1 ЗСч; Правният Разбирач, 16.12.2026). След срока плащането губи връзката с хората (кой е
 * поръчал, кой от екипа е потвърдил превода); сумата, планът и фактурата остават — фактурата е във веригата на
 * документите ни, а плащането е част от счетоводството на фирмата. Изпълнител — `src/maintenance.ts`.
 */
export const PAYMENT_RETENTION_YEARS = 10;

/** Първият момент, от който плащане преди него е извън срока: 1 януари на (годината − 10), UTC. */
export function paymentRetentionCutoff(now: Date): Date {
  return new Date(Date.UTC(now.getUTCFullYear() - PAYMENT_RETENTION_YEARS, 0, 1));
}

export async function purgeExpiredPayments(now: Date = new Date()): Promise<{ payments: number }> {
  const cutoff = paymentRetentionCutoff(now);
  const linked = { OR: [{ createdById: { not: null } }, { confirmedById: { not: null } }] };
  const result = await prisma.payment.updateMany({
    where: {
      AND: [
        linked,
        {
          OR: [{ paidAt: { lt: cutoff } }, { paidAt: null, createdAt: { lt: cutoff } }],
        },
      ],
    },
    data: { createdById: null, confirmedById: null },
  });
  return { payments: result.count };
}
