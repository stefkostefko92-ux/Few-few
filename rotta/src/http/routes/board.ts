import { Router } from 'express';
import { z } from 'zod';
import { loadProfile, seesPositions } from '../../services/tracking.js';
import { REGEOCODE_MAX_DAYS, regeocodeDay } from '../../routing/jobs.js';
import { daysBetween, romeDate } from '../../domain/deadlines.js';
import { customerEta } from '../../domain/eta.js';
import { badRequest, conflict, parse } from '../errors.js';
import { companyOf, officeOf, requireRole } from '../guards.js';
import { nowOf, settingsOf, type AppDeps } from '../deps.js';

/**
 * Таблото на деня за офиса (SPEC инв. 48): курсовете със спирките, без координати. Дали шофьорът е в курс или в
 * пауза виждат само ролите от liveViewRoles (инв. 18).
 */
const DateQuery = z.object({ date: z.iso.date() });
const GeocodeBody = z.strictObject({ date: z.iso.date() });

export function boardRoutes(deps: AppDeps): Router {
  const r = Router();

  r.get('/board', requireRole('VIEWER'), async (req, res) => {
    const q = DateQuery.safeParse(req.query);
    if (!q.success) throw badRequest('BAD_DATE');
    const companyId = companyOf(res);
    const o = officeOf(res);
    const profile = await loadProfile(deps.db, companyId);
    const live = seesPositions(profile, o);
    const now = nowOf(deps);
    const trips = await deps.db.trip.findMany({
      where: { companyId, date: new Date(`${q.data.date}T00:00:00Z`) },
      orderBy: [{ createdAt: 'asc' }],
      select: {
        id: true,
        reference: true,
        status: true,
        notes: true,
        version: true,
        driver: { select: { id: true, firstName: true, lastName: true } },
        vehicle: { select: { id: true, plate: true } },
        trailer: { select: { id: true, plate: true } },
        checklistRun: { select: { submittedAt: true, issues: true } },
        stops: {
          orderBy: { seq: 'asc' },
          select: {
            id: true,
            seq: true,
            kind: true,
            name: true,
            city: true,
            province: true,
            status: true,
            windowFrom: true,
            windowTo: true,
            requiredAt: true,
            completedAt: true,
            outcomeCode: true,
            expectedCents: true,
            collectedCents: true,
            delayReason: true,
            delayNote: true,
            delayAt: true,
            delayEtaAt: true,
            gps: { select: { etaAt: true, etaBasisAt: true, nearAt: true } },
            parcels: { select: { scannedAt: true } },
            _count: { select: { attachments: true } },
          },
        },
      },
    });
    const open = live
      ? await deps.db.trackingSession.findMany({
          where: { companyId, endedAt: null, tripId: { in: trips.map((t) => t.id) } },
          select: {
            tripId: true,
            startedAt: true,
            breaks: { where: { endedAt: null }, select: { id: true } },
          },
        })
      : [];
    const byTrip = new Map(open.map((s) => [s.tripId, s]));
    res.json({
      date: q.data.date,
      live,
      trips: trips.map(({ stops, checklistRun, ...t }) => {
        const session = byTrip.get(t.id);
        return {
          ...t,
          checklist: checklistRun,
          stops: stops.map(
            ({ parcels, _count, delayReason, delayNote, delayAt, delayEtaAt, gps, ...s }) => ({
              ...s,
              // ETA от позициите (инв. 107): закръглено, като за клиента — за всички роли на таблото.
              eta:
                customerEta(
                  {
                    ...s,
                    delayEtaAt,
                    gps: gps && { etaAt: gps.etaAt, basisAt: gps.etaBasisAt },
                  },
                  now,
                )?.etaAt ?? null,
              // Пристигането в зоната — само за ролите, които виждат позициите (инв. 18, 107).
              ...(live ? { nearAt: s.status === 'PENDING' ? (gps?.nearAt ?? null) : null } : {}),
              parcels: {
                total: parcels.length,
                scanned: parcels.filter((p) => p.scannedAt).length,
              },
              proofs: _count.attachments,
              // Сигналът „закъснение“ (инв. 57) — само докато спирката чака.
              delay:
                s.status === 'PENDING' && delayReason && delayAt && delayEtaAt
                  ? { reason: delayReason, note: delayNote, at: delayAt, etaAt: delayEtaAt }
                  : null,
            }),
          ),
          session: live
            ? session
              ? { startedAt: session.startedAt, onBreak: session.breaks.length > 0 }
              : { startedAt: null, onBreak: false }
            : null,
        };
      }),
    });
  });

  /**
   * Картата на деня (SPEC инв. 75): координатите на адресите на спирките — отделно от таблото, което е без
   * координати (инв. 48). Позициите на шофьорите не са тук.
   */
  r.get('/map', requireRole('VIEWER'), async (req, res) => {
    const date = typeof req.query.date === 'string' ? req.query.date : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw badRequest('DATE');
    const trips = await deps.db.trip.findMany({
      where: { companyId: companyOf(res), date: new Date(`${date}T00:00:00Z`) },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        reference: true,
        stops: {
          orderBy: { seq: 'asc' },
          select: {
            id: true,
            seq: true,
            kind: true,
            name: true,
            city: true,
            status: true,
            lat: true,
            lng: true,
          },
        },
      },
    });
    res.json({ trips });
  });

  /** Спирките без координати на деня — геокодиране наново (SPEC инв. 80). */
  r.post('/map/geocode', requireRole('DISPATCHER'), async (req, res) => {
    const { date } = parse(GeocodeBody, req.body);
    const now = nowOf(deps);
    if (Math.abs(daysBetween(romeDate(now), date)) > REGEOCODE_MAX_DAYS) {
      throw badRequest('DATE_RANGE');
    }
    const queued = await regeocodeDay(
      deps.db,
      await settingsOf(deps).routing(),
      companyOf(res),
      date,
      now,
    );
    if (queued === null) throw conflict('GEOCODER_OFF');
    res.json({ queued });
  });

  return r;
}
