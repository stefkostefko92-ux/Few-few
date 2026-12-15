import type { Prisma, PrismaClient } from '@prisma/client';
import {
  fuelOf,
  quarterOf,
  type ContractRef,
  type FuelResult,
  type IncidenceRef,
} from './fuel-quota.js';
import type { InvoiceRow } from './view.js';

/**
 * Делът на горивото на всеки ред сега (SPEC инв. 90): договорите на клиента, датите на курсовете и стойностите
 * на MIT от базата → чистата `fuelOf`. Черновата го показва, издаването го записва.
 */

type Db = PrismaClient | Prisma.TransactionClient;
const iso = (d: Date): string => d.toISOString().slice(0, 10);

export async function fuelPreview(db: Db, inv: InvoiceRow): Promise<Map<string, FuelResult>> {
  const tripIds = inv.lines.flatMap((l) => (l.tripId ? [l.tripId] : []));
  const trips = tripIds.length
    ? await db.trip.findMany({
        where: { id: { in: tripIds }, companyId: inv.companyId },
        select: { id: true, date: true },
      })
    : [];
  const dateOf = new Map(trips.map((t) => [t.id, iso(t.date)]));
  const contracts: ContractRef[] = inv.customerId
    ? (
        await db.transportContract.findMany({
          where: { customerId: inv.customerId, companyId: inv.companyId },
          select: { validFrom: true, written: true },
        })
      ).map((c) => ({ validFrom: iso(c.validFrom), written: c.written }))
    : [];
  const years = [...new Set([...dateOf.values()].map((d) => quarterOf(d).year))];
  const incidences: IncidenceRef[] = years.length
    ? await db.fuelIncidence.findMany({
        where: { year: { in: years } },
        select: { year: true, quarter: true, fuelClass: true, minBp: true },
      })
    : [];
  return new Map(
    inv.lines.map((l) => [
      l.id,
      fuelOf(
        {
          tripDate: l.tripId ? (dateOf.get(l.tripId) ?? null) : null,
          baseCents: l.quantity * l.unitPriceCents,
          fuelClass: l.fuelClass,
        },
        contracts,
        incidences,
      ),
    ]),
  );
}
