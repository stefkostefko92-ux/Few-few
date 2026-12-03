import { EventEmitter } from 'node:events';
import type { Tx } from '../http/deps.js';
import { enqueue } from '../jobs/queue.js';

/**
 * Сигналите към отвореното приложение на шофьора (SPEC инв. 79): само „синхронизирай“, никога данни. В паметта
 * на API процеса — там се пишат всички PUSH_SYNC (тест). FCM (worker-ът) остава за телефон във фонов режим.
 */

type Listener = () => void;

export class DriverEvents {
  private readonly bus = new EventEmitter();
  /** Отворените потоци по устройство, най-старият първи. */
  private readonly streams = new Map<string, { id: number; close: () => void }[]>();
  private seq = 0;

  constructor() {
    // Слушателите са по един на поток; предупреждението за изтичане тук е шум.
    this.bus.setMaxListeners(0);
  }

  /** Само след успешна транзакция — иначе телефонът би синхронизирал промяна, която не е станала. */
  emit(companyId: string, driverId: string): void {
    this.bus.emit(`${companyId}:${driverId}`);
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
 * `signalDrivers` със същото множество — така сигналът и push-ът не се разминават.
 */
export async function syncDriver(
  tx: Tx,
  driverId: string | null,
  pending: Set<string>,
): Promise<void> {
  if (!driverId || pending.has(driverId)) return;
  pending.add(driverId);
  await enqueue(tx, 'PUSH_SYNC', { driverId });
}

export function signalDrivers(
  events: DriverEvents,
  companyId: string,
  pending: Iterable<string>,
): void {
  for (const driverId of pending) events.emit(companyId, driverId);
}
