/**
 * Какво вижда клиентът на превозвача по линка за проследяване (SPEC инв. 28): само статус и ETA, закръглен до
 * 15 мин. Без координати, без шофьор, без номер — изходът се строи поле по поле, не се филтрира.
 */

const QUARTER_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

export interface PublicStopInput {
  seq: number;
  kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
  city: string | null;
  status: 'PENDING' | 'DONE' | 'FAILED';
  requiredAt: Date | null;
  windowFrom: Date | null;
  completedAt: Date | null;
  /** Сигналът „закъснение“ от шофьора (инв. 57); причината не влиза тук. */
  delayEtaAt?: Date | null;
}

export interface PublicTripInput {
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  stops: PublicStopInput[];
}

export interface PublicTripView {
  status: PublicTripInput['status'];
  stops: {
    seq: number;
    kind: 'PICKUP' | 'DELIVERY';
    city: string | null;
    status: PublicStopInput['status'];
    eta: string | null;
    /** Шофьорът е сигнализирал закъснение след планирания час (инв. 57). */
    delayed: boolean;
    completedAt: string | null;
  }[];
}

export function roundEta(d: Date): Date {
  return new Date(Math.ceil(d.getTime() / QUARTER_MS) * QUARTER_MS);
}

export function linkExpiry(lastCompletedAt: Date): Date {
  return new Date(lastCompletedAt.getTime() + DAY_MS);
}

const isCargo = (s: PublicStopInput): s is PublicStopInput & { kind: 'PICKUP' | 'DELIVERY' } =>
  s.kind !== 'RETURN';

export function publicTripView(trip: PublicTripInput, now: Date): PublicTripView {
  const open = trip.status === 'PLANNED' || trip.status === 'IN_PROGRESS';
  return {
    status: trip.status,
    // „Rientro in sede“ е на превозвача, не на клиента (инв. 89).
    stops: trip.stops.filter(isCargo).map((s) => {
      const planned = s.requiredAt ?? s.windowFrom;
      const pending = open && s.status === 'PENDING';
      const late = s.delayEtaAt ?? null;
      const delayed = pending && late !== null && (!planned || late > planned);
      const base = delayed ? late : planned;
      const eta =
        pending && base
          ? roundEta(new Date(Math.max(base.getTime(), now.getTime()))).toISOString()
          : null;
      return {
        seq: s.seq,
        kind: s.kind,
        city: s.city,
        status: s.status,
        eta,
        delayed,
        completedAt: s.completedAt ? roundEta(s.completedAt).toISOString() : null,
      };
    }),
  };
}
