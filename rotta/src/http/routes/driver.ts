import { brandForDevice } from '../../services/brand.js';
import express, { Router } from 'express';
import { z } from 'zod';
import { SyncBody, runSync } from '../../services/sync.js';
import {
  ingestPositions,
  loadProfile,
  setBreak,
  startSession,
  stopSession,
} from '../../services/tracking.js';
import { storeImage } from '../../services/attachments.js';
import { HttpError, notFound, parse } from '../errors.js';
import { deviceOf, deviceSession } from '../guards.js';
import { imageError } from './files.js';
import { eventsOf, nowOf, settingsOf, type AppDeps } from '../deps.js';

/** API на шофьорското приложение: Bearer токен на устройството, без бисквитки (CSRF не важи). */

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
  const json = express.json({ limit: '1mb' });

  const auth = deviceSession(deps);
  const events = eventsOf(deps);

  /**
   * Сигналите към офиса са най-добро усилие (инв. 55): промяната вече е записана — грешка тук не бива да връща
   * 500 на телефона, иначе той повтаря запис, който е станал.
   */
  const bestEffort =
    <A extends unknown[]>(fn: (...args: A) => Promise<void>) =>
    async (...args: A): Promise<void> => {
      try {
        await fn(...args);
      } catch (e) {
        deps.logger.warn(
          { kind: e instanceof Error ? e.name : 'Error' },
          'сигналът към офиса не мина',
        );
      }
    };

  /** Сигнал към офиса след успешната транзакция (SPEC инв. 47): кои спирки и курсове да опресни. */
  const stopsChanged = bestEffort(async (companyId: string, stopIds: string[]): Promise<void> => {
    if (!stopIds.length) return;
    const rows = await deps.db.stop.findMany({
      where: { companyId, id: { in: [...new Set(stopIds)] } },
      select: { id: true, tripId: true },
    });
    for (const s of rows) events.emit(companyId, { type: 'stop', tripId: s.tripId, stopId: s.id });
    for (const tripId of new Set(rows.map((s) => s.tripId))) {
      events.emit(companyId, { type: 'trip', tripId });
    }
  });
  const sessionChanged = bestEffort(async (companyId: string, sessionId: string): Promise<void> => {
    const s = await deps.db.trackingSession.findFirst({
      where: { id: sessionId, companyId },
      select: { tripId: true },
    });
    if (s) events.emit(companyId, { type: 'session', tripId: s.tripId });
  });
  const positionsArrived = bestEffort(
    async (companyId: string, sessionId: string): Promise<void> => {
      const s = await deps.db.trackingSession.findFirst({
        where: { id: sessionId, companyId },
        select: { tripId: true },
      });
      // Само сигнал „има нова позиция“; самата позиция се чете през /live с проверка на ролята (инв. 18).
      if (s) events.emit(companyId, { type: 'position', tripId: s.tripId });
    },
  );

  r.get('/trips', auth, async (_req, res) => {
    const dev = deviceOf(res);
    const since = new Date(nowOf(deps).getTime() - 7 * 86_400_000);
    const trips = await deps.db.trip.findMany({
      where: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        OR: [{ status: { in: ['PLANNED', 'IN_PROGRESS'] } }, { date: { gte: since } }],
      },
      // Явен списък (allowlist): ново поле на курса в офиса не стига до телефона само по себе си (инв. 71).
      select: {
        id: true,
        companyId: true,
        reference: true,
        date: true,
        driverId: true,
        vehicleId: true,
        trailerId: true,
        status: true,
        notes: true,
        version: true,
        odometerStartKm: true,
        odometerEndKm: true,
        createdAt: true,
        updatedAt: true,
        checklistRun: { select: { submittedAt: true, issues: true } },
        vehicle: { select: { plate: true } },
        trailer: { select: { plate: true } },
        stops: {
          orderBy: { seq: 'asc' },
          include: {
            parcels: { select: { barcode: true, scannedAt: true } },
            // Само името и телефона — за бутона „Chiama“ (инв. 38); имейл и ДДС номер не отиват на телефона.
            customer: { select: { name: true, phone: true } },
            // Номерът и референцията на commessa-та (инв. 84) и само името на клиента ѝ — „Per conto di“
            // (инв. 86). Цената и останалото за клиента не отиват (инв. 71).
            commessa: {
              select: {
                id: true,
                number: true,
                year: true,
                reference: true,
                customer: { select: { name: true } },
              },
            },
          },
        },
      },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    });
    // „checklist“: попълнен ли е чеклистът на курса и колко проблема има (инв. 58). Цената и възложителят
    // (инв. 71) не отиват на телефона.
    res.json({
      trips: trips.map(({ checklistRun, ...t }) => ({ ...t, checklist: checklistRun })),
    });
  });

  r.post('/sync', auth, json, async (req, res) => {
    const body = parse(SyncBody, req.body);
    const dev = deviceOf(res);
    const { results, reports } = await runSync(deps.db, dev, body.ops, nowOf(deps), {
      podEmail: (await settingsOf(deps).current()).smtp !== null,
    });
    const applied = new Set(results.filter((x) => x.status === 'APPLIED').map((x) => x.opId));
    const done = body.ops.filter((op) => applied.has(op.opId));
    await stopsChanged(
      dev.companyId,
      done.flatMap((op) => ('stopId' in op ? [op.stopId] : [])),
    );
    for (const op of done) {
      if (op.type === 'CHECKLIST_SUBMIT')
        events.emit(dev.companyId, { type: 'trip', tripId: op.tripId });
    }
    if (done.some((op) => op.type === 'CHAT_SEND')) {
      events.emit(dev.companyId, { type: 'chat', driverId: dev.driverId });
    }
    for (const reportId of reports) events.emit(dev.companyId, { type: 'report', reportId });
    res.json({ results });
  });

  r.post('/tracking/start', auth, json, async (req, res) => {
    const body = parse(StartBody, req.body);
    const dev = deviceOf(res);
    const out = await startSession(deps.db, dev, body.tripId, nowOf(deps));
    events.emit(dev.companyId, { type: 'session', tripId: body.tripId });
    res.json(out);
  });
  r.post('/tracking/break', auth, json, async (req, res) => {
    const { sessionId } = parse(SessionRef, req.body);
    const at = await setBreak(deps.db, deviceOf(res), sessionId, true, nowOf(deps));
    await sessionChanged(deviceOf(res).companyId, sessionId);
    res.json({ ok: true, at });
  });
  r.post('/tracking/resume', auth, json, async (req, res) => {
    const { sessionId } = parse(SessionRef, req.body);
    const at = await setBreak(deps.db, deviceOf(res), sessionId, false, nowOf(deps));
    await sessionChanged(deviceOf(res).companyId, sessionId);
    res.json({ ok: true, at });
  });
  r.post('/tracking/stop', auth, json, async (req, res) => {
    const { sessionId } = parse(SessionRef, req.body);
    await stopSession(deps.db, deviceOf(res), sessionId, nowOf(deps));
    await sessionChanged(deviceOf(res).companyId, sessionId);
    res.json({ ok: true });
  });

  r.post('/positions', auth, json, async (req, res) => {
    const body = parse(PositionsBody, req.body);
    const dev = deviceOf(res);
    const out = await ingestPositions(deps.db, dev, body.sessionId, body.samples, nowOf(deps));
    if (out.accepted > 0) await positionsArrived(dev.companyId, body.sessionId);
    res.json(out);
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
      // Брандът на фирмата (инв. 62) — тук, за да не е още една заявка във всеки кръг на синхронизацията.
      company: await brandForDevice(deps.db, dev.companyId),
      // Публичните данни на Firebase от мастър панела (SPEC инв. 63) — телефонът ги ползва без нов APK.
      push: (await settingsOf(deps).current()).firebase?.app ?? null,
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

  /**
   * Идентификаторът за push (Firebase Installation ID; полето се казва `token` за съвместимост) — само за
   * сигнала „синхронизирай“ (инв. 34, 54).
   */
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
      await stopsChanged(dev.companyId, [stop.id]);
      res.status(201).json(stored);
    },
  );

  return r;
}
