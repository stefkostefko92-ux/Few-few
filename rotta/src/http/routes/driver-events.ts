import { Router, type Response } from 'express';
import { bearerOf, deviceOf, deviceSession, resolveDevice } from '../guards.js';
import { driverEventsOf, type AppDeps } from '../deps.js';

/**
 * Потокът към отвореното приложение на шофьора (SPEC инв. 79): SSE само със сигнал `sync`, без данни.
 * Устройството се проверява при отваряне, при всеки сигнал и на всеки 60 с — отменено устройство губи потока.
 */

const MAX_STREAMS = 2;
const HEARTBEAT_MS = 25_000;
const RECHECK_MS = 60_000;
const MAX_BUFFER = 64 * 1024;

export function driverEventRoutes(deps: AppDeps): Router {
  const r = Router();
  const events = driverEventsOf(deps);

  r.get('/events', deviceSession(deps), (req, res: Response) => {
    const dev = deviceOf(res);
    const token = bearerOf(req);

    let closed = false;
    let checking: Promise<boolean> | null = null;
    let heartbeat: NodeJS.Timeout | undefined;
    let timer: NodeJS.Timeout | undefined;
    let unsubscribe: () => void = () => undefined;
    let release: () => void = () => undefined;

    /** Единственият изход: идемпотентен, чисти абонамента, таймерите и мястото на устройството. */
    const stop = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearInterval(timer);
      unsubscribe();
      release();
      if (!res.writableEnded) res.end();
    };
    res.on('close', stop);
    if (req.destroyed) return stop();

    const write = (chunk: string): void => {
      if (closed) return;
      // Клиент, който не чете: буферът расте без край — затваряме.
      if (res.writableLength > MAX_BUFFER) return stop();
      res.write(chunk);
    };

    /** Същата проверка като при всяка заявка; изтекъл токен също затваря — телефонът идва с нов. */
    const recheck = (): Promise<boolean> => {
      checking ??= (async () => {
        try {
          const now = await resolveDevice(deps, token);
          return (
            now !== null &&
            !now.mustChangePassword &&
            now.device.deviceId === dev.deviceId &&
            now.device.driverId === dev.driverId &&
            now.device.companyId === dev.companyId
          );
        } catch {
          return false;
        } finally {
          checking = null;
        }
      })();
      return checking;
    };

    const deliver = async (): Promise<void> => {
      if (closed) return;
      if (!(await recheck())) return stop();
      write('event: sync\ndata: {}\n\n');
    };

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      // nginx не буферира потока.
      'X-Accel-Buffering': 'no',
    });
    write('retry: 5000\n\n');

    release = events.open(dev.deviceId, MAX_STREAMS, stop);
    unsubscribe = events.subscribe(dev.companyId, dev.driverId, () => {
      void deliver();
    });
    heartbeat = setInterval(() => write(': ping\n\n'), HEARTBEAT_MS);
    timer = setInterval(() => {
      void recheck().then((ok) => {
        if (!ok) stop();
      });
    }, RECHECK_MS);
  });

  return r;
}
