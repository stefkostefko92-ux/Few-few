import type { Stop } from '@/api/schemas';

/** Какво офисът вижда за прочитането на спирката (SPEC инв. 86). */
export type ReadState = { kind: 'read' | 'readOld'; at: string } | { kind: 'unread' } | null;

/**
 * Само на чакаща спирка: приключването вдига версията и „prima della modifica“ би било невярно. Без шофьор няма кой
 * да прочете, затова и „Non ancora letta“ няма.
 */
export function readStateOf(
  stop: Pick<Stop, 'status' | 'readAt' | 'readVersion' | 'version'>,
  hasDriver: boolean,
): ReadState {
  if (stop.status !== 'PENDING') return null;
  if (stop.readAt && stop.readVersion != null) {
    const current = stop.readVersion >= (stop.version ?? stop.readVersion);
    return { kind: current ? 'read' : 'readOld', at: stop.readAt };
  }
  return hasDriver ? { kind: 'unread' } : null;
}
