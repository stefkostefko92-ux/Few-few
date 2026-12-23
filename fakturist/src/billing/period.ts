import type { Prisma } from '@prisma/client';
import { sofiaToday } from '../time.js';
import { addPeriod } from './plan-invoice.js';
import type { Interval } from './billing-core.js';

/**
 * Периодът на платена поръчка. Удължава се само ПЛАТЕН период на същия план (безплатният, вкл. 100-годишният
 * на кантората, не се удължава). Гледат се и изтеклите (`PAST_DUE`): банков превод, направен преди края, но
 * потвърден след него, продължава от стария край — платените дни не се губят (одит 2, №5). Потвърден толкова
 * късно, че целият период вече е минал (ревю, 23.12.2026) — тръгва от потвърждението: клиентът е платил за него.
 */
export async function nextPeriod(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; planCode: string; interval: Interval; paidAt: Date; now: Date },
): Promise<{ start: Date; end: Date }> {
  const period = await paidPeriod(tx, input);
  if (period.end > input.now) return period;
  return { start: input.now, end: addPeriod(input.now, input.interval) };
}

async function paidPeriod(
  tx: Prisma.TransactionClient,
  input: { organizationId: string; planCode: string; interval: Interval; paidAt: Date },
): Promise<{ start: Date; end: Date }> {
  const periods = await tx.subscription.findMany({
    where: {
      organizationId: input.organizationId,
      planCode: input.planCode,
      interval: input.interval,
      payments: { some: { status: 'COMPLETED' } },
    },
    orderBy: { currentPeriodEnd: 'desc' },
    select: { status: true, currentPeriodStart: true, currentPeriodEnd: true },
  });
  const extended = periods.find(
    (p) => (p.status === 'ACTIVE' || p.status === 'PAST_DUE') && p.currentPeriodEnd > input.paidAt,
  );
  if (!extended) return { start: input.paidAt, end: addPeriod(input.paidAt, input.interval) };
  const start = extended.currentPeriodEnd;
  // Котвата: най-големият ден, от който е тръгвал период във веригата без прекъсване (31.01 → 28.02 →
  // 31.03). Най-големият — по-късият месец само намалява деня; така периодът никога не се скъсява.
  let anchor = sofiaDay(start);
  let link: Date | undefined = start;
  while (link) {
    const at: number = link.getTime();
    const previous: Date | undefined = periods.find(
      (p) => p.currentPeriodEnd.getTime() === at && p.currentPeriodStart.getTime() < at,
    )?.currentPeriodStart;
    if (previous) anchor = Math.max(anchor, sofiaDay(previous));
    link = previous;
  }
  return { start, end: addPeriod(start, input.interval, anchor) };
}

const sofiaDay = (date: Date) => Number(sofiaToday(date).slice(8, 10));
