import type { Prisma } from '@prisma/client';
import { romeDate } from '../domain/deadlines.js';
import { tripFuelClass } from '../domain/fuel-class.js';
import { defaultDueDate } from '../domain/payments.js';
import { routeLabel } from '../domain/return-stop.js';
import { conflict, HttpError, notFound } from '../http/errors.js';
import { audit } from '../services/audit.js';
import { totalsOf } from './store.js';
import { defaultRegime, regimeLine } from './vat.js';

/** Черновата от курсовете (SPEC инв. 71); падежът по условията на клиента (инв. 95). */

type Tx = Prisma.TransactionClient;

const ddmmyyyy = (d: Date): string => d.toISOString().slice(0, 10).split('-').reverse().join('/');

/** Чернова от курсовете на един възложител: всеки курс с цена, на този възложител, още не фактуриран. */
export async function createFromTrips(
  tx: Tx,
  input: {
    companyId: string;
    userId: string;
    customerId: string;
    tripIds: string[];
    issueDate?: string;
  },
): Promise<string> {
  const customer = await tx.customer.findFirst({
    where: { id: input.customerId, companyId: input.companyId },
  });
  if (!customer) throw notFound();
  const trips = await tx.trip.findMany({
    where: { id: { in: input.tripIds }, companyId: input.companyId },
    include: {
      stops: { orderBy: { seq: 'asc' }, select: { kind: true, city: true, name: true } },
      invoiceLine: true,
      vehicle: { select: { massKg: true } },
    },
    orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
  });
  if (trips.length !== new Set(input.tripIds).size) throw notFound();
  for (const t of trips) {
    if (t.customerId !== customer.id) throw conflict('TRIP_CUSTOMER');
    if (t.priceCents === null) throw new HttpError(422, 'TRIP_NO_PRICE');
    if (t.invoiceLine) throw conflict('TRIP_INVOICED');
  }
  const issueDate = input.issueDate ?? romeDate(new Date());
  const regime = regimeLine(defaultRegime(customer.country), issueDate);
  const lines = trips.map((t, i) => {
    // Без „Rientro in sede“ (инв. 89): маршрутът е на стоката, не на връщането на камиона.
    const route = routeLabel(t.stops);
    return {
      seq: i + 1,
      tripId: t.id,
      description: `Trasporto del ${ddmmyyyy(t.date)}:${route}${t.reference ? ` (rif. ${t.reference})` : ''}`,
      quantity: 1,
      unitPriceCents: t.priceCents ?? 0,
      ...regime,
      fuelClass: tripFuelClass({
        vehicleMassKg: t.vehicle?.massKg ?? null,
        hasTrailer: t.trailerId !== null,
      }),
    };
  });
  const due = defaultDueDate(issueDate, customer);
  const inv = await tx.invoice.create({
    data: {
      companyId: input.companyId,
      customerId: customer.id,
      issueDate: new Date(`${issueDate}T00:00:00Z`),
      dueDate: due ? new Date(`${due}T00:00:00Z`) : null,
      ...totalsOf(lines),
      lines: { create: lines.map((l) => ({ ...l, companyId: input.companyId })) },
    },
  });
  await audit(tx, {
    companyId: input.companyId,
    action: 'invoice.create',
    entity: 'Invoice',
    entityId: inv.id,
    actorUserId: input.userId,
    meta: { trips: trips.length },
  });
  return inv.id;
}
