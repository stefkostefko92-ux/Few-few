import { z } from 'zod';
import { centsSchema } from '../../domain/money.js';
import { optText } from '../../domain/registry-schemas.js';
import { badRequest } from '../errors.js';
import type { Tx } from '../deps.js';
import { StopBody, assertCustomer, dateOnly } from './trip-schema.js';

/** Тялото на commessa (SPEC инв. 84) — общо за офиса и за публичното API (инв. 104). */
export const CommessaBody = z.strictObject({
  customerId: z.uuid(),
  reference: optText(64),
  loadDate: dateOnly,
  deliveryDate: dateOnly.nullable().optional(),
  priceCents: centsSchema.nullable().optional(),
  notes: optText(1000),
  stops: z.array(StopBody).min(1).max(50),
});
export type CommessaInput = z.infer<typeof CommessaBody>;

/** Създаването от офиса: и знакът „Da bozza IA“ (инв. 108) — само `true`; в PUT и в публичното API го няма. */
export const CommessaCreateBody = CommessaBody.extend({ aiDraft: z.literal(true).optional() });

export function checkCommessa(b: CommessaInput): void {
  if (!b.stops.some((s) => s.kind === 'DELIVERY')) throw badRequest('DELIVERY_REQUIRED');
  if (b.deliveryDate && b.deliveryDate.getTime() < b.loadDate.getTime()) throw badRequest('DATES');
}

/** Клиентът на commessa-та е задължителен: assertCustomer хвърля 404 за чужд или несъществуващ. */
export async function assertCommessaCustomers(
  tx: Tx,
  companyId: string,
  b: CommessaInput,
): Promise<void> {
  await assertCustomer(tx, companyId, b.customerId);
  for (const s of b.stops) await assertCustomer(tx, companyId, s.customerId);
}
