import type { PrismaClient } from '@prisma/client';
import type { Tx } from '../http/deps.js';

/**
 * Лимитът на шофьорите в момента (SPEC инв. 66): този на платения период, който тече сега; извън платен период —
 * този на фирмата (проба, ръчно удължаване, инв. 65). Купен период напред не сменя днешния лимит — нито нагоре
 * (по-голям план за 1 месец не отключва 11-те вече платени), нито надолу.
 */
const running = (now: Date) => ({
  status: 'COMPLETED' as const,
  periodFrom: { lte: now },
  periodTo: { gt: now },
});

export async function driverCap(
  db: PrismaClient | Tx,
  companyId: string,
  now: Date,
): Promise<number | null> {
  const paid = await db.payment.findFirst({
    where: { companyId, ...running(now) },
    orderBy: { completedAt: 'desc' },
    select: { maxDrivers: true },
  });
  if (paid) return paid.maxDrivers;
  const c = await db.company.findUniqueOrThrow({
    where: { id: companyId },
    select: { maxDrivers: true },
  });
  return c.maxDrivers;
}

/** Същото за списък от фирми — една заявка за всички (мастър панелът). */
export async function driverCaps(
  db: PrismaClient,
  companies: { id: string; maxDrivers: number | null }[],
  now: Date,
): Promise<Map<string, number | null>> {
  const paid = await db.payment.findMany({
    where: { companyId: { in: companies.map((c) => c.id) }, ...running(now) },
    orderBy: { completedAt: 'asc' },
    select: { companyId: true, maxDrivers: true },
  });
  const out = new Map(companies.map((c) => [c.id, c.maxDrivers]));
  for (const p of paid) if (p.companyId) out.set(p.companyId, p.maxDrivers);
  return out;
}
