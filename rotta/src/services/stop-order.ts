import type { Stop, Trip } from '@prisma/client';
import { DWELL_S } from '../domain/plan.js';
import { romeInstant } from '../domain/month.js';
import { optimizeOrder, type OrderCost, type OrderStop } from '../domain/stop-order.js';
import type { Point } from '../routing/osrm.js';
import { osrmTable, RoutingError } from '../routing/osrm-table.js';
import { HttpError, conflict } from '../http/errors.js';

/**
 * Предложението за реда на спирките (SPEC инв. 99): данните от базата към чистата сметка. Не пише нищо.
 * Приключените спирки остават на мястото си, `RETURN` — последна; местят се само `PENDING` спирките с товар.
 */

/** Колко спирки се местят наведнъж: с началото и края матрицата е до 100 точки. */
export const MAX_ORDER_STOPS = 98;

export interface OrderPlanView {
  changed: boolean;
  order: string[];
  before: OrderCost | null;
  after: OrderCost | null;
  precedenceFixed: boolean;
  windows: boolean;
  start: 'LAST_DONE' | 'DEPOT' | 'FREE';
  end: 'DEPOT' | 'FREE';
}

const pointOf = (s: Pick<Stop, 'lat' | 'lng'>): Point | null =>
  s.lat === null || s.lng === null ? null : { lat: s.lat, lng: s.lng };

/** Началото на курса за прозорците: в ход — сега; планиран — датата и часът в Рим; иначе неизвестно. */
function originOf(trip: Pick<Trip, 'status' | 'date' | 'startMinute'>, now: Date): Date | null {
  if (trip.status === 'IN_PROGRESS') return now;
  if (trip.startMinute === null) return null;
  return romeInstant(trip.date.toISOString().slice(0, 10), trip.startMinute);
}

/** Последната приключена спирка: по `completedAt`, а без него — по реда. */
function lastDone(closed: Stop[]): Stop | null {
  let last: Stop | null = null;
  for (const s of closed) {
    if (!last || (s.completedAt?.getTime() ?? 0) >= (last.completedAt?.getTime() ?? 0)) last = s;
  }
  return last;
}

export async function planStopOrder(
  trip: Trip & { stops: Stop[] },
  osrmUrl: string | null,
  now: Date,
  order?: string[],
): Promise<OrderPlanView> {
  if (trip.status === 'COMPLETED' || trip.status === 'CANCELLED') throw conflict('TRIP_CLOSED');
  let cargo = trip.stops.filter((s) => s.kind !== 'RETURN');
  const home = trip.stops.find((s) => s.kind === 'RETURN') ?? null;
  if (order) {
    const byId = new Map(cargo.map((s) => [s.id, s]));
    if (new Set(order).size !== order.length || order.length !== cargo.length) {
      throw conflict('STOPS_CHANGED');
    }
    const asked = order.map((id) => byId.get(id));
    if (asked.some((s) => !s)) throw conflict('STOPS_CHANGED');
    cargo = asked as Stop[];
  }
  const current = cargo.map((s) => s.id);
  const closed = cargo.filter((s) => s.status !== 'PENDING');
  const pending = cargo.filter((s) => s.status === 'PENDING');
  const homePoint = home ? pointOf(home) : null;
  const done = lastDone(closed);
  const startPoint = done ? pointOf(done) : homePoint;
  const start = done ? (startPoint ? 'LAST_DONE' : 'FREE') : homePoint ? 'DEPOT' : 'FREE';
  const end = homePoint ? 'DEPOT' : 'FREE';
  const view = { precedenceFixed: false, start, end } as const;

  if (pending.length < 2) {
    return { ...view, changed: false, order: current, before: null, after: null, windows: false };
  }
  const missing = pending.filter((s) => !pointOf(s)).length;
  if (missing > 0) throw new HttpError(409, 'NO_COORDS', { count: missing });
  if (pending.length > MAX_ORDER_STOPS) throw conflict('TOO_MANY_STOPS');
  if (!osrmUrl) throw conflict('ROUTING_OFF');

  const points = pending.map((s) => pointOf(s)!);
  const startAt = startPoint ? points.push(startPoint) - 1 : null;
  const endAt = homePoint ? points.push(homePoint) - 1 : null;
  const matrix = await osrmTable(osrmUrl, points).catch((e: unknown) => {
    throw e instanceof RoutingError ? conflict(e.code) : e;
  });

  const origin = originOf(trip, now);
  const secondsOf = (d: Date | null) =>
    origin && d ? Math.round((d.getTime() - origin.getTime()) / 1000) : null;
  const stops: OrderStop[] = pending.map((s) => ({
    id: s.id,
    kind: s.kind === 'PICKUP' ? 'PICKUP' : 'DELIVERY',
    commessaId: s.commessaId,
    earliestS: secondsOf(s.windowFrom),
    latestS: secondsOf(s.windowTo ?? s.requiredAt),
  }));
  const plan = optimizeOrder({
    stops,
    ...matrix,
    start: startAt,
    end: endAt,
    dwellS: DWELL_S,
    windows: origin !== null,
  });
  // Приключените стоят на мястото си (записът не ги мести), чакащите заемат свободните места по предложението.
  let k = 0;
  const full = cargo.map((s) => (s.status === 'PENDING' ? plan.order[k++]! : s.id));
  return {
    ...view,
    changed: full.some((id, i) => id !== current[i]),
    order: full,
    before: plan.before,
    after: plan.after,
    precedenceFixed: plan.precedenceFixed,
    windows: origin !== null,
  };
}
