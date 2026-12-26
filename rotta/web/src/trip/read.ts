import type { Stop } from '@/api/schemas';

/** Какво офисът вижда за прочитането на спирката (SPEC инв. 86) — без час. */
export type ReadState = 'read' | 'readOld' | 'unread' | null;

/**
 * Само при включена настройка на фирмата и само на чакаща спирка: приключването вдига версията и „prima della
 * modifica“ би било невярно. Без шофьор няма кой да прочете, затова и „Non ancora letta“ няма.
 */
export function readStateOf(
  stop: Pick<Stop, 'status' | 'readVersion' | 'version'>,
  hasDriver: boolean,
  enabled: boolean,
): ReadState {
  if (!enabled || stop.status !== 'PENDING') return null;
  if (stop.readVersion != null) {
    return stop.readVersion >= (stop.version ?? stop.readVersion) ? 'read' : 'readOld';
  }
  return hasDriver ? 'unread' : null;
}
