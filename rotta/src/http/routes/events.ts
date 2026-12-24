import { Router, type Response } from 'express';
import { atLeast, type Role } from '../../domain/roles.js';
import { loadProfile, seesPositions } from '../../services/tracking.js';
import type { OfficeEvent } from '../../services/events.js';
import { HttpError } from '../errors.js';
import {
  SESSION_COOKIE,
  companyOf,
  officeOf,
  requireRole,
  resolveOffice,
  type OfficeContext,
} from '../guards.js';
import { eventsOf, type AppDeps } from '../deps.js';

/**
 * Събитията за офиса (SPEC инв. 47): SSE със сигнали без данни. Сесията, членството и ролята се проверяват наново
 * при всяко събитие (при позициите — най-рядко на 5 с) и на всеки 60 с; позициите — само за ролите от
 * liveViewRoles.
 */

const MAX_STREAMS = 5;
const HEARTBEAT_MS = 25_000;
const RECHECK_MS = 60_000;
const RECHECK_ON_EVENT_MS = 5_000;
const MAX_BUFFER = 64 * 1024;

async function seesLive(deps: AppDeps, o: OfficeContext, companyId: string): Promise<boolean> {
  return seesPositions(await loadProfile(deps.db, companyId), o);
}

export function eventRoutes(deps: AppDeps): Router {
  const r = Router();
  const events = eventsOf(deps);

  r.get('/events', requireRole('VIEWER'), async (req, res: Response) => {
    const companyId = companyOf(res);
    const office = officeOf(res);
    const token = String(req.cookies?.[SESSION_COOKIE] ?? '');
    if (!events.open(office.userId, MAX_STREAMS)) throw new HttpError(429, 'TOO_MANY_STREAMS');

    let closed = false;
    let live = false;
    let role: Role | null = office.role;
    let checkedAt = Date.now();
    let checking: Promise<boolean> | null = null;
    let unsubscribe: () => void = () => undefined;
    let heartbeat: NodeJS.Timeout | undefined;
    let timer: NodeJS.Timeout | undefined;

    /** Единственият изход: идемпотентен, чисти абонамента, таймерите и брояча при всеки път (инв. 55). */
    const stop = (): void => {
      if (closed) return;
      closed = true;
      clearInterval(heartbeat);
      clearInterval(timer);
      unsubscribe();
      events.close(office.userId);
      if (!res.writableEnded) res.end();
    };
    // Закача се ПРЕДИ първия await: затваряне по време на проверката иначе се изпуска и потокът остава.
    res.on('close', stop);

    const write = (chunk: string): void => {
      if (closed) return;
      // Клиент, който не чете: буферът расте без край — затваряме (инв. 55).
      if (res.writableLength > MAX_BUFFER) return stop();
      res.write(chunk);
    };

    try {
      live = await seesLive(deps, office, companyId);
    } catch (e) {
      stop();
      throw e;
    }
    if (closed || req.destroyed) return stop();

    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
      // nginx не буферира потока.
      'X-Accel-Buffering': 'no',
    });
    write('retry: 5000\n\n');

    /** Същата проверка като при всяка заявка; невалидна сесия или друга фирма затваря потока. */
    const recheck = (): Promise<boolean> => {
      checking ??= (async () => {
        try {
          const now = await resolveOffice(deps, token);
          // Понижен до PAYROLL (ранг 0) — потокът спира: новата връзка също не минава (payrollScope).
          if (!now || now.companyId !== companyId || !now.role || !atLeast(now.role, 'VIEWER')) {
            return false;
          }
          role = now.role;
          live = await seesLive(deps, now, companyId);
          checkedAt = Date.now();
          return true;
        } catch {
          return false;
        } finally {
          checking = null;
        }
      })();
      return checking;
    };

    const deliver = async (e: OfficeEvent): Promise<void> => {
      if (closed) return;
      // При всяко събитие; позициите са чести — за тях най-рядко на 5 с.
      const due = e.type !== 'position' || Date.now() - checkedAt >= RECHECK_ON_EVENT_MS;
      if (due && !(await recheck())) return stop();
      if (closed || (e.type === 'position' && !live)) return;
      // Кога отбелязва шофьорът е от часовете за заплатите — само за MANAGER+ (SPEC инв. 91).
      if (e.type === 'payroll' && !(role && atLeast(role, 'MANAGER'))) return;
      write(`event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`);
    };

    unsubscribe = events.subscribe(companyId, (e) => {
      void deliver(e);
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
