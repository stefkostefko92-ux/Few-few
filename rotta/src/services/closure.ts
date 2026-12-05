import { enqueue } from '../jobs/queue.js';
import type { Tx } from '../http/deps.js';
import { audit } from './audit.js';

/**
 * Край на договора (SPEC инв. 31): изтриването е след 60 дни — до 30 дни преход към друг доставчик и още поне 30 за
 * изтегляне на данните (Data Act, чл. 25, ал. 2). До тогава се отменя. Едно и също за собственика и за
 * автоматичното закриване след изтекъл абонамент (инв. 65).
 */
export const CLOSURE_DAYS = 60;

export async function scheduleClosure(
  tx: Tx,
  a: {
    companyId: string;
    now: Date;
    actorUserId: string | null;
    action: 'company.closure_request' | 'company.closure_auto';
    meta?: Record<string, string>;
  },
): Promise<Date> {
  const scheduledFor = new Date(a.now.getTime() + CLOSURE_DAYS * 86_400_000);
  await tx.company.update({
    where: { id: a.companyId },
    data: {
      closureRequestedAt: a.now,
      closureScheduledFor: scheduledFor,
      closureRequestedById: a.actorUserId,
    },
  });
  await enqueue(tx, 'ERASE_COMPANY', { companyId: a.companyId }, scheduledFor);
  await audit(tx, {
    companyId: a.companyId,
    action: a.action,
    entity: 'Company',
    entityId: a.companyId,
    actorUserId: a.actorUserId,
    meta: { scheduledFor: scheduledFor.toISOString(), ...(a.meta ?? {}) },
  });
  return scheduledFor;
}
