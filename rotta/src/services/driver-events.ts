import { EventEmitter } from 'node:events';
import type { Tx } from '../http/deps.js';
import { urgentFor, type TripChange } from '../domain/push.js';
import { enqueue, waitingJob } from '../jobs/queue.js';

/**
 * Сигналите към отвореното приложение на шофьора (SPEC инв. 79): само „синхронизирай“, никога данни. В паметта
 * на API процеса — там се пишат всички PUSH_SYNC (тест). Push през FCM тръгва от същото място веднага (инв. 87).
 */

type Listener = () => void;

/** Пращането веднага след сигнала (инв. 87): шофьорите и устройствата с отворен поток. */
export type SignalHook = (
  companyId: string,
  driverIds: readonly string[],
  live: ReadonlySet<string>,
) => void;

export class DriverEvents {
  private readonly bus = new EventEmitter();
  /** Отворените потоци по устройство, най-старият първи. */
  private readonly streams = new Map<string, { id: number; close: () => void }[]>();
  private seq = 0;
  private hook: SignalHook | null = null;

  constructor() {
    // Слушателите са по един на поток; предупреждението за изтичане тук е шум.
    this.bus.setMaxListeners(0);
  }

  /** Само след успешна транзакция — иначе телефонът би синхронизирал промяна, която не е станала. */
  emit(companyId: string, driverId: string): void {
    this.bus.emit(`${companyId}:${driverId}`);
  }

  /** createApp свързва тук push-а (инв. 87); без кука (CLI, тестове на услуги) не се праща нищо. */
  onSignal(hook: SignalHook): void {
    this.hook = hook;
  }

  /** Устройствата, които в момента държат поток — приложението им е отпред. */
  liveDevices(): ReadonlySet<string> {
    return new Set(this.streams.keys());
  }

  /** След commit: сигнал по SSE до всеки шофьор, после push веднага. */
  signal(companyId: string, driverIds: readonly string[]): void {
    for (const driverId of driverIds) this.emit(companyId, driverId);
    if (driverIds.length) this.hook?.(companyId, driverIds, this.liveDevices());
  }

  subscribe(companyId: string, driverId: string, listener: Listener): () => void {
    const key = `${companyId}:${driverId}`;
    this.bus.on(key, listener);
    return () => this.bus.off(key, listener);
  }

  /**
   * Нов поток на устройството; над `max` затваря най-стария (телефон, който се свързва наново, не чака старата
   * връзка да изтече). Връща функцията за освобождаване.
   */
  open(deviceId: string, max: number, close: () => void): () => void {
    const id = ++this.seq;
    const list = this.streams.get(deviceId) ?? [];
    list.push({ id, close });
    this.streams.set(deviceId, list);
    while (list.length > max) list.shift()?.close();
    return () => {
      const now = this.streams.get(deviceId);
      if (!now) return;
      const rest = now.filter((s) => s.id !== id);
      if (rest.length) this.streams.set(deviceId, rest);
      else this.streams.delete(deviceId);
    };
  }
}

/**
 * В транзакцията: PUSH_SYNC за FCM и шофьорът се запомня в `pending`. След успешния commit маршрутът вика
 * `signalDrivers` със същото множество — така сигналът и push-ът не се разминават. `urgent` — телефонът ще покаже
 * известие (инв. 87); втори, спешен повод за същия шофьор вдига вече записаната задача.
 */
export async function syncDriver(
  tx: Tx,
  driverId: string | null,
  pending: Set<string>,
  urgent = false,
): Promise<void> {
  if (!driverId) return;
  if (pending.has(driverId)) {
    if (urgent) {
      await tx.job.updateMany({
        where: waitingJob('PUSH_SYNC', 'driverId', driverId),
        data: { payload: { driverId, urgent: true } },
      });
    }
    return;
  }
  pending.add(driverId);
  await enqueue(tx, 'PUSH_SYNC', { driverId, urgent });
}

/** Курс е създаден или сменен: сигнал до двамата шофьори, спешен само там, където ще има известие. */
export async function syncTripDrivers(
  tx: Tx,
  change: TripChange,
  pending: Set<string>,
  now: Date,
): Promise<void> {
  for (const driverId of [change.beforeDriverId, change.afterDriverId]) {
    if (driverId) await syncDriver(tx, driverId, pending, urgentFor(driverId, change, now));
  }
}

export function signalDrivers(
  events: DriverEvents,
  companyId: string,
  pending: Iterable<string>,
): void {
  events.signal(companyId, [...pending]);
}
