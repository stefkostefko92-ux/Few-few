import { changedKeys } from '../domain/changes.js';
import { returnMove } from '../domain/return-stop.js';
import { placeData } from '../routing/jobs.js';
import { completeIfDone } from './trip-done.js';
import { conflict, HttpError } from '../http/errors.js';
import type { Tx } from '../http/deps.js';

/**
 * „Rientro in sede“ (SPEC инв. 89): последната спирка до базата на фирмата. Само сървърът я създава, мести и
 * маха — клиентът не може да подаде вида `RETURN`.
 */

export interface Depot {
  /** Името на спирката — името на фирмата. */
  name: string;
  address: string;
  postalCode: string | null;
  city: string | null;
  province: string | null;
  country: string;
  autoReturn: boolean;
}

/** Базата на фирмата; `null`, докато няма адрес. */
export async function depotOf(tx: Tx, companyId: string): Promise<Depot | null> {
  const c = await tx.company.findUniqueOrThrow({
    where: { id: companyId },
    select: {
      name: true,
      depotAddress: true,
      depotPostalCode: true,
      depotCity: true,
      depotProvince: true,
      depotCountry: true,
      autoReturn: true,
    },
  });
  if (!c.depotAddress) return null;
  return {
    name: c.name,
    address: c.depotAddress,
    postalCode: c.depotPostalCode,
    city: c.depotCity,
    province: c.depotProvince,
    country: c.depotCountry,
    autoReturn: c.autoReturn,
  };
}

/**
 * Дали новият курс получава Rientro: подаденият флаг важи, липсващ → `autoReturn` при адрес.
 * `true` без адрес → 422 `DEPOT_MISSING`.
 */
export async function returnFor(
  tx: Tx,
  companyId: string,
  flag: boolean | undefined,
): Promise<Depot | null> {
  if (flag === false) return null;
  const depot = await depotOf(tx, companyId);
  if (flag === true && !depot) throw new HttpError(422, 'DEPOT_MISSING');
  return flag === true || depot?.autoReturn ? depot : null;
}

/** Добавя Rientro накрая или опреснява адреса на чакащата; винаги я оставя последна. */
export async function ensureReturn(
  tx: Tx,
  companyId: string,
  tripId: string,
  depot: Depot,
): Promise<void> {
  const place = {
    name: depot.name,
    address: depot.address,
    postalCode: depot.postalCode,
    city: depot.city,
    province: depot.province,
    country: depot.country,
  };
  const home = await tx.stop.findFirst({ where: { tripId, kind: 'RETURN' } });
  if (!home) {
    const max = await tx.stop.aggregate({ where: { tripId }, _max: { seq: true } });
    await tx.stop.create({
      data: {
        ...place,
        ...placeData(place),
        kind: 'RETURN',
        seq: (max._max.seq ?? 0) + 1,
        tripId,
        companyId,
      },
    });
    return;
  }
  if (home.status === 'PENDING' && changedKeys(home, place).length) {
    // Само чакащата: шофьорът може да я е затворил междувременно (синхронизацията не чака курса).
    await tx.stop.updateMany({
      where: { id: home.id, status: 'PENDING' },
      data: { ...place, ...placeData(place, home), version: { increment: 1 } },
    });
  }
  await keepReturnLast(tx, tripId);
}

/**
 * Маха чакащата Rientro; затворена → 409 `STOP_CLOSED`, и когато шофьорът я затвори между четенето и триенето.
 * Ако тя е чакала последна, курсът приключва — иначе би останал отворен без нищо за правене.
 */
export async function dropReturn(tx: Tx, tripId: string): Promise<void> {
  const home = await tx.stop.findFirst({ where: { tripId, kind: 'RETURN' } });
  if (!home) return;
  const gone = await tx.stop.deleteMany({ where: { id: home.id, status: 'PENDING' } });
  if (gone.count !== 1) throw conflict('STOP_CLOSED');
  await completeIfDone(tx, tripId);
}

/** `true` → добавя или опреснява, `false` → маха, `undefined` → нищо (записът от редактора и PATCH). */
export async function applyReturnFlag(
  tx: Tx,
  companyId: string,
  tripId: string,
  flag: boolean | undefined,
): Promise<void> {
  if (flag === undefined) return;
  if (flag === false) return dropReturn(tx, tripId);
  // Приключен или отменен курс не получава нова чакаща спирка.
  const trip = await tx.trip.findUniqueOrThrow({ where: { id: tripId }, select: { status: true } });
  if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED') throw conflict('TRIP_CLOSED');
  const depot = await depotOf(tx, companyId);
  if (!depot) throw new HttpError(422, 'DEPOT_MISSING');
  await ensureReturn(tx, companyId, tripId, depot);
}

/**
 * След всяко добавяне на спирки: Rientro се мести след най-голямото `seq`. Версията на спирката не мърда —
 * мястото ѝ не е промяна на съдържанието („Letta“ остава, инв. 86); курсът носи версията.
 */
export async function keepReturnLast(tx: Tx, tripId: string): Promise<void> {
  const stops = await tx.stop.findMany({
    where: { tripId },
    select: { id: true, kind: true, seq: true },
  });
  const move = returnMove(stops);
  if (move) await tx.stop.update({ where: { id: move.id }, data: { seq: move.seq } });
}
