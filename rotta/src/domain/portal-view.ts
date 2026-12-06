import { customerEta, type GpsEta } from './eta.js';
import { cargoStops } from './return-stop.js';

/**
 * Порталът на възложителя (SPEC инв. 73): какво вижда един клиент. Възложителят на курса (`Trip.customerId`)
 * вижда всички спирки; клиентът на спирка — само своите. Без шофьор, без координати, без цена. Чиста функция.
 */
export interface PortalTrip {
  id: string;
  date: Date;
  reference: string | null;
  status: string;
  customerId: string | null;
  stops: {
    id: string;
    seq: number;
    kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
    name: string;
    city: string | null;
    status: string;
    requiredAt: Date | null;
    windowFrom: Date | null;
    windowTo: Date | null;
    completedAt: Date | null;
    delayEtaAt: Date | null;
    customerId: string | null;
    /** ETA от позициите (инв. 107): в изхода влиза само закръгленият час. */
    gps?: GpsEta | null;
  }[];
}

/** Едно правило за портала и за ключа/уебхука за един клиент (инв. 73, 104–105). */
export function visibleStops<S extends { kind: string; customerId: string | null }>(
  t: { customerId: string | null; stops: readonly S[] },
  customerId: string,
): S[] {
  // „Rientro in sede“ е на превозвача, не на клиента (инв. 89).
  const cargo = cargoStops(t.stops);
  if (t.customerId === customerId) return cargo;
  return cargo.filter((s) => s.customerId === customerId);
}

const iso = (d: Date | null): string | null => d?.toISOString() ?? null;

/**
 * ETA за клиента: пресната от позициите (закръглена, инв. 107), иначе сигналът за закъснение (инв. 57). Само за
 * чакаща спирка на отворен курс — приключен или отменен курс няма ETA, както в линка (`public-view`).
 */
export function etaOf(
  s: PortalTrip['stops'][number] & { status: string },
  now: Date,
  tripStatus: string,
): string | null {
  if (s.status !== 'PENDING' || (tripStatus !== 'PLANNED' && tripStatus !== 'IN_PROGRESS')) {
    return null;
  }
  const gps = customerEta({ ...s, status: 'PENDING', gps: s.gps ?? null }, now);
  return gps ? gps.etaAt.toISOString() : iso(s.delayEtaAt);
}

export function portalView(customerId: string, trips: PortalTrip[], now: Date) {
  return {
    generatedAt: now.toISOString(),
    trips: trips
      .map((t) => ({ t, stops: visibleStops(t, customerId) }))
      .filter((x) => x.stops.length > 0)
      .map(({ t, stops }) => ({
        id: t.id,
        date: t.date.toISOString().slice(0, 10),
        reference: t.reference,
        status: t.status,
        stops: stops.map((s) => ({
          id: s.id,
          seq: s.seq,
          kind: s.kind,
          name: s.name,
          city: s.city,
          status: s.status,
          plannedAt: iso(s.requiredAt ?? s.windowFrom),
          windowTo: iso(s.windowTo),
          completedAt: iso(s.completedAt),
          etaAt: etaOf(s, now, t.status),
          pod: s.kind === 'DELIVERY' && s.status === 'DONE',
        })),
      })),
  };
}
export type PortalView = ReturnType<typeof portalView>;
