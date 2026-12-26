import type { PositionSource, PrismaClient } from '@prisma/client';
import { decideSample, type RejectReason, type SampleInput } from '../domain/tracking.js';
import type { Tx } from '../http/deps.js';
import type { AcceptedSample } from './stop-gps.js';
import type { ProfileView } from './tracking.js';

/**
 * Приемането на позиции — едно за телефона и за телематиката на камиона (SPEC инв. 13–17, 109). Сесията е под
 * заключване (FOR UPDATE) през цялото решение: две приемания в една сесия не четат един и същ `lastAcceptedAt`,
 * а почивка или затваряне не минават между решението и записа.
 */

export interface IngestResult {
  accepted: number;
  rejected: { index: number; reason: RejectReason }[];
}

/** Отговорът към телефона и приетите проби — за пристигането в зоната (инв. 107); пробите не излизат навън. */
export interface Ingested {
  result: IngestResult;
  tripId: string;
  accepted: AcceptedSample[];
}

export interface IngestArgs {
  companyId: string;
  sessionId: string;
  source: PositionSource;
  samples: readonly SampleInput[];
  profile: ProfileView;
  now: Date;
  /** Още една проверка под заключването на сесията (телематиката: модулът и флагът); false → нищо не се пише. */
  guard?: (tx: Tx) => Promise<boolean>;
}

/** null — сесията вече не е отворена (затворена между проверката и заключването). */
export async function storeSamples(db: PrismaClient, a: IngestArgs): Promise<Ingested | null> {
  return db.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "TrackingSession"
      WHERE "id" = ${a.sessionId}::uuid AND "companyId" = ${a.companyId}::uuid AND "endedAt" IS NULL
      FOR UPDATE`;
    if (!locked.length) return null;
    if (a.guard && !(await a.guard(tx))) return null;
    const session = await tx.trackingSession.findUniqueOrThrow({ where: { id: a.sessionId } });
    const breaks = await tx.trackingBreak.findMany({ where: { sessionId: session.id } });
    const order = a.samples
      .map((s, index) => ({ s, index }))
      .sort((x, y) => x.s.recordedAt.getTime() - y.s.recordedAt.getTime());
    let last = session.lastAcceptedAt;
    const rows: (AcceptedSample & {
      companyId: string;
      sessionId: string;
      tripId: string;
      driverId: string;
      receivedAt: Date;
      source: PositionSource;
    })[] = [];
    const rejected: IngestResult['rejected'] = [];
    for (const { s, index } of order) {
      const d = decideSample(
        { profile: a.profile, session, breaks, lastAcceptedRecordedAt: last, now: a.now },
        s,
      );
      if (!d.accept) {
        rejected.push({ index, reason: d.reason });
        continue;
      }
      rows.push({
        companyId: a.companyId,
        sessionId: session.id,
        tripId: session.tripId,
        driverId: session.driverId,
        receivedAt: a.now,
        source: a.source,
        ...d.sample,
      });
      last = d.sample.recordedAt;
    }
    if (rows.length) {
      await tx.positionSample.createMany({ data: rows });
      await tx.trackingSession.update({
        where: { id: session.id },
        data: { lastAcceptedAt: last },
      });
    }
    rejected.sort((x, y) => x.index - y.index);
    return { result: { accepted: rows.length, rejected }, tripId: session.tripId, accepted: rows };
  });
}
