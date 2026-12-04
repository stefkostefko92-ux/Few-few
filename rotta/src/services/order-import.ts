import type { z } from 'zod';
import type { ImportError, ImportTrip } from '../domain/csv-import.js';
import { centsSchema } from '../domain/money.js';
import { StopBody } from '../http/routes/trip-schema.js';

/**
 * Общото между вноса на курсове (SPEC инв. 74) и на commesse (инв. 84): клиентът по име (без значение от
 * главните букви), цената в граници и всяка спирка през същата zod схема като в редактора. Грешките са по ред
 * и поле, подредени по ред — вносът е всичко или нищо, решава викащият.
 */

export type ImportedStop = z.infer<typeof StopBody>;

export interface MatchedOrder {
  line: number;
  date: string;
  reference: string | null;
  customerName: string | null;
  customerId: string | null;
  priceCents: number | null;
  /** null — спирката не мина схемата (грешката е в `errors`). */
  stops: (ImportedStop | null)[];
}

export const customerIndex = (customers: readonly { id: string; name: string }[]) =>
  new Map(customers.map((c) => [c.name.trim().toLowerCase(), c.id]));

export function matchOrders(
  trips: readonly ImportTrip[],
  byName: ReadonlyMap<string, string>,
  opts: { customerRequired: boolean },
): { orders: MatchedOrder[]; errors: ImportError[] } {
  const errors: ImportError[] = [];
  const orders = trips.map((t): MatchedOrder => {
    const customerId = t.customerName ? byName.get(t.customerName.toLowerCase()) : undefined;
    if (!t.customerName && opts.customerRequired) {
      errors.push({ line: t.line, field: 'cliente', code: 'REQUIRED' });
    } else if (t.customerName && !customerId) {
      errors.push({ line: t.line, field: 'cliente', code: 'CUSTOMER_NOT_FOUND' });
    }
    if (t.priceCents !== null && !centsSchema.safeParse(t.priceCents).success) {
      errors.push({ line: t.line, field: 'prezzo', code: 'AMOUNT' });
    }
    const stops = t.stops.map((s, i) => {
      const p = StopBody.safeParse({ ...s, seq: i + 1 });
      if (!p.success) {
        for (const issue of p.error.issues) {
          errors.push({ line: t.line, field: issue.path.join('.'), code: 'INVALID' });
        }
      }
      return p.success ? p.data : null;
    });
    return {
      line: t.line,
      date: t.date,
      reference: t.reference,
      customerName: t.customerName,
      customerId: customerId ?? null,
      priceCents: t.priceCents,
      stops,
    };
  });
  return { orders, errors: errors.sort((a, b) => a.line - b.line) };
}

export interface ImportedCommessa {
  line: number;
  loadDate: string;
  reference: string | null;
  customerName: string | null;
  customerId: string | null;
  priceCents: number | null;
  stops: ImportedStop[];
}

/** Вносът на commesse: клиентът е задължителен — поръчката е винаги на някого (инв. 84). */
export function importCommesse(
  trips: readonly ImportTrip[],
  byName: ReadonlyMap<string, string>,
): { commesse: ImportedCommessa[]; errors: ImportError[] } {
  const { orders, errors } = matchOrders(trips, byName, { customerRequired: true });
  return {
    commesse: orders.map((o) => ({
      line: o.line,
      loadDate: o.date,
      reference: o.reference,
      customerName: o.customerName,
      customerId: o.customerId,
      priceCents: o.priceCents,
      stops: o.stops.filter((s): s is ImportedStop => s !== null),
    })),
    errors,
  };
}
