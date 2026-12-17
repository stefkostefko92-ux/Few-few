import type { PrismaClient, TelematicsAccount } from '@prisma/client';
import type { Logger } from 'pino';
import type { AppConfig } from '../config.js';
import {
  pollDue,
  RATE_LIMIT_BACKOFF_MS,
  type TelePosition,
  type TeleError,
} from '../domain/telematics.js';
import type { Tx } from '../http/deps.js';
import type { RoutingSettings } from '../settings/service.js';
import { storeSamples } from '../services/position-ingest.js';
import { noteArrivals, queueTripEta } from '../services/stop-gps.js';
import { loadProfile, type ProfileView } from '../services/tracking.js';
import { openLogin, openSession, readPositions, sealSession } from './account.js';
import type { GeotabSession } from './geotab.js';

/**
 * Работникът на телематиката (SPEC инв. 109). Доставчикът се пита само когато всичко е вярно: модулът, акаунтът
 * (не е спрян), активният профил с флага и клаузата, и поне една отворена сесия без почивка с камион, свързан с
 * уред. Позициите на другите уреди се изхвърлят в паметта, без запис и без лог; останалите минават през същото
 * приемане като телефона, със `source = TELEMATICS`.
 */

export interface TelematicsDeps {
  db: PrismaClient;
  config: AppConfig;
  logger: Logger;
  /** Маршрутите от мастър панела (за ETA, инв. 107); без тях — тези от средата. */
  routing?: () => Promise<RoutingSettings>;
  fetch?: typeof fetch;
}

/** Колко време най-много отива на един такт — бавен доставчик не спира останалите задачи. */
const TICK_BUDGET_MS = 45_000;

interface OpenTruckSession {
  sessionId: string;
  unit: string;
}

/** Отворените сесии без отворена почивка, чийто курс е с камион, свързан с уред. */
async function openTruckSessions(db: PrismaClient, companyId: string): Promise<OpenTruckSession[]> {
  const rows = await db.trackingSession.findMany({
    where: {
      companyId,
      endedAt: null,
      breaks: { none: { endedAt: null } },
      trip: { vehicle: { is: { telematicsUnit: { not: null } } } },
    },
    select: { id: true, trip: { select: { vehicle: { select: { telematicsUnit: true } } } } },
  });
  const out: OpenTruckSession[] = [];
  for (const r of rows) {
    const unit = r.trip.vehicle?.telematicsUnit;
    if (unit) out.push({ sessionId: r.id, unit });
  }
  return out;
}

/** Профилът позволява ли четенето сега — флагът, клаузата и активният профил. */
const allows = (p: ProfileView): boolean =>
  p.active && p.telematicsPositions && p.telematicsClause !== null;

/**
 * Под заключването на сесията: модулът (споделено) и профилът — изключени междувременно → нищо не се пише.
 * Редът е сесия → модул → профил; изключването на модула не пипа сесиите, затова кръг няма.
 */
async function stillAllowed(tx: Tx, companyId: string): Promise<boolean> {
  const mod = await tx.$queryRaw<{ ok: number }[]>`
    SELECT 1 AS "ok" FROM "ModuleConsent"
    WHERE "companyId" = ${companyId}::uuid AND "module" = 'TELEMATICS'::"AppModule" FOR SHARE`;
  if (!mod.length) return false;
  const p = await tx.$queryRaw<{ on: boolean }[]>`
    SELECT ("active" AND "telematicsPositions" AND "telematicsClause" IS NOT NULL) AS "on"
    FROM "ComplianceProfile" WHERE "companyId" = ${companyId}::uuid FOR SHARE`;
  return p[0]?.on === true;
}

/** Състоянието на акаунта след заявката — само кодът на грешката, никога отговорът. */
async function recordOutcome(
  db: PrismaClient,
  a: TelematicsAccount,
  now: Date,
  outcome: { ok: true; session: GeotabSession | null } | { ok: false; error: TeleError },
  settingsKey: string,
): Promise<void> {
  if (outcome.ok) {
    await db.telematicsAccount.updateMany({
      where: { companyId: a.companyId, setAt: a.setAt },
      data: {
        lastPollAt: now,
        lastOkAt: now,
        lastError: null,
        backoffUntil: null,
        ...(outcome.session
          ? { sessionEnc: sealSession(outcome.session, settingsKey, a.companyId) }
          : {}),
      },
    });
    return;
  }
  const e = outcome.error;
  await db.telematicsAccount.updateMany({
    // Само ако входът не е сменен междувременно — новият вход не се спира заради стария.
    where: { companyId: a.companyId, setAt: a.setAt },
    data: {
      lastPollAt: now,
      lastError: e,
      // Отказан вход: четенето спира до нов запис — за да не се заключи акаунтът на клиента при доставчика.
      ...(e === 'AUTH_FAILED' ? { pausedAt: now, sessionEnc: null } : {}),
      ...(e === 'RATE_LIMITED'
        ? { backoffUntil: new Date(now.getTime() + RATE_LIMIT_BACKOFF_MS) }
        : {}),
    },
  });
}

/** Приемането по сесии; позиции на уреди без отворена сесия не стигат дотук. */
async function ingest(
  d: TelematicsDeps,
  companyId: string,
  profile: ProfileView,
  sessions: OpenTruckSession[],
  positions: TelePosition[],
  now: Date,
): Promise<number> {
  const byUnit = new Map<string, TelePosition>();
  for (const p of positions) {
    const prev = byUnit.get(p.unit);
    if (!prev || prev.at < p.at) byUnit.set(p.unit, p);
  }
  let stored = 0;
  for (const s of sessions) {
    const p = byUnit.get(s.unit);
    if (!p) continue;
    const out = await storeSamples(d.db, {
      companyId,
      sessionId: s.sessionId,
      source: 'TELEMATICS',
      samples: [{ recordedAt: p.at, lat: p.lat, lng: p.lng, accuracyM: null }],
      profile,
      now,
      guard: (tx) => stillAllowed(tx, companyId),
    });
    if (!out || out.result.accepted === 0) continue;
    stored += out.result.accepted;
    // Пристигането в зоната и ETA (инв. 107) — със същите проверки под заключване като при телефона.
    try {
      await noteArrivals(d.db, companyId, out.tripId, out.accepted);
      const routing = d.routing ? await d.routing() : d.config.routing;
      await queueTripEta(d.db, routing, companyId, out.tripId);
    } catch (e) {
      d.logger.warn({ kind: e instanceof Error ? e.name : typeof e }, 'телематика: ETA/зона');
    }
  }
  return stored;
}

export async function pollTelematics(
  d: TelematicsDeps,
  now: Date,
): Promise<{ polled: number; stored: number }> {
  const on = await d.db.moduleConsent.findMany({
    where: { module: 'TELEMATICS' },
    select: { companyId: true },
  });
  if (!on.length) return { polled: 0, stored: 0 };
  const accounts = await d.db.telematicsAccount.findMany({
    where: { companyId: { in: on.map((m) => m.companyId) }, pausedAt: null },
    orderBy: [{ lastPollAt: { sort: 'asc', nulls: 'first' } }, { companyId: 'asc' }],
  });
  const started = Date.now();
  let polled = 0;
  let stored = 0;
  for (const a of accounts) {
    if (Date.now() - started > TICK_BUDGET_MS) break;
    const profile = await loadProfile(d.db, a.companyId);
    if (!allows(profile) || !pollDue(a, profile.samplingSeconds, now)) continue;
    const sessions = await openTruckSessions(d.db, a.companyId);
    if (!sessions.length) continue;
    const login = openLogin(a, d.config.settingsKey);
    if (!login) {
      // Входът не се разшифрова (сменен ключ на сървъра, повреден запис) — OWNER записва нов.
      await recordOutcome(d.db, a, now, { ok: false, error: 'AUTH_FAILED' }, d.config.settingsKey);
      continue;
    }
    polled += 1;
    const r = await readPositions(
      { config: d.config, ...(d.fetch ? { fetch: d.fetch } : {}) },
      login,
      openSession(a, d.config.settingsKey),
    );
    await recordOutcome(
      d.db,
      a,
      now,
      r.ok ? { ok: true, session: r.value.session } : r,
      d.config.settingsKey,
    );
    if (!r.ok) {
      d.logger.warn({ provider: a.provider, error: r.error }, 'телематика: четенето не мина');
      continue;
    }
    stored += await ingest(d, a.companyId, profile, sessions, r.value.positions, now);
  }
  return { polled, stored };
}
