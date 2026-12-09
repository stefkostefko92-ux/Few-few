import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { osrmLegs } from '../../routing/osrm.js';
import { conflict, notFound, parse } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { settingsOf, type AppDeps } from '../deps.js';

/**
 * Км и време от телефона до спирката (SPEC инв. 59). Позицията идва в тялото (не в адреса, който може да
 * влезе в логове на прокси), ползва се само за тази заявка и не се пази, не се логва, не влиза в одита.
 */

const RouteBody = z.strictObject({
  stopId: z.uuid(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

export function driverRouteRoutes(deps: AppDeps): Router {
  const r = Router();
  const auth = deviceSession(deps);
  const limiter = rateLimit({
    windowMs: 60_000,
    limit: 30,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (_req, res) => deviceOf(res).deviceId,
    handler: (_req, res) => {
      res.status(429).json({ error: 'RATE_LIMITED' });
    },
  });

  r.post('/route', auth, limiter, express.json({ limit: '4kb' }), async (req, res) => {
    const body = parse(RouteBody, req.body);
    const dev = deviceOf(res);
    const stop = await deps.db.stop.findFirst({
      where: { id: body.stopId, companyId: dev.companyId, trip: { driverId: dev.driverId } },
      select: { lat: true, lng: true, status: true },
    });
    if (!stop) throw notFound();
    if (stop.status !== 'PENDING') throw conflict('STOP_CLOSED');
    const url = (await settingsOf(deps).routing()).osrmUrl;
    if (!url) throw conflict('ROUTING_OFF');
    if (stop.lat === null || stop.lng === null) throw conflict('NO_COORDS');
    const [leg] = await osrmLegs(url, [
      { lat: body.lat, lng: body.lng },
      { lat: stop.lat, lng: stop.lng },
    ]);
    res.json({ distanceM: leg!.distanceM, durationS: leg!.durationS });
  });

  return r;
}
