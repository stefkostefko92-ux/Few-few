import { Prisma, type PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { centsSchema } from '../domain/money.js';
import { linkExpiry } from '../domain/public-view.js';
import { cargoStops } from '../domain/return-stop.js';
import type { DeviceContext } from '../http/guards.js';
import type { Tx } from '../http/deps.js';
import { enqueue } from '../jobs/queue.js';
import { audit } from './audit.js';
import { applyDelay, StopDelayOp } from './delay.js';
import { applyChecklist, ChecklistSubmitOp } from './checklist.js';
import { applyOdometer, OdometerOp } from './odometer.js';
import { postFromDriver } from './chat.js';
import { recordReport } from './driver-reports.js';
import { applyStopRead, StopReadOp } from './stop-read.js';
import {
  applyHoursInfoAck,
  applyMonthAnswer,
  applyShiftPunch,
  HoursInfoAckOp,
  MonthConfirmOp,
  MonthDisputeOp,
  ShiftPunchOp,
} from './shift.js';
import { completeIfDone } from './trip-done.js';
import { lockTrip } from './trip-lock.js';

/**
 * Синхронизацията (SPEC инв. 10–11). Ключът за идемпотентност е (deviceId, opId); всяка операция е скоупната
 * по шофьора на устройството; конфликт при спирка: печели първото приключване. Пакетът е една транзакция.
 */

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
  // Часовете за заплатите (инв. 91).
  ShiftPunchOp,
  HoursInfoAckOp,
  MonthConfirmOp,
  MonthDisputeOp,
]);
export type SyncOp = z.infer<typeof SyncOp>;
export const SyncBody = z.strictObject({ ops: z.array(SyncOp).max(200) });

type StopState = {
  id: string;
  status: string;
  version: number;
  completedAt: string | null;
  outcomeCode: string | null;
};
export type OpResult = {
  opId: string;
  status: 'APPLIED' | 'CONFLICT' | 'NOT_FOUND';
  stop?: StopState;
  /** CHAT_SEND: id-то на съобщението — телефонът не дублира своето копие при следващото дърпане. */
  messageId?: string;
};

const stopSelect = {
  id: true,
  status: true,
  version: true,
  completedAt: true,
  outcomeCode: true,
} as const;
const stateOf = (s: {
  id: string;
  status: string;
  version: number;
  completedAt: Date | null;
  outcomeCode: string | null;
}): StopState => ({ ...s, completedAt: s.completedAt?.toISOString() ?? null });

/** Спирката на ТОЗИ шофьор в ТАЗИ фирма — иначе няма такава (C3). */
async function ownStop(tx: Tx, dev: DeviceContext, stopId: string) {
  return tx.stop.findFirst({
    where: { id: stopId, companyId: dev.companyId, trip: { driverId: dev.driverId } },
    select: { ...stopSelect, tripId: true, customerId: true },
  });
}

async function afterStopClosed(tx: Tx, tripId: string, now: Date): Promise<void> {
  const pending = await tx.stop.findMany({
    where: { tripId, status: 'PENDING' },
    select: { kind: true },
  });
  // Линкът за клиента изтича 24 ч след последната доставка (инв. 28) — „Rientro in sede“ не е доставка (инв. 89).
  if (cargoStops(pending).length === 0) {
    await tx.trackingLink.updateMany({
      where: { tripId, expiresAt: null, revokedAt: null },
      data: { expiresAt: linkExpiry(now) },
    });
  }
  // Без версия: шофьорът сам е затворил курса — не е промяна за телефона (инв. 54).
  if (pending.length === 0) await completeIfDone(tx, tripId);
}

export interface SyncOptions {
  /** Brevo е настроен: след доставка се създава задача POD_EMAIL (инв. 56). */
  podEmail: boolean;
}

/** Ще получи ли клиентът POD по имейл, решава задачата; тук само се насрочва (10 мин за снимките). */
const POD_DELAY_MS = 10 * 60_000;

async function applyOp(
  tx: Tx,
  dev: DeviceContext,
  op: SyncOp,
  now: Date,
  opts: SyncOptions,
  reports: string[],
  quiet: string[],
): Promise<OpResult> {
  // Съобщение до офиса: часът е на сървъра — подредбата в разговора не зависи от часовника на телефона.
  if (op.type === 'CHAT_SEND') {
    const messageId = await postFromDriver(
      tx,
      { companyId: dev.companyId, driverId: dev.driverId, deviceId: dev.deviceId, body: op.body },
      now,
    );
    return { opId: op.opId, status: 'APPLIED', messageId };
  }
  if (op.type === 'ODOMETER') {
    return { opId: op.opId, status: await applyOdometer(tx, dev, op, now) };
  }
  if (op.type === 'SHIFT_PUNCH')
    return { opId: op.opId, status: await applyShiftPunch(tx, dev, op, now) };
  if (op.type === 'HOURS_INFO_ACK')
    return { opId: op.opId, status: await applyHoursInfoAck(tx, dev, op, now) };
  if (op.type === 'MONTH_CONFIRM' || op.type === 'MONTH_DISPUTE') {
    return { opId: op.opId, status: await applyMonthAnswer(tx, dev, op, now) };
  }
  if (op.type === 'CHECKLIST_SUBMIT') {
    return { opId: op.opId, status: await applyChecklist(tx, dev, op, now, reports) };
  }
  if (op.type === 'STOP_READ') {
    const { status, written } = await applyStopRead(tx, dev, op);
    if (status === 'NOT_FOUND') return { opId: op.opId, status };
    if (!written) quiet.push(op.opId);
    const s = await tx.stop.findUniqueOrThrow({ where: { id: op.stopId }, select: stopSelect });
    return { opId: op.opId, status, stop: stateOf(s) };
  }
  if (op.type === 'STOP_DELAY') {
    const status = await applyDelay(tx, dev, op, now, reports);
    if (status === 'NOT_FOUND') return { opId: op.opId, status };
    const s = await tx.stop.findUniqueOrThrow({ where: { id: op.stopId }, select: stopSelect });
    return { opId: op.opId, status, stop: stateOf(s) };
  }
  const stop = await ownStop(tx, dev, op.stopId);
  if (!stop) return { opId: op.opId, status: 'NOT_FOUND' };

  if (op.type === 'PARCEL_SCAN') {
    await tx.parcel.upsert({
      where: { stopId_barcode: { stopId: stop.id, barcode: op.barcode } },
      create: {
        companyId: dev.companyId,
        stopId: stop.id,
        barcode: op.barcode,
        scannedAt: op.scannedAt,
      },
      update: {},
    });
    await tx.parcel.updateMany({
      where: { stopId: stop.id, barcode: op.barcode, scannedAt: null },
      data: { scannedAt: op.scannedAt },
    });
    return { opId: op.opId, status: 'APPLIED', stop: stateOf(stop) };
  }

  // Времето на телефона не може да е в бъдещето.
  const completedAt = op.completedAt > now ? now : op.completedAt;
  const status = op.type === 'STOP_COMPLETE' ? 'DONE' : 'FAILED';
  // Първо курсът, после спирката — в реда на офиса (PUT/PATCH на курса, махането на Rientro): без deadlock.
  await lockTrip(tx, stop.tripId, dev.companyId);
  // Атомарно: само PENDING спирка се приключва — второто приключване е конфликт.
  const done = await tx.stop.updateMany({
    where: { id: stop.id, status: 'PENDING' },
    data: {
      status,
      completedAt,
      outcomeCode: op.outcomeCode ?? null,
      outcomeNote: op.note ?? null,
      completedByDeviceId: dev.deviceId,
      version: { increment: 1 },
      // „Letta“ важи само докато спирката е за изпълнение (инв. 86): после не служи за нищо.
      readVersion: null,
      ...(op.type === 'STOP_COMPLETE' && op.collectedCents !== undefined
        ? { collectedCents: op.collectedCents }
        : {}),
      ...(op.type === 'STOP_COMPLETE' && op.proofCount !== undefined
        ? { proofsExpected: op.proofCount }
        : {}),
    },
  });
  const fresh = await tx.stop.findUniqueOrThrow({ where: { id: stop.id }, select: stopSelect });
  if (done.count !== 1) return { opId: op.opId, status: 'CONFLICT', stop: stateOf(fresh) };
  await audit(tx, {
    companyId: dev.companyId,
    action: op.type === 'STOP_COMPLETE' ? 'stop.complete' : 'stop.fail',
    entity: 'Stop',
    entityId: stop.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
    meta: {
      outcomeCode: op.outcomeCode ?? null,
      ...(op.type === 'STOP_COMPLETE' && op.collectedCents !== undefined
        ? { collectedCents: op.collectedCents }
        : {}),
    },
  });
  await afterStopClosed(tx, stop.tripId, now);
  if (op.type === 'STOP_FAIL') {
    const reportId = await recordReport(tx, {
      companyId: dev.companyId,
      driverId: dev.driverId,
      tripId: stop.tripId,
      stopId: stop.id,
      kind: 'STOP_FAILED',
      sourceKey: `STOP_FAILED:${stop.id}`,
      meta: { outcomeCode: op.outcomeCode },
      note: op.note ?? null,
      reportedAt: completedAt,
    });
    if (reportId) reports.push(reportId);
  }
  if (op.type === 'STOP_COMPLETE' && opts.podEmail && stop.customerId) {
    await enqueue(
      tx,
      'POD_EMAIL',
      { stopId: stop.id, companyId: dev.companyId },
      new Date(now.getTime() + POD_DELAY_MS),
    );
  }
  return { opId: op.opId, status: 'APPLIED', stop: stateOf(fresh) };
}

export interface SyncOutcome {
  results: OpResult[];
  /** Новите сигнали към офиса (SPEC инв. 81): сигналът по SSE тръгва след транзакцията. */
  reports: string[];
  /** Приложени операции, които не са променили нищо за офиса (STOP_READ без запис) — без сигнал по SSE. */
  quiet: string[];
}

export async function runSync(
  db: PrismaClient,
  dev: DeviceContext,
  ops: SyncOp[],
  now: Date,
  opts: SyncOptions = { podEmail: false },
): Promise<SyncOutcome> {
  return db.$transaction(async (tx) => {
    const results: OpResult[] = [];
    const reports: string[] = [];
    const quiet: string[] = [];
    for (const op of ops) {
      const seen = await tx.syncOp.findUnique({
        where: { deviceId_opId: { deviceId: dev.deviceId, opId: op.opId } },
      });
      if (seen) {
        results.push(seen.result as unknown as OpResult);
        continue;
      }
      const result = await applyOp(tx, dev, op, now, opts, reports, quiet);
      await tx.syncOp.create({
        data: {
          deviceId: dev.deviceId,
          opId: op.opId,
          companyId: dev.companyId,
          result: result as unknown as Prisma.InputJsonObject,
        },
      });
      results.push(result);
    }
    return { results, reports, quiet };
  });
}
