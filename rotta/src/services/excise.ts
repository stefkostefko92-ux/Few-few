import type { PrismaClient } from '@prisma/client';
import { exciseEstimate, quarterRange, type ExciseReport } from '../domain/excise.js';
import { dbDate, isoDate } from '../domain/worktime/time.js';

/**
 * Данните за справката за акциза (SPEC инв. 103): камионите, зарежданията от тримесечието, ставките на ADM и
 * показанията на таблото от курсовете от година преди него до края му.
 */
export async function loadExciseReport(
  db: PrismaClient,
  companyId: string,
  year: number,
  quarter: number,
): Promise<ExciseReport> {
  const q = quarterRange(year, quarter);
  const from = dbDate(q.from);
  const to = dbDate(q.to);
  const [vehicles, tx, rates, trips] = await Promise.all([
    db.vehicle.findMany({
      where: { companyId },
      select: { id: true, plate: true, massKg: true, euroClass: true },
    }),
    db.vehicleTx.findMany({
      where: { companyId, kind: 'FUEL', day: { gte: from, lte: to } },
      select: { vehicleId: true, day: true, ml: true, product: true, country: true },
    }),
    db.exciseRefundRate.findMany({
      where: { fromDate: { lte: to }, toDate: { gte: from } },
      select: { fromDate: true, toDate: true, centsPer1000L: true },
    }),
    // Показанията до края на тримесечието: последното преди него е началото.
    db.trip.findMany({
      where: {
        companyId,
        vehicleId: { not: null },
        // Година назад стига за последното показание преди тримесечието.
        date: { gte: new Date(from.getTime() - 366 * 86_400_000), lte: to },
        OR: [{ odometerStartKm: { not: null } }, { odometerEndKm: { not: null } }],
      },
      select: { vehicleId: true, date: true, odometerStartKm: true, odometerEndKm: true },
    }),
  ]);
  const readings = trips.flatMap((t) =>
    [t.odometerStartKm, t.odometerEndKm]
      .filter((km): km is number => km !== null)
      .map((km) => ({ vehicleId: t.vehicleId!, date: isoDate(t.date), km })),
  );
  return exciseEstimate({
    year,
    quarter,
    vehicles,
    tx: tx.map((t) => ({
      vehicleId: t.vehicleId,
      day: isoDate(t.day),
      ml: t.ml ?? 0,
      product: t.product ?? 'OTHER',
      country: t.country,
    })),
    rates: rates.map((r) => ({
      from: isoDate(r.fromDate),
      to: isoDate(r.toDate),
      centsPer1000L: r.centsPer1000L,
    })),
    readings,
  });
}
