import { prisma } from '../db.js';
import { feature, FEATURES, type FeatureCode } from '../features.js';
import { monthUsage, seatsTaken } from './entitlements.js';

/**
 * „Какво имам и колко ползвам“ и „какво печеля при смяна“ за страницата „План“. Само за показване: таваните
 * ги налага entitlements.ts, а цената смята orders.ts. Функция, която още не е налична (`planned`,
 * `review`), не се обещава тук.
 */
export async function planUsage(organizationId: string) {
  const now = new Date();
  const [org, subscription, month, seats, clients] = await Promise.all([
    prisma.organization.findUniqueOrThrow({
      where: { id: organizationId },
      select: { kind: true },
    }),
    prisma.subscription.findFirst({
      where: { organizationId, status: 'ACTIVE' },
      orderBy: { createdAt: 'desc' },
      select: { plan: true },
    }),
    monthUsage(organizationId),
    seatsTaken(prisma, organizationId, now),
    prisma.clientMandate.count({
      where: { firmId: organizationId, status: { in: ['PENDING', 'ACTIVE'] } },
    }),
  ]);
  const plans = await prisma.plan.findMany({
    where: {
      isActive: true,
      isPublic: true,
      audience: org.kind === 'ACCOUNTING_FIRM' ? 'ACCOUNTANT' : 'COMPANY',
    },
    orderBy: { sortOrder: 'asc' },
  });
  const current = subscription?.plan ?? null;
  const known = new Set<string>(FEATURES.map((f) => f.code));
  const live = (codes: readonly string[]) =>
    codes.filter(
      (code): code is FeatureCode =>
        known.has(code) && feature(code as FeatureCode).status === 'live',
    );
  const have = new Set(live(current?.features ?? []));
  return {
    documents: month,
    users: { taken: seats, limit: current?.maxUsers ?? null },
    clients:
      org.kind === 'ACCOUNTING_FIRM'
        ? { taken: clients, included: current?.includedClientCompanies ?? null }
        : null,
    compare: plans
      .filter((plan) => plan.code !== current?.code)
      .map((plan) => ({
        name: { bg: plan.nameBg, en: plan.nameEn },
        monthlyCents: plan.priceMonthlyCents,
        maxUsers: plan.maxUsers,
        documents: plan.monthlyDocumentSoftLimit,
        gains: live(plan.features).filter((code) => !have.has(code)),
      }))
      .filter((plan) => plan.gains.length > 0),
  };
}
