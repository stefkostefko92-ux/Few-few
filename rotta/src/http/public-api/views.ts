import type { Prisma } from '@prisma/client';
import { etaOf, visibleStops } from '../../domain/portal-view.js';
import { cargoStops } from '../../domain/return-stop.js';
import { commessaInclude, commessaView } from '../../services/commesse.js';

/**
 * Какво вижда системата на фирмата през публичното API (SPEC инв. 104): курсът и спирките без шофьор, позиции,
 * координати, цени, бележки, наложен платеж и данни за товарителницата; „Rientro in sede“ не влиза. Ключ за един
 * клиент вижда курса като портала му (инв. 73): своите спирки, възложителя само ако е той, без камиона.
 */

const iso = (d: Date | null): string | null => d?.toISOString() ?? null;

export const apiTripSelect = {
  id: true,
  reference: true,
  date: true,
  status: true,
  customerId: true,
  customer: { select: { id: true, name: true } },
  vehicle: { select: { plate: true } },
  stops: {
    orderBy: { seq: 'asc' as const },
    select: {
      id: true,
      seq: true,
      kind: true,
      name: true,
      address: true,
      postalCode: true,
      city: true,
      country: true,
      status: true,
      requiredAt: true,
      windowFrom: true,
      windowTo: true,
      completedAt: true,
      outcomeCode: true,
      delayEtaAt: true,
      customerId: true,
      // ETA от позициите (инв. 107): излиза само закръгленият час в `etaAt`.
      gps: { select: { etaAt: true, etaBasisAt: true } },
    },
  },
} satisfies Prisma.TripSelect;

type ApiTripRow = Prisma.TripGetPayload<{ select: typeof apiTripSelect }>;

/** `scope` — клиентът на ключа; `null` за ключ на цялата фирма. */
export function apiTripView(t: ApiTripRow, scope: string | null, now: Date) {
  const stops = scope ? visibleStops(t, scope) : cargoStops(t.stops);
  const customer = t.customer && (!scope || t.customer.id === scope) ? t.customer : null;
  return {
    id: t.id,
    reference: t.reference,
    date: t.date.toISOString().slice(0, 10),
    status: t.status,
    customer: customer ? { id: customer.id, name: customer.name } : null,
    vehiclePlate: scope ? null : (t.vehicle?.plate ?? null),
    stops: stops.map((s) => ({
      id: s.id,
      seq: s.seq,
      kind: s.kind,
      name: s.name,
      address: s.address,
      postalCode: s.postalCode,
      city: s.city,
      country: s.country,
      status: s.status,
      plannedAt: iso(s.requiredAt ?? s.windowFrom),
      windowTo: iso(s.windowTo),
      completedAt: iso(s.completedAt),
      outcomeCode: s.outcomeCode,
      etaAt: etaOf(
        { ...s, gps: s.gps && { etaAt: s.gps.etaAt, basisAt: s.gps.etaBasisAt } },
        now,
        t.status,
      ),
      pod: s.kind === 'DELIVERY' && s.status === 'DONE',
    })),
  };
}

type CommessaRow = Prisma.CommessaGetPayload<{ include: typeof commessaInclude }>;

/**
 * Поръчката, както я е пратил клиентът, със състоянието ѝ и курса, ако е планирана — без шофьора и камиона.
 * Ключ за един клиент (`scope`) не вижда спирките на друг клиент, които офисът е добавил, нито бележката на офиса.
 */
export function apiOrderView(c: CommessaRow, scope: string | null = null) {
  const v = commessaView(c);
  const stops = scope ? v.stops.filter((s) => !s.customerId || s.customerId === scope) : v.stops;
  return {
    id: v.id,
    code: v.code,
    externalId: v.externalId,
    reference: v.reference,
    state: v.state,
    customerId: v.customerId,
    loadDate: v.loadDate.toISOString().slice(0, 10),
    deliveryDate: v.deliveryDate?.toISOString().slice(0, 10) ?? null,
    priceCents: v.priceCents,
    notes: scope ? null : v.notes,
    stops: stops.map((s) => ({
      seq: s.seq,
      kind: s.kind,
      name: s.name,
      address: s.address,
      postalCode: s.postalCode,
      city: s.city,
      country: s.country,
      windowFrom: iso(s.windowFrom),
      windowTo: iso(s.windowTo),
      requiredAt: iso(s.requiredAt),
    })),
    trip: v.trip
      ? { id: v.trip.id, date: v.trip.date.toISOString().slice(0, 10), status: v.trip.status }
      : null,
    createdAt: v.createdAt.toISOString(),
  };
}

/** Непрозрачният курсор на списъка: датата и id-то на последния курс (keyset). */
export function encodeCursor(date: Date, id: string): string {
  return Buffer.from(`${date.toISOString().slice(0, 10)}|${id}`, 'utf8').toString('base64url');
}

export function decodeCursor(raw: string): { date: Date; id: string } | null {
  const text = Buffer.from(raw, 'base64url').toString('utf8');
  const m = /^(\d{4}-\d{2}-\d{2})\|([0-9a-f-]{36})$/.exec(text);
  if (!m?.[1] || !m[2]) return null;
  const date = new Date(`${m[1]}T00:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : { date, id: m[2] };
}
