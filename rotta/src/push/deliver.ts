import type { PrismaClient } from '@prisma/client';
import { pushErrorCode, pushPriority } from '../domain/push.js';
import { claimPushJobs, finish } from '../jobs/queue.js';
import { syncMessage, type PushProvider, type PushResult } from './provider.js';

/**
 * Пращането на сигнала „синхронизирай“ до телефоните на шофьора (SPEC инв. 54, 87) — едно място за пътя веднага
 * след записа (API процесът) и за резервата (worker-ът).
 */

/** Името на грешката, с която задачата чака нов опит (finish → след 60 s). */
export const PUSH_RETRY = 'PUSH_RETRY';

export class PushRetryError extends Error {
  override readonly name = PUSH_RETRY;
}

/**
 * До всяко устройство на шофьора: HIGH само за спешен сигнал до устройство без отворен поток. Връща true, ако
 * поне едно устройство иска нов опит.
 */
export async function sendToDriver(
  db: PrismaClient,
  push: PushProvider,
  driverId: string,
  urgent: boolean,
  live: ReadonlySet<string>,
  now: Date,
): Promise<boolean> {
  const devices = await db.device.findMany({
    where: { driverId, revokedAt: null, pushToken: { not: null } },
    select: { id: true, pushToken: true },
  });
  let retry = false;
  for (const d of devices) {
    const token = d.pushToken;
    if (!token) continue;
    let result: PushResult;
    try {
      result = await push.send(token, syncMessage(token, pushPriority(urgent, live.has(d.id))));
    } catch {
      result = { kind: 'RETRY', code: 'SEND_FAILED' };
    }
    // updateMany: устройство, изтрито междувременно, не хвърля и не праща другите повторно.
    if (!result) {
      await db.device.updateMany({ where: { id: d.id }, data: { pushOkAt: now } });
      continue;
    }
    const pushError = pushErrorCode(result.code);
    if (result.kind === 'DEAD_TOKEN') {
      // Само пратеният идентификатор: телефонът може вече да е дал нов (инв. 87).
      await db.device.updateMany({
        where: { id: d.id, pushToken: token },
        data: { pushToken: null, pushFailedAt: now, pushError },
      });
      continue;
    }
    // Грешка в настройката не се повтаря: Google няма да приеме и петия опит (инв. 87).
    if (result.kind === 'RETRY') retry = true;
    await db.device.updateMany({ where: { id: d.id }, data: { pushFailedAt: now, pushError } });
  }
  return retry;
}

/**
 * Веднага след записа: заключва чакащите PUSH_SYNC на шофьорите и ги праща. Неуспешното остава на worker-а
 * (нов опит след 60 s). Без включен push задачите остават — worker-ът ги приключва както досега.
 */
export async function deliverNow(
  db: PrismaClient,
  push: PushProvider,
  driverIds: readonly string[],
  live: ReadonlySet<string>,
  now: Date,
): Promise<void> {
  if (!push.enabled) return;
  const jobs = await claimPushJobs(db, driverIds);
  const byDriver = new Map<string, { urgent: boolean; ids: bigint[] }>();
  for (const job of jobs) {
    const payload = (job.payload ?? {}) as Record<string, unknown>;
    const driverId = typeof payload.driverId === 'string' ? payload.driverId : null;
    if (!driverId) {
      await finish(db, job.id, null);
      continue;
    }
    const group = byDriver.get(driverId) ?? { urgent: false, ids: [] };
    group.urgent ||= payload.urgent === true;
    group.ids.push(job.id);
    byDriver.set(driverId, group);
  }
  for (const [driverId, group] of byDriver) {
    let error: string | null = null;
    try {
      if (await sendToDriver(db, push, driverId, group.urgent, live, now)) error = PUSH_RETRY;
    } catch (e) {
      error = e instanceof Error ? e.name : 'Error';
    }
    // Всяка група се приключва сама: грешка в една не оставя другите заключени за 10 минути.
    for (const id of group.ids) {
      try {
        await finish(db, id, error);
      } catch {
        // Остава заключена; worker-ът я взима след срока на заключването.
      }
    }
  }
}
