import type { PrismaClient } from '@prisma/client';
import { csvCell } from '../domain/margin.js';
import { monthRange } from '../domain/month.js';
import type { Tx } from '../http/deps.js';
import { badRequest, conflict } from '../http/errors.js';
import { audit } from './audit.js';
import { syncDriver } from './driver-events.js';

/**
 * Доставките на шофьора за календарния месец и проверката от офиса (SPEC инв. 78). Доставка = DELIVERY + DONE;
 * FAILED се показват отделно. Проверката закача спирките към себе си — не е праг по дата, защото `completedAt`
 * идва от телефона и офлайн спирка може да стигне след нея.
 */

const MAX_ROWS = 5000;

export interface DeliveryRow {
  stopId: string;
  tripId: string;
  reference: string | null;
  completedAt: string;
  name: string;
  city: string | null;
  outcomeCode: string | null;
  checked: boolean;
}

export interface DeliveryCheckRow {
  id: string;
  checkedAt: string;
  deliveries: number;
  /** Само за офиса: кой е проверил. Телефонът не го вижда. */
  by?: string | null;
}

export interface DeliveryMonth {
  month: string;
  total: number;
  failedCount: number;
  /** Непроверените DONE доставки за всички месеци. */
  pending: number;
  lastCheckAt: string | null;
  items: DeliveryRow[];
  failed: DeliveryRow[];
  checks: DeliveryCheckRow[];
  truncated: boolean;
}

/** Непроверените доставки на шофьора — едно и също условие за брояча и за закачането при проверка. */
const pendingWhere = (companyId: string, driverId: string) =>
  ({
    companyId,
    kind: 'DELIVERY',
    status: 'DONE',
    deliveryCheckId: null,
    trip: { is: { companyId, driverId } },
  }) as const;

export async function deliveryMonth(
  db: PrismaClient,
  input: { companyId: string; driverId: string; month: string; office: boolean },
): Promise<DeliveryMonth> {
  const { companyId, driverId, month } = input;
  const range = monthRange(month);
  const [stops, pending, checks, last] = await Promise.all([
    db.stop.findMany({
      where: {
        companyId,
        kind: 'DELIVERY',
        status: { in: ['DONE', 'FAILED'] },
        completedAt: { gte: range.from, lt: range.to },
        trip: { is: { companyId, driverId } },
      },
      orderBy: [{ completedAt: 'desc' }, { id: 'asc' }],
      take: MAX_ROWS + 1,
      select: {
        id: true,
        tripId: true,
        status: true,
        name: true,
        city: true,
        outcomeCode: true,
        completedAt: true,
        deliveryCheckId: true,
        trip: { select: { reference: true } },
      },
    }),
    db.stop.count({ where: pendingWhere(companyId, driverId) }),
    db.deliveryCheck.findMany({
      where: { companyId, driverId, checkedAt: { gte: range.from, lt: range.to } },
      orderBy: { checkedAt: 'desc' },
      select: { id: true, checkedAt: true, deliveries: true, checkedById: true },
    }),
    db.deliveryCheck.findFirst({
      where: { companyId, driverId },
      orderBy: { checkedAt: 'desc' },
      select: { checkedAt: true },
    }),
  ]);
  const rows = stops.slice(0, MAX_ROWS).map((s) => ({
    status: s.status,
    row: {
      stopId: s.id,
      tripId: s.tripId,
      reference: s.trip.reference,
      completedAt: (s.completedAt ?? range.from).toISOString(),
      name: s.name,
      city: s.city,
      outcomeCode: s.outcomeCode,
      checked: s.deliveryCheckId !== null,
    } satisfies DeliveryRow,
  }));
  const items = rows.filter((r) => r.status === 'DONE').map((r) => r.row);
  const failed = rows.filter((r) => r.status === 'FAILED').map((r) => r.row);

  let names = new Map<string, string>();
  if (input.office) {
    const ids = [...new Set(checks.map((c) => c.checkedById).filter((x): x is string => !!x))];
    const users = ids.length
      ? await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } })
      : [];
    names = new Map(users.map((u) => [u.id, u.name]));
  }
  return {
    month,
    total: items.length,
    failedCount: failed.length,
    pending,
    lastCheckAt: last?.checkedAt.toISOString() ?? null,
    items,
    failed,
    checks: checks.map((c) => ({
      id: c.id,
      checkedAt: c.checkedAt.toISOString(),
      deliveries: c.deliveries,
      ...(input.office ? { by: c.checkedById ? (names.get(c.checkedById) ?? null) : null } : {}),
    })),
    truncated: stops.length > MAX_ROWS,
  };
}

/**
 * Проверката: записва се и закача непроверените доставки на шофьора. Офисът казва колко е видял (`expected`);
 * ако закачените са друг брой (междувременно е свършена доставка или друг е проверил), транзакцията се връща
 * с 409 и нищо не остава.
 */
export async function checkDeliveries(
  tx: Tx,
  input: { companyId: string; driverId: string; expected: number; userId: string },
  drivers: Set<string>,
): Promise<{ id: string; checkedAt: Date; deliveries: number }> {
  const { companyId, driverId, expected } = input;
  const check = await tx.deliveryCheck.create({
    data: { companyId, driverId, deliveries: expected, checkedById: input.userId },
    select: { id: true, checkedAt: true, deliveries: true },
  });
  const attached = await tx.stop.updateMany({
    where: pendingWhere(companyId, driverId),
    data: { deliveryCheckId: check.id },
  });
  if (attached.count !== expected) throw conflict('CHECK_CHANGED');
  await audit(tx, {
    companyId,
    action: 'driver.deliveries.check',
    entity: 'DeliveryCheck',
    entityId: check.id,
    actorUserId: input.userId,
    subjectDriverId: driverId,
    meta: { deliveries: expected },
  });
  await syncDriver(tx, driverId, drivers);
  return check;
}

const TIME = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/** CSV за офиса: доставките и неуспешните за месеца, по ред на времето. */
export function deliveryCsv(m: DeliveryMonth): string {
  if (m.truncated) throw badRequest('RANGE');
  const head = ['Data e ora', 'Esito', 'Cliente', 'Città', 'Viaggio', 'Verificata'].join(';');
  const rows = [
    ...m.items.map((r) => ({ r, ok: true })),
    ...m.failed.map((r) => ({ r, ok: false })),
  ].sort((a, b) => a.r.completedAt.localeCompare(b.r.completedAt));
  const lines = rows.map(({ r, ok }) =>
    [
      TIME.format(new Date(r.completedAt)),
      ok ? 'Consegnata' : 'Non consegnata',
      csvCell(r.name),
      csvCell(r.city),
      csvCell(r.reference),
      ok ? (r.checked ? 'Sì' : 'No') : '',
    ].join(';'),
  );
  return [head, ...lines].join('\r\n');
}
