import { prisma } from '../db.js';
import { DAY } from '../time.js';
import { dueDay, overdueSince } from '../verification/sla.js';
import { ownershipReviewQueue } from '../accounts/ownership.js';

/** Колко реда се показват директно под всеки брой на таблото. */
const TOP = 3;

/**
 * „Чака Вас“ на мастър таблото: всяка опашка е един брой и една заявка за първите редове (без N+1) —
 * проверки за решение (със срока им), банкови преводи за план, собственици и пълномощни за
 * потвърждаване, плащания за преглед, писма с грешка и интеграции с неуспешна проверка.
 */
export async function adminQueue(now = new Date()) {
  const submitted = { status: 'SUBMITTED' as const };
  const transfers = {
    provider: 'MANUAL' as const,
    status: 'PENDING' as const,
    planCode: { not: null },
  };
  const pending = { status: 'PENDING' as const };
  const review = { status: 'FAILED' as const, paidAt: { not: null } };
  const failed = { status: 'FAILED' as const };
  const org = { select: { legalName: true } };
  const [
    verifications,
    verificationCount,
    payments,
    paymentCount,
    staleTransfers,
    owners,
    mandates,
    mandateCount,
    reviews,
    reviewCount,
    mails,
    mailCount,
    integrations,
  ] = await Promise.all([
    prisma.verificationRequest.findMany({
      where: submitted,
      orderBy: { createdAt: 'asc' },
      take: TOP,
      select: { id: true, createdAt: true, organization: org },
    }),
    prisma.verificationRequest.count({ where: submitted }),
    prisma.payment.findMany({
      where: transfers,
      orderBy: { createdAt: 'asc' },
      take: TOP,
      select: {
        id: true,
        reference: true,
        amountCents: true,
        currency: true,
        createdAt: true,
        organization: org,
      },
    }),
    prisma.payment.count({ where: transfers }),
    // Преводи, чакащи над 3 дни: фактурата се издава до 5 дни от получаването (чл. 113, ал. 4 ЗДДС).
    prisma.payment.count({
      where: { ...transfers, createdAt: { lt: new Date(now.getTime() - 3 * DAY) } },
    }),
    ownershipReviewQueue(TOP),
    prisma.clientMandate.findMany({
      where: pending,
      orderBy: { createdAt: 'asc' },
      take: TOP,
      select: { id: true, createdAt: true, firm: org, client: org },
    }),
    prisma.clientMandate.count({ where: pending }),
    prisma.payment.findMany({
      where: review,
      orderBy: { createdAt: 'asc' },
      take: TOP,
      select: { id: true, reference: true, organization: org },
    }),
    prisma.payment.count({ where: review }),
    prisma.notification.findMany({
      where: failed,
      orderBy: { createdAt: 'desc' },
      take: TOP,
      select: { id: true, kind: true, createdAt: true },
    }),
    prisma.notification.count({ where: failed }),
    prisma.integration.findMany({
      where: { lastCheckOk: false },
      select: { code: true, lastCheckAt: true },
    }),
  ]);
  const oldest = verifications[0]?.createdAt;
  return {
    verifications: {
      count: verificationCount,
      due: oldest ? dueDay(oldest) : null,
      items: verifications.map((v) => ({
        ...v,
        due: dueDay(v.createdAt),
        overdue: overdueSince(v.createdAt, now),
      })),
    },
    transfers: { count: paymentCount, stale: staleTransfers, items: payments },
    owners,
    mandates: { count: mandateCount, items: mandates },
    reviews: { count: reviewCount, items: reviews },
    mails: { count: mailCount, items: mails },
    integrations: { count: integrations.length, items: integrations },
  };
}
