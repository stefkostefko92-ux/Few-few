import type { Trip } from '@prisma/client';
import { adrWarnings, isAdrTrip, type AdrWarning } from '../domain/adr.js';
import type { Tx } from '../http/deps.js';
import type { PrismaClient } from '@prisma/client';

/**
 * ADR в детайла на курса (SPEC инв. 101): предупрежденията и отметките на превозвача. Сроковете са последните
 * по субект (подновеният срок отменя изтеклия); без ADR курс — null.
 */

export interface AdrView {
  warnings: AdrWarning[];
  check: {
    document: boolean;
    instructions: boolean;
    equipment: boolean;
    at: Date | null;
    byId: string | null;
  };
}

const day = (d: Date): string => d.toISOString().slice(0, 10);

export async function adrView(
  db: PrismaClient | Tx,
  trip: Pick<
    Trip,
    | 'companyId'
    | 'date'
    | 'driverId'
    | 'vehicleId'
    | 'trailerId'
    | 'adrDocument'
    | 'adrInstructions'
    | 'adrEquipment'
    | 'adrCheckedAt'
    | 'adrCheckedById'
  >,
  stops: readonly { kind: string; dangerousGoods: string | null }[],
): Promise<AdrView | null> {
  if (!isAdrTrip(stops)) return null;
  const subjects = [
    trip.driverId ? { driverId: trip.driverId, kind: 'ADR_AUTISTA' as const } : null,
    trip.vehicleId ? { vehicleId: trip.vehicleId, kind: 'ADR_VEICOLO' as const } : null,
    trip.trailerId ? { trailerId: trip.trailerId, kind: 'ADR_VEICOLO' as const } : null,
  ].filter((s) => s !== null);
  const rows = subjects.length
    ? await db.deadline.findMany({
        where: { companyId: trip.companyId, OR: subjects },
        select: { driverId: true, vehicleId: true, trailerId: true, dueOn: true },
      })
    : [];
  const latest = (pick: (r: (typeof rows)[number]) => boolean): string[] => {
    const days = rows.filter(pick).map((r) => day(r.dueOn));
    return days.length ? [days.sort().at(-1)!] : [];
  };
  const check = {
    document: trip.adrDocument,
    instructions: trip.adrInstructions,
    equipment: trip.adrEquipment,
  };
  return {
    warnings: adrWarnings({
      date: day(trip.date),
      hasDriver: trip.driverId !== null,
      driverCertDueOn: latest((r) => r.driverId !== null),
      vehicleCertDueOn: [
        ...latest((r) => r.vehicleId !== null),
        ...latest((r) => r.trailerId !== null),
      ],
      check: trip.adrCheckedAt ? check : null,
    }),
    check: { ...check, at: trip.adrCheckedAt, byId: trip.adrCheckedById },
  };
}
