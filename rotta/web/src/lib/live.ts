import { useEffect, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';

/**
 * Събитията на живо (SPEC инв. 47): сървърът праща само сигнал „опресни“ — данните се четат наново през API-то,
 * с проверката на ролята. EventSource се свързва сам отново; затворен поток (сесията изтече) → /me решава.
 */
type Signal =
  | { type: 'trip' | 'stop' | 'session' | 'position'; tripId: string; stopId?: string }
  | { type: 'chat'; driverId: string }
  | { type: 'deliveries'; driverId: string };

function isSignal(v: unknown): v is Signal {
  if (typeof v !== 'object' || v === null || !('type' in v)) return false;
  const o = v as Record<string, unknown>;
  return o.type === 'chat' || o.type === 'deliveries'
    ? typeof o.driverId === 'string'
    : typeof o.tripId === 'string';
}

export function useLiveEvents(client: QueryClient, enabled: boolean): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/events');
    const onSignal = (e: MessageEvent<string>): void => {
      let data: unknown;
      try {
        data = JSON.parse(e.data);
      } catch {
        return;
      }
      if (!isSignal(data)) return;
      if (data.type === 'chat') {
        void client.invalidateQueries({ queryKey: ['chats'] });
        void client.invalidateQueries({ queryKey: ['chat', data.driverId] });
        return;
      }
      if (data.type === 'deliveries') {
        void client.invalidateQueries({ queryKey: ['deliveries', data.driverId] });
        return;
      }
      if (data.type === 'position') {
        void client.invalidateQueries({ queryKey: ['live'] });
        return;
      }
      // Свършена спирка може да е доставка — броячът в „Consegne“ се опреснява (инв. 78).
      if (data.type === 'stop') void client.invalidateQueries({ queryKey: ['deliveries'] });
      void client.invalidateQueries({ queryKey: ['board'] });
      void client.invalidateQueries({ queryKey: ['trips'] });
      void client.invalidateQueries({ queryKey: ['trip', data.tripId] });
    };
    for (const type of ['trip', 'stop', 'session', 'position', 'chat', 'deliveries']) {
      source.addEventListener(type, onSignal as EventListener);
    }
    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      if (source.readyState === EventSource.CLOSED)
        void client.invalidateQueries({ queryKey: ['me'] });
    };
    return () => {
      source.close();
      setConnected(false);
    };
  }, [client, enabled]);
  return connected;
}
