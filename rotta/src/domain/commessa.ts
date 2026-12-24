/**
 * Commesse — поръчките на клиентите (SPEC инв. 84). Чиста логика: състоянието се смята от статуса, курса и
 * спирките в него, никога не се записва — така не може да се размине с курса.
 */

export const COMMESSA_STATES = [
  'DA_PIANIFICARE',
  'PIANIFICATA',
  'IN_CORSO',
  'CHIUSA',
  'ANNULLATA',
] as const;
export type CommessaState = (typeof COMMESSA_STATES)[number];

export interface CommessaHead {
  status: 'OPEN' | 'CANCELLED';
  tripId: string | null;
}

/** `stops` — само спирките на commessa-та в курса `tripId` (копията от отказани курсове не се броят). */
export function commessaState(
  c: CommessaHead,
  trip: { status: string } | null,
  stops: readonly { status: string }[],
): CommessaState {
  if (c.status === 'CANCELLED') return 'ANNULLATA';
  if (!c.tripId || !trip) return 'DA_PIANIFICARE';
  const closed = stops.filter((s) => s.status !== 'PENDING').length;
  if (stops.length > 0 && closed === stops.length) return 'CHIUSA';
  if (trip.status === 'IN_PROGRESS' || closed > 0) return 'IN_CORSO';
  return 'PIANIFICATA';
}

export const commessaCode = (number: number, year: number): string => `${number}/${year}`;

/** Годината на номера — по часовата зона на фирмата (Europe/Rome), не по UTC. */
export function romeYear(at: Date): number {
  return Number(
    new Intl.DateTimeFormat('en', { timeZone: 'Europe/Rome', year: 'numeric' }).format(at),
  );
}
