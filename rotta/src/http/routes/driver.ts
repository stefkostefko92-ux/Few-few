import express, { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { activate, refresh, revokeDevice } from '../../services/devices.js';
import { audit } from '../../services/audit.js';
import { SyncBody, runSync } from '../../services/sync.js';
import {
  ingestPositions,
  loadProfile,
  setBreak,
  startSession,
  stopSession,
} from '../../services/tracking.js';
import { storeImage } from '../../services/attachments.js';
import { HttpError, notFound, parse, unauthorized } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { imageError } from './files.js';
import { nowOf, type AppDeps } from '../deps.js';

/** API на шофьорското приложение: Bearer токен на устройството, без бисквитки (CSRF не важи). */

const ActivateBody = z.strictObject({
  code: z.string().max(200),
  label: z.string().trim().max(80).optional(),
});
const RefreshBody = z.strictObject({ refreshToken: z.string().max(200) });
const StartBody = z.strictObject({ tripId: z.uuid() });
/** Непознатите полета (напр. скорост) се изпускат тихо — скоростта не се приема (инв. 16). */
const Sample = z.object({
  recordedAt: z.iso.datetime({ offset: true }).transform((d) => new Date(d)),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000).optional(),
});
/** sessionId е задължителен: закъсняла проба или команда от стар курс не пипа новата сесия (инв. 17). */
const SessionRef = z.strictObject({ sessionId: z.uuid() });
const PositionsBody = z.strictObject({
  sessionId: z.uuid(),
  samples: z.array(Sample).min(1).max(500),
});
const PushTokenBody = z.strictObject({ token: z.string().min(16).max(4096) });
const AttachmentQuery = z.object({
  stopId: z.uuid(),
  kind: z.enum(['PHOTO', 'SCAN', 'SIGNATURE']),
});

export function driverRoutes(deps: AppDeps): Router {
  const r = Router();
  const limiter = rateLimit({
    windowMs: 15 * 60_000,
    limit: deps.config.authRateLimit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'RATE_LIMITED' },
  });
  const json = express.json({ limit: '1mb' });

  r.post('/activate', limiter, json, async (req, res) => {
    const body = parse(ActivateBody, req.body);
    const out = await activate(
      deps.db,
      body.code,
      body.label ?? null,
      deps.config.deviceJwtSecret,
      nowOf(deps),
    );
    if (!out.ok) throw unauthorized('INVALID_CODE');
    const [driver, company] = await Promise.all([
      deps.db.driver.findUniqueOrThrow({
        where: { id: out.driverId },
        select: { id: true, firstName: true, lastName: true, locale: true },
      }),
      deps.db.company.findUniqueOrThrow({
        where: { id: out.companyId },
        select: { id: true, name: true },
      }),
    ]);
    res.json({ ...out.pair, driver, company });
  });

  r.post('/token/refresh', limiter, json, async (req, res) => {
    const body = parse(RefreshBody, req.body);
    const pair = await refresh(
      deps.db,
      body.refreshToken,
      deps.config.deviceJwtSecret,
      nowOf(deps),
    );
    if (!pair) throw unauthorized('INVALID_TOKEN');
    res.json(pair);
  });

  const auth = deviceSession(deps);

  r.get('/trips', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const since = new Date(nowOf(deps).getTime() - 7 * 86_400_000);
    const trips = await deps.db.trip.findMany({
      where: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        OR: [{ status: { in: ['PLANNED', 'IN_PROGRESS'] } }, { date: { gte: since } }],
      },
      include: {
        vehicle: { select: { plate: true } },
        trailer: { select: { plate: true } },
        stops: {
          orderBy: { seq: 'asc' },
          include: {
            parcels: { select: { barcode: true, scannedAt: true } },
            // Само името и телефона — за бутона „Chiama“ (инв. 38); имейл и ДДС номер не отиват на телефона.
            customer: { select: { name: true, phone: true } },
          },
        },
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    res.json({ trips });
  });

  r.post('/sync', auth, json, async (req, res) => {
    const body = parse(SyncBody, req.body);
    const results = await runSync(deps.db, deviceOf(res), body.ops, nowOf(deps));
    res.json({ results });
  });

  r.post('/tracking/start', auth, json, async (req, res) => {
    const body = parse(StartBody, req.body);
    res.json(await startSession(deps.db, deviceOf(res), body.tripId, nowOf(deps)));
  });
  r.post('/tracking/break', auth, json, async (req, res) => {
    const { sessionId } = parse(SessionRef, req.body);
    const at = await setBreak(deps.db, deviceOf(res), sessionId, true, nowOf(deps));
    res.json({ ok: true, at });
  });
  r.post('/tracking/resume', auth, json, async (req, res) => {
    const { sessionId } = parse(SessionRef, req.body);
    const at = await setBreak(deps.db, deviceOf(res), sessionId, false, nowOf(deps));
    res.json({ ok: true, at });
  });
  r.post('/tracking/stop', auth, json, async (req, res) => {
    const { sessionId } = parse(SessionRef, req.body);
    await stopSession(deps.db, deviceOf(res), sessionId, nowOf(deps));
    res.json({ ok: true });
  });

  r.post('/positions', auth, json, async (req, res) => {
    const body = parse(PositionsBody, req.body);
    res.json(
      await ingestPositions(deps.db, deviceOf(res), body.sessionId, body.samples, nowOf(deps)),
    );
  });

  /** „Отвържи телефона“: отписва само това устройство и затваря сесията му (SPEC инв. 37). */
  r.post('/logout', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const now = nowOf(deps);
    await deps.db.$transaction(async (tx) => {
      await revokeDevice(tx, dev.deviceId, now, 'LOGOUT');
      await audit(tx, {
        companyId: dev.companyId,
        action: 'device.logout',
        entity: 'Device',
        entityId: dev.deviceId,
        actorDeviceId: dev.deviceId,
        subjectDriverId: dev.driverId,
      });
    });
    res.json({ ok: true });
  });

  /** Прозрачност за шофьора (инв. 20): какво се следи, по какво право и докога се пази. */
  r.get('/tracking/me', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const profile = await loadProfile(deps.db, dev.companyId);
    const session = await deps.db.trackingSession.findFirst({
      where: { deviceId: dev.deviceId, endedAt: null },
      include: { breaks: { where: { endedAt: null }, select: { id: true } } },
    });
    const { liveViewRoles, ...rest } = profile;
    res.json({
      profile: { ...rest, liveViewRoles },
      session: session
        ? {
            open: true,
            tripId: session.tripId,
            startedAt: session.startedAt,
            onBreak: session.breaks.length > 0,
          }
        : { open: false },
    });
  });

  /** Правото на достъп (чл. 15 GDPR) от самото приложение: собствените позиции, нищо чуждо (инв. 33). */
  r.get('/tracking/history', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const positions = await deps.db.positionSample.findMany({
      where: { companyId: dev.companyId, driverId: dev.driverId },
      orderBy: { recordedAt: 'desc' },
      select: {
        recordedAt: true,
        lat: true,
        lng: true,
        accuracyM: true,
        tripId: true,
        purgeAt: true,
      },
      take: 5000,
    });
    res.json({ positions });
  });

  /** Токенът за push — само за сигнала „синхронизирай“ (инв. 34). */
  r.post('/push-token', auth, json, async (req, res) => {
    const body = parse(PushTokenBody, req.body);
    const dev = deviceOf(res);
    await deps.db.device.update({ where: { id: dev.deviceId }, data: { pushToken: body.token } });
    res.json({ ok: true });
  });

  r.post(
    '/attachments',
    auth,
    express.raw({ type: () => true, limit: deps.config.maxImageBytes }),
    async (req, res) => {
      const dev = deviceOf(res);
      const q = parse(AttachmentQuery, req.query);
      const stop = await deps.db.stop.findFirst({
        where: { id: q.stopId, companyId: dev.companyId, trip: { driverId: dev.driverId } },
        select: { id: true },
      });
      if (!stop) throw notFound();
      if (!Buffer.isBuffer(req.body) || !req.body.length) throw new HttpError(400, 'EMPTY_BODY');
      const stored = await storeImage(deps.db, deps.config, {
        companyId: dev.companyId,
        stopId: stop.id,
        kind: q.kind,
        raw: req.body,
        createdByDeviceId: dev.deviceId,
      }).catch(imageError);
      res.status(201).json(stored);
    },
  );

  return r;
}
