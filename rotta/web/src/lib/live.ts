import { useEffect, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { emitReportSignal } from './reportSignals';

/**
 * Събитията на живо (SPEC инв. 47): сървърът праща само сигнал „опресни“ — данните се четат наново през API-то,
 * с проверката на ролята. EventSource се свързва сам отново; затворен поток (сесията изтече) → /me решава.
 */
type Signal =
  | { type: 'trip' | 'stop' | 'session' | 'position'; tripId: string; stopId?: string }
  | { type: 'chat'; driverId: string }
  | { type: 'deliveries'; driverId: string }
  | { type: 'report'; reportId: string; taken?: boolean }
  | { type: 'commesse' }
  | { type: 'payroll'; driverId: string };

function isSignal(v: unknown): v is Signal {
  if (typeof v !== 'object' || v === null || !('type' in v)) return false;
  const o = v as Record<string, unknown>;
  if (o.type === 'report') return typeof o.reportId === 'string';
  if (o.type === 'commesse') return true;
  return o.type === 'chat' || o.type === 'deliveries' || o.type === 'payroll'
    ? typeof o.driverId === 'string'
    : typeof o.tripId === 'string';
}

/** Позициите на живо се четат най-много веднъж на 15 s — всяко четене е ред в одита (SPEC инв. 80). */
export const LIVE_THROTTLE_MS = 15_000;
/**
 * Часовете се смятат наново най-много веднъж на 3 s: сутрин много шофьори отбелязват наведнъж, а всяко четене на
 * решетката е сметка за всички и ред в одита за всеки шофьор (SPEC инв. 91).
 */
export const PAYROLL_DEBOUNCE_MS = 3_000;

export function useLiveEvents(client: QueryClient, enabled: boolean): boolean {
  const [connected, setConnected] = useState(false);
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/events');
    let liveTimer: ReturnType<typeof setTimeout> | undefined;
    let payrollTimer: ReturnType<typeof setTimeout> | undefined;
    const refreshPayroll = (): void => {
      clearTimeout(payrollTimer);
      payrollTimer = setTimeout(() => {
        payrollTimer = undefined;
        void client.invalidateQueries({ queryKey: ['payroll'] });
      }, PAYROLL_DEBOUNCE_MS);
    };
    const refreshLive = (): void => {
      if (liveTimer) return;
      // Последното четене е времето на самата заявка — броят се и първото четене на картата (с всяка цел).
      const last = Math.max(
        0,
        ...client
          .getQueryCache()
          .findAll({ queryKey: ['live'] })
          .map((q) => q.state.dataUpdatedAt),
      );
      const wait = Math.max(0, last + LIVE_THROTTLE_MS - Date.now());
      liveTimer = setTimeout(() => {
        liveTimer = undefined;
        void client.invalidateQueries({ queryKey: ['live'] });
      }, wait);
    };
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
      // Сигнал от шофьор (инв. 81): списъкът и броячът се четат наново; само новият отваря прозорец и звъни.
      if (data.type === 'report') {
        void client.invalidateQueries({ queryKey: ['reports'] });
        if (data.taken !== true) emitReportSignal(data.reportId);
        return;
      }
      // Commessa е създадена, сменена или внесена — списъците и панелът в „Piano“ (инв. 85).
      if (data.type === 'commesse') {
        void client.invalidateQueries({ queryKey: ['commesse'] });
        return;
      }
      // Отметка, поправка или потвърждение на месеца (инв. 91): решетката и месецът се смятат наново.
      if (data.type === 'payroll') {
        refreshPayroll();
        return;
      }
      if (data.type === 'deliveries') {
        void client.invalidateQueries({ queryKey: ['deliveries', data.driverId] });
        return;
      }
      if (data.type === 'position') {
        refreshLive();
        return;
      }
      // Пауза, продължаване и край на сесията не пращат позиция — списъкът на живо научава за тях оттук.
      if (data.type === 'session') refreshLive();
      // Курсът взима или връща commesse — състоянието им се смята от него (инв. 84).
      if (data.type === 'trip') void client.invalidateQueries({ queryKey: ['commesse'] });
      // Свършена спирка може да е доставка — броячът в „Consegne“ се опреснява (инв. 78).
      if (data.type === 'stop') void client.invalidateQueries({ queryKey: ['deliveries'] });
      void client.invalidateQueries({ queryKey: ['board'] });
      void client.invalidateQueries({ queryKey: ['trips'] });
      void client.invalidateQueries({ queryKey: ['trip', data.tripId] });
    };
    for (const type of [
      'trip',
      'stop',
      'session',
      'position',
      'chat',
      'deliveries',
      'report',
      'commesse',
      'payroll',
    ]) {
      source.addEventListener(type, onSignal as EventListener);
    }
    source.onopen = () => setConnected(true);
    source.onerror = () => {
      setConnected(false);
      if (source.readyState === EventSource.CLOSED)
        void client.invalidateQueries({ queryKey: ['me'] });
    };
    return () => {
      clearTimeout(liveTimer);
      clearTimeout(payrollTimer);
      source.close();
      setConnected(false);
    };
  }, [client, enabled]);
  return connected;
}
