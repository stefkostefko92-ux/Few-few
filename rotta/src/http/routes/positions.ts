import { Router, type Request, type Response } from 'express';
import { z } from 'zod';
import { randomToken, sha256Hex } from '../../auth/crypto.js';
import { linkExpiry } from '../../domain/public-view.js';
import { ACCESS_PURPOSES, evidenceUsable, type AccessPurpose } from '../../domain/track.js';
import { audit } from '../../services/audit.js';
import { buildTrackView } from '../../services/track-view.js';
import { loadProfile, seesPositions, type ProfileView } from '../../services/tracking.js';
import { badRequest, forbidden, HttpError, notFound, uuidParam } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/**
 * Позиции за офиса: само ролите от профила (инв. 18), поддръжката — само с изрично разрешение (M2), всяко
 * четене е в одита по шофьор (инв. 19) и иска цел от профила (инв. 83).
 */
const PurposeQuery = z.object({ purpose: z.enum(ACCESS_PURPOSES) });

async function assertLiveView(
  deps: AppDeps,
  req: Request,
  res: Response,
): Promise<{ companyId: string; profile: ProfileView; purpose: AccessPurpose }> {
  const companyId = companyOf(res);
  const o = officeOf(res);
  const profile = await loadProfile(deps.db, companyId);
  // Поддръжката без позиции не научава, че ги има (M2).
  if (!seesPositions(profile, o)) throw o.support ? notFound() : forbidden();
  const q = PurposeQuery.safeParse(req.query);
  if (!q.success) throw badRequest('PURPOSE_REQUIRED');
  if (!profile.accessPurposes.includes(q.data.purpose)) {
    throw new HttpError(403, 'PURPOSE_NOT_ALLOWED');
  }
  return { companyId, profile, purpose: q.data.purpose };
}

export function positionRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/live', requireRole('VIEWER'), async (req, res) => {
    const { companyId, profile, purpose } = await assertLiveView(deps, req, res);
    const sessions = await deps.db.trackingSession.findMany({
      where: { companyId, endedAt: null },
      include: {
        driver: { select: { id: true, firstName: true, lastName: true } },
        trip: { select: { reference: true, vehicle: { select: { plate: true } } } },
        breaks: { where: { endedAt: null }, select: { id: true } },
        positions: {
          orderBy: { recordedAt: 'desc' },
          take: 1,
          select: { recordedAt: true, lat: true, lng: true, accuracyM: true },
        },
      },
    });
    const userId = officeOf(res).userId;
    for (const s of sessions) {
      await audit(deps.db, {
        companyId,
        action: 'positions.live',
        entity: 'TrackingSession',
        entityId: s.id,
        actorUserId: userId,
        subjectDriverId: s.driverId,
        meta: { purpose },
      });
    }
    // Честотата е за „стара позиция“ в уеба (инв. 80): 2 × samplingSeconds + 2 мин, както в телефона.
    res.json({
      samplingSeconds: profile.samplingSeconds,
      live: sessions.map((s) => ({
        sessionId: s.id,
        tripId: s.tripId,
        reference: s.trip.reference,
        plate: s.trip.vehicle?.plate ?? null,
        driver: s.driver,
        onBreak: s.breaks.length > 0,
        startedAt: s.startedAt,
        position: s.positions[0] ?? null,
      })),
    });
  });

  r.get('/trips/:id/positions', requireRole('VIEWER'), async (req, res) => {
    const companyId = companyOf(res);
    const trip = await deps.db.trip.findFirst({
      where: { id: uuidParam(req), companyId },
      select: { id: true },
    });
    if (!trip) throw notFound();
    const { profile, purpose } = await assertLiveView(deps, req, res);
    // Пътят е изключен по подразбиране (инв. 83; Garante docweb 9023246).
    if (!profile.routeView) throw new HttpError(403, 'ROUTE_VIEW_OFF');
    const positions = await deps.db.positionSample.findMany({
      where: { companyId, tripId: trip.id },
      orderBy: { recordedAt: 'asc' },
      select: {
        recordedAt: true,
        lat: true,
        lng: true,
        accuracyM: true,
        driverId: true,
        sessionId: true,
        source: true,
      },
      take: 5000,
    });
    const sessionIds = [...new Set(positions.map((p) => p.sessionId))];
    const breaks = sessionIds.length
      ? await deps.db.trackingBreak.findMany({
          where: { sessionId: { in: sessionIds }, session: { companyId } },
          select: { sessionId: true, startedAt: true, endedAt: true },
        })
      : [];
    // Клиентът затвори връзката → реконструкцията спира (SPEC инв. 83: общ срок, без излишни заявки към OSRM).
    const closed = new AbortController();
    res.on('close', () => closed.abort());
    const track = await buildTrackView({
      signal: closed.signal,
      samples: positions,
      breaks,
      samplingSeconds: profile.samplingSeconds,
      reconstruct: profile.routeReconstruction,
      osrmUrl: profile.routeReconstruction
        ? (await settingsOf(deps).current()).routing.osrmUrl
        : null,
    });
    const drivers = new Set(positions.map((p) => p.driverId));
    for (const driverId of drivers) {
      await audit(deps.db, {
        companyId,
        action: 'positions.history',
        entity: 'Trip',
        entityId: trip.id,
        actorUserId: officeOf(res).userId,
        subjectDriverId: driverId,
        meta: {
          count: positions.filter((p) => p.driverId === driverId).length,
          purpose,
          reconstructed: track.reconstruction === 'ok',
        },
      });
    }
    res.json({
      positions: positions.map(({ driverId: _d, sessionId: _s, ...p }) => p),
      segments: track.segments,
      km: track.km,
      reconstruction: track.reconstruction,
      // Годни за дисциплинарна употреба само ако е обявена преди първата проба на курса (инв. 83).
      disciplinary: profile.disciplinaryUse && evidenceUsable(positions, profile.disciplinarySince),
    });
  });

  // ── Линк за проследяване за клиента (инв. 28) ──
  r.post('/trips/:id/tracking-link', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const trip = await deps.db.trip.findFirst({
      where: { id: uuidParam(req), companyId },
      include: { stops: { select: { status: true, completedAt: true, kind: true } } },
    });
    if (!trip) throw notFound();
    const token = randomToken(16);
    const deliveries = trip.stops.filter((s) => s.kind === 'DELIVERY');
    const allDone = deliveries.length > 0 && deliveries.every((s) => s.status !== 'PENDING');
    const last = deliveries
      .map((s) => s.completedAt?.getTime() ?? 0)
      .reduce((a, b) => Math.max(a, b), 0);
    const link = await deps.db.trackingLink.create({
      data: {
        companyId,
        tripId: trip.id,
        tokenHash: sha256Hex(token),
        createdById: officeOf(res).userId,
        expiresAt: allDone ? linkExpiry(new Date(last || nowOf(deps).getTime())) : null,
      },
    });
    await audit(deps.db, {
      companyId,
      action: 'tracking_link.create',
      entity: 'TrackingLink',
      entityId: link.id,
      actorUserId: officeOf(res).userId,
    });
    res.status(201).json({ id: link.id, token, url: `${deps.config.publicUrl}/t/${token}` });
  });

  r.delete('/tracking-links/:id', requireRole('DISPATCHER'), async (req, res) => {
    const companyId = companyOf(res);
    const id = uuidParam(req);
    const done = await deps.db.trackingLink.updateMany({
      where: { id, companyId, revokedAt: null },
      data: { revokedAt: nowOf(deps) },
    });
    if (!done.count) throw notFound();
    await audit(deps.db, {
      companyId,
      action: 'tracking_link.revoke',
      entity: 'TrackingLink',
      entityId: id,
      actorUserId: officeOf(res).userId,
    });
    res.json({ ok: true });
  });

  return r;
}
