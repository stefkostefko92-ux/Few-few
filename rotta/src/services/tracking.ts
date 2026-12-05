import type { ComplianceProfile, PrismaClient } from '@prisma/client';
import { decideSample, type RejectReason, type SampleInput } from '../domain/tracking.js';
import { conflict, notFound } from '../http/errors.js';
import type { DeviceContext, OfficeContext } from '../http/guards.js';
import { audit } from './audit.js';
import { closeSessions } from './devices.js';

/** Сесиите и позициите (SPEC инв. 12–20). Сесията се отваря и затваря САМО от устройството (H4). */

export interface ProfileView {
  active: boolean;
  legalBasis: string | null;
  legalReference: string | null;
  legalDate: Date | null;
  samplingSeconds: number;
  samplingJustification: string | null;
  retentionDays: number;
  maxSessionHours: number;
  liveViewRoles: string[];
  /** Инв. 83: целите на четенето, пътят, реконструкцията и дисциплинарната употреба. */
  accessPurposes: string[];
  routeView: boolean;
  routeClause: string | null;
  routeReconstruction: boolean;
  disciplinaryUse: boolean;
  disciplinarySince: Date | null;
}

export const DEFAULT_PROFILE: ProfileView = {
  active: false,
  legalBasis: null,
  legalReference: null,
  legalDate: null,
  samplingSeconds: 300,
  samplingJustification: null,
  retentionDays: 30,
  maxSessionHours: 14,
  // Privacy by default (инв. 18, 83): никой не вижда позиции и пътят е изключен, докато OWNER не реши.
  liveViewRoles: [],
  accessPurposes: [],
  routeView: false,
  routeClause: null,
  routeReconstruction: false,
  disciplinaryUse: false,
  disciplinarySince: null,
};

export function profileView(p: ComplianceProfile | null): ProfileView {
  if (!p) return DEFAULT_PROFILE;
  return {
    active: p.active,
    legalBasis: p.legalBasis,
    legalReference: p.legalReference,
    legalDate: p.legalDate,
    samplingSeconds: p.samplingSeconds,
    samplingJustification: p.samplingJustification,
    retentionDays: p.retentionDays,
    maxSessionHours: p.maxSessionHours,
    liveViewRoles: p.liveViewRoles,
    accessPurposes: p.accessPurposes,
    routeView: p.routeView,
    routeClause: p.routeClause,
    routeReconstruction: p.routeReconstruction,
    disciplinaryUse: p.disciplinaryUse,
    disciplinarySince: p.disciplinarySince,
  };
}

export async function loadProfile(db: PrismaClient, companyId: string): Promise<ProfileView> {
  return profileView(await db.complianceProfile.findUnique({ where: { companyId } }));
}

/**
 * Вижда ли този вход позициите (инв. 18, 80): ролята е в `liveViewRoles`; поддръжката — само ако OWNER е включил
 * позициите в разрешението. Едно правило за /live, пътя на курса, таблото, събитията и /me.
 */
export function seesPositions(
  profile: Pick<ProfileView, 'liveViewRoles'>,
  office: Pick<OfficeContext, 'role' | 'support'>,
): boolean {
  if (office.support) return office.support.includePositions;
  return office.role !== null && profile.liveViewRoles.includes(office.role);
}

const notAuthorized = () => conflict('TRACKING_NOT_AUTHORIZED');

export async function startSession(
  db: PrismaClient,
  dev: DeviceContext,
  tripId: string,
  now: Date,
): Promise<{ sessionId: string; startedAt: Date }> {
  const profile = await loadProfile(db, dev.companyId);
  if (!profile.active) throw notAuthorized();
  return db.$transaction(async (tx) => {
    const trip = await tx.trip.findFirst({
      where: {
        id: tripId,
        companyId: dev.companyId,
        driverId: dev.driverId,
        status: { in: ['PLANNED', 'IN_PROGRESS'] },
      },
    });
    if (!trip) throw notFound();
    const open = await tx.trackingSession.findFirst({
      where: { deviceId: dev.deviceId, endedAt: null },
    });
    if (open?.tripId === tripId) return { sessionId: open.id, startedAt: open.startedAt };
    // Нов курс или сесия на шофьора от друго устройство — старата се затваря.
    await closeSessions(tx, { driverId: dev.driverId }, now, 'SWITCHED');
    const s = await tx.trackingSession.create({
      data: {
        companyId: dev.companyId,
        driverId: dev.driverId,
        deviceId: dev.deviceId,
        tripId,
        startedAt: now,
      },
    });
    if (trip.status === 'PLANNED') {
      await tx.trip.update({
        where: { id: trip.id },
        // Без версия: тя е за промените на офиса — телефонът ги известява като „курсът е променен“ (инв. 54).
        data: { status: 'IN_PROGRESS' },
      });
    }
    await audit(tx, {
      companyId: dev.companyId,
      action: 'tracking.start',
      entity: 'TrackingSession',
      entityId: s.id,
      actorDeviceId: dev.deviceId,
      subjectDriverId: dev.driverId,
    });
    return { sessionId: s.id, startedAt: s.startedAt };
  });
}

/** Отворената сесия на устройството — и то точно тази, за която пита телефонът (инв. 17). */
async function openSession(db: PrismaClient, dev: DeviceContext, sessionId: string) {
  const s = await db.trackingSession.findFirst({
    where: { id: sessionId, deviceId: dev.deviceId, companyId: dev.companyId, endedAt: null },
  });
  if (!s) throw conflict('NO_SESSION');
  return s;
}

/** Връща сървърното време на паузата или продължаването: телефонът не праща точки преди него (инв. 14). */
export async function setBreak(
  db: PrismaClient,
  dev: DeviceContext,
  sessionId: string,
  on: boolean,
  now: Date,
): Promise<Date> {
  const s = await openSession(db, dev, sessionId);
  const openBreak = await db.trackingBreak.findFirst({ where: { sessionId: s.id, endedAt: null } });
  if (on && !openBreak)
    await db.trackingBreak.create({ data: { sessionId: s.id, startedAt: now } });
  if (!on && openBreak) {
    await db.trackingBreak.update({ where: { id: openBreak.id }, data: { endedAt: now } });
  }
  await audit(db, {
    companyId: dev.companyId,
    action: on ? 'tracking.break' : 'tracking.resume',
    entity: 'TrackingSession',
    entityId: s.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
  });
  return now;
}

export async function stopSession(
  db: PrismaClient,
  dev: DeviceContext,
  sessionId: string,
  now: Date,
): Promise<void> {
  const s = await openSession(db, dev, sessionId);
  await closeSessions(db, { id: { in: [s.id] } }, now, 'DRIVER');
  await audit(db, {
    companyId: dev.companyId,
    action: 'tracking.stop',
    entity: 'TrackingSession',
    entityId: s.id,
    actorDeviceId: dev.deviceId,
    subjectDriverId: dev.driverId,
  });
}

export interface IngestResult {
  accepted: number;
  rejected: { index: number; reason: RejectReason }[];
}

export async function ingestPositions(
  db: PrismaClient,
  dev: DeviceContext,
  sessionId: string,
  samples: SampleInput[],
  now: Date,
): Promise<IngestResult> {
  const profile = await loadProfile(db, dev.companyId);
  if (!profile.active) throw notAuthorized();
  const session = await openSession(db, dev, sessionId);
  const breaks = await db.trackingBreak.findMany({ where: { sessionId: session.id } });
  const order = samples
    .map((s, index) => ({ s, index }))
    .sort((a, b) => a.s.recordedAt.getTime() - b.s.recordedAt.getTime());
  let last = session.lastAcceptedAt;
  const rows: {
    companyId: string;
    sessionId: string;
    tripId: string;
    driverId: string;
    recordedAt: Date;
    lat: number;
    lng: number;
    accuracyM: number | null;
    purgeAt: Date;
    receivedAt: Date;
  }[] = [];
  const rejected: IngestResult['rejected'] = [];
  for (const { s, index } of order) {
    const d = decideSample({ profile, session, breaks, lastAcceptedRecordedAt: last, now }, s);
    if (!d.accept) {
      rejected.push({ index, reason: d.reason });
      continue;
    }
    rows.push({
      companyId: dev.companyId,
      sessionId: session.id,
      tripId: session.tripId,
      driverId: dev.driverId,
      receivedAt: now,
      ...d.sample,
    });
    last = d.sample.recordedAt;
  }
  if (rows.length) {
    await db.$transaction([
      db.positionSample.createMany({ data: rows }),
      db.trackingSession.update({ where: { id: session.id }, data: { lastAcceptedAt: last } }),
    ]);
  }
  rejected.sort((a, b) => a.index - b.index);
  return { accepted: rows.length, rejected };
}
