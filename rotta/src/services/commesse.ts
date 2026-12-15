import type { Prisma } from '@prisma/client';
import { commessaCode, commessaState, type CommessaState } from '../domain/commessa.js';
import { placeData } from '../routing/jobs.js';
import { conflict, notFound } from '../http/errors.js';
import type { Tx } from '../http/deps.js';
import type { ImportedStop } from './order-import.js';

/**
 * Commesse (SPEC инв. 84): номерът от брояча, изгледът със смятаното състояние, влизането в курс (условен запис —
 * от две едновременни заявки успява само едната) и освобождаването.
 */

export const commessaInclude = {
  customer: { select: { id: true, name: true } },
  trip: {
    select: {
      id: true,
      date: true,
      status: true,
      reference: true,
      driver: { select: { id: true, firstName: true, lastName: true } },
      vehicle: { select: { id: true, plate: true } },
    },
  },
  stops: { orderBy: { seq: 'asc' as const } },
  tripStops: { select: { tripId: true, status: true } },
} satisfies Prisma.CommessaInclude;

type CommessaRow = Prisma.CommessaGetPayload<{ include: typeof commessaInclude }>;

export type CommessaView = Omit<CommessaRow, 'tripStops'> & { code: string; state: CommessaState };

export function commessaView(c: CommessaRow): CommessaView {
  const { tripStops, ...rest } = c;
  const inTrip = c.tripId ? tripStops.filter((s) => s.tripId === c.tripId) : [];
  return {
    ...rest,
    code: commessaCode(c.number, c.year),
    state: commessaState(c, c.trip, inTrip),
  };
}

/** `n` поредни номера за годината: броячът се заключва до края на транзакцията (както фактурите). */
export async function reserveNumbers(
  tx: Tx,
  companyId: string,
  year: number,
  n: number,
): Promise<number> {
  await tx.$executeRaw`INSERT INTO "CommessaCounter" ("companyId", "year", "last") VALUES (${companyId}::uuid, ${year}, 0) ON CONFLICT DO NOTHING`;
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    SELECT "last" FROM "CommessaCounter" WHERE "companyId" = ${companyId}::uuid AND "year" = ${year} FOR UPDATE`;
  const first = (row?.last ?? 0) + 1;
  await tx.commessaCounter.update({
    where: { companyId_year: { companyId, year } },
    data: { last: first + n - 1 },
  });
  return first;
}

/** Полетата на спирката на commessa-та, общи със `Stop` (без id, seq и връзките). */
export function stopFields(s: ImportedStop) {
  const { seq: _seq, ...rest } = s;
  return rest;
}

/** Спирките на нова commessa: полетата и поредният номер, както са подадени. */
export const commessaStopRows = (companyId: string, stops: readonly ImportedStop[]) =>
  stops.map((s, i) => ({ ...stopFields(s), seq: i + 1, companyId }));

type CopyableStop = Prisma.CommessaStopGetPayload<object>;

function tripStopData(s: CopyableStop) {
  const { id: _id, companyId: _c, commessaId: _m, seq: _s, ...fields } = s;
  return fields;
}

/**
 * Commesse влизат в курса в подадения ред; спирките им се копират след `afterSeq`. Курсът трябва да е PLANNED —
 * проверява викащият. Чужда → 404, отказана → 409 COMMESSA_CANCELLED, вече в курс → 409 COMMESSA_TAKEN.
 */
export async function attachCommesse(
  tx: Tx,
  companyId: string,
  tripId: string,
  ids: readonly string[],
  afterSeq: number,
): Promise<number> {
  let seq = afterSeq;
  for (const id of ids) {
    const c = await tx.commessa.findFirst({
      where: { id, companyId },
      include: { stops: { orderBy: { seq: 'asc' } } },
    });
    if (!c) throw notFound();
    const claimed = await tx.commessa.updateMany({
      where: { id, companyId, tripId: null, status: 'OPEN' },
      data: { tripId, version: { increment: 1 } },
    });
    if (claimed.count !== 1) {
      const now = await tx.commessa.findUniqueOrThrow({ where: { id }, select: { status: true } });
      throw conflict(now.status === 'CANCELLED' ? 'COMMESSA_CANCELLED' : 'COMMESSA_TAKEN');
    }
    await tx.stop.createMany({
      data: c.stops.map((s) => {
        const fields = tripStopData(s);
        seq += 1;
        return { ...fields, ...placeData(fields), seq, tripId, companyId, commessaId: c.id };
      }),
    });
  }
  return seq;
}

/** Отказан курс освобождава commesse, чиито спирки в него са все PENDING; спирките остават като история. */
export async function releaseCommesse(
  tx: Tx,
  companyId: string,
  tripId: string,
): Promise<string[]> {
  const linked = await tx.commessa.findMany({ where: { companyId, tripId }, select: { id: true } });
  const released: string[] = [];
  for (const { id } of linked) {
    const closed = await tx.stop.count({
      where: { tripId, commessaId: id, status: { not: 'PENDING' } },
    });
    if (closed) continue;
    const r = await tx.commessa.updateMany({
      where: { id, companyId, tripId },
      data: { tripId: null, version: { increment: 1 } },
    });
    if (r.count) released.push(id);
  }
  return released;
}
