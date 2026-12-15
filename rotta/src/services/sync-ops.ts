import { z } from 'zod';
import { centsSchema } from '../domain/money.js';
import { StopDelayOp } from './delay.js';
import { ChecklistSubmitOp } from './checklist.js';
import { OdometerOp } from './odometer.js';
import { StopReadOp } from './stop-read.js';
import { HOURS_OPS } from './hours-ops.js';

/** Операциите на синхронизацията (SPEC инв. 10–11): само схемите; изпълнението е в sync.ts. */

const instant = z.iso.datetime({ offset: true }).transform((d) => new Date(d));
const note = z.string().trim().max(1000).optional();

export const SyncOp = z.discriminatedUnion('type', [
  z.strictObject({
    opId: z.uuid(),
    type: z.literal('STOP_COMPLETE'),
    stopId: z.uuid(),
    completedAt: instant,
    outcomeCode: z.string().trim().max(40).optional(),
    note,
    collectedCents: centsSchema.optional(),
    /** Колко доказателства (снимки, сканове, подпис) е записал телефонът — POD имейлът ги чака (инв. 56). */
    proofCount: z.number().int().min(0).max(50).optional(),
  }),
  z.strictObject({
    opId: z.uuid(),
    type: z.literal('STOP_FAIL'),
    stopId: z.uuid(),
    completedAt: instant,
    outcomeCode: z.string().trim().min(1).max(40),
    note,
  }),
  z.strictObject({
    opId: z.uuid(),
    type: z.literal('CHAT_SEND'),
    body: z.string().trim().min(1).max(2000),
    sentAt: instant,
  }),
  z.strictObject({
    opId: z.uuid(),
    type: z.literal('PARCEL_SCAN'),
    stopId: z.uuid(),
    barcode: z.string().trim().min(1).max(64),
    scannedAt: instant,
  }),
  StopDelayOp,
  ChecklistSubmitOp,
  OdometerOp,
  StopReadOp,
  // Часовете за заплатите и отсъствията (инв. 91–92).
  ...HOURS_OPS,
]);
export type SyncOp = z.infer<typeof SyncOp>;
export const SyncBody = z.strictObject({ ops: z.array(SyncOp).max(200) });
