import { EventEmitter } from 'node:events';

/**
 * Сигналите към офиса (SPEC инв. 47): само какво да се опресни, никога данни — без координати, имена и суми.
 * В паметта на процеса: един сървърен процес обслужва и телефоните, и офиса.
 */
export type OfficeEvent =
  | { type: 'trip'; tripId: string }
  | { type: 'stop'; tripId: string; stopId: string }
  | { type: 'session'; tripId: string }
  | { type: 'position'; tripId: string }
  | { type: 'chat'; driverId: string }
  | { type: 'deliveries'; driverId: string }
  | { type: 'report'; reportId: string; taken?: true }
  /** Commessa е създадена, сменена, отказана, изтрита или внесена (инв. 85: панелът в „Piano“). */
  | { type: 'commesse' }
  /** Отметка, потвърждение или оспорване на месеца (инв. 91): Presenze се опреснява. */
  | { type: 'payroll'; driverId: string };

export type OfficeListener = (event: OfficeEvent) => void;

export class OfficeEvents {
  private readonly bus = new EventEmitter();
  private readonly streams = new Map<string, number>();

  constructor() {
    // Потоците са много (по 5 на потребител): предупреждението за изтичане тук е шум.
    this.bus.setMaxListeners(0);
  }

  /** Само след успешна транзакция — сигнал за промяна, която не е станала, би подвел офиса. */
  emit(companyId: string, event: OfficeEvent): void {
    this.bus.emit(companyId, event);
  }

  subscribe(companyId: string, listener: OfficeListener): () => void {
    this.bus.on(companyId, listener);
    return () => this.bus.off(companyId, listener);
  }

  /** Броят на отворените потоци на потребител (най-много 5 — инв. 47). */
  open(userId: string, max: number): boolean {
    const n = this.streams.get(userId) ?? 0;
    if (n >= max) return false;
    this.streams.set(userId, n + 1);
    return true;
  }

  close(userId: string): void {
    const n = (this.streams.get(userId) ?? 1) - 1;
    if (n <= 0) this.streams.delete(userId);
    else this.streams.set(userId, n);
  }
}
