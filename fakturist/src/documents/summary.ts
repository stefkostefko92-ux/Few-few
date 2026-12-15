import { prisma } from '../db.js';
import { sofiaToday } from '../time.js';
import { PAYABLE_TYPES } from './payments.js';

/**
 * Обобщението на „Преглед“: само четене от издадените документи на фирмата. Сумите са в евро (документ в
 * друга валута се брои в „издадени“, но не в сумите — различни валути не се събират). Кредитното известие
 * (381) се изважда. Месецът е по софийската дата на документа.
 */
export interface MonthSummary {
  /** Първият ден на месеца, `YYYY-MM-DD` (софийско време). */
  month: string;
  issued: number;
  /** Нетната сума на издадените този месец (евроцентове). */
  netCents: bigint;
  /** ДДС от издадените този месец (евроцентове, нетно). */
  vatCents: bigint;
  /** Всички неплатени (не само от месеца): сума и брой, от тях просрочени. */
  unpaidCents: bigint;
  unpaidCount: number;
  overdueCount: number;
}

function nextMonth(first: string): Date {
  const year = Number(first.slice(0, 4));
  const month = Number(first.slice(5, 7));
  return new Date(Date.UTC(year, month, 1));
}

export async function monthSummary(organizationId: string): Promise<MonthSummary> {
  const today = sofiaToday();
  const month = `${today.slice(0, 7)}-01`;
  const from = new Date(`${month}T00:00:00Z`);
  const to = nextMonth(month);
  const inMonth = { organizationId, status: 'ISSUED' as const, issueDate: { gte: from, lt: to } };
  const open = {
    organizationId,
    status: 'ISSUED' as const,
    typeCode: { in: [...PAYABLE_TYPES] },
    currency: 'EUR',
    payableCents: { gt: 0 },
    paymentState: { in: ['UNPAID' as const, 'PARTIAL' as const] },
  };
  const [issued, positive, credits, unpaid, overdue] = await Promise.all([
    prisma.document.count({ where: inMonth }),
    prisma.document.aggregate({
      where: { ...inMonth, currency: 'EUR', typeCode: { not: '381' } },
      _sum: { payableCents: true, vatCents: true },
    }),
    prisma.document.aggregate({
      where: { ...inMonth, currency: 'EUR', typeCode: '381' },
      _sum: { payableCents: true, vatCents: true },
    }),
    prisma.document.aggregate({
      where: open,
      _sum: { payableCents: true, paidCents: true },
      _count: true,
    }),
    prisma.document.count({ where: { ...open, dueDate: { lt: new Date(`${today}T00:00:00Z`) } } }),
  ]);
  return {
    month,
    issued,
    netCents: (positive._sum.payableCents ?? 0n) - (credits._sum.payableCents ?? 0n),
    vatCents: (positive._sum.vatCents ?? 0n) - (credits._sum.vatCents ?? 0n),
    unpaidCents: (unpaid._sum.payableCents ?? 0n) - (unpaid._sum.paidCents ?? 0n),
    unpaidCount: unpaid._count,
    overdueCount: overdue,
  };
}
