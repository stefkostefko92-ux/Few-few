/**
 * Решението за една GPS проба — чистата логика на правилата на Garante (SPEC инв. 12–17). Всяко правило е
 * тест в tests/tracking.test.ts. Времената на сесията и почивките са сървърни; времето на пробата идва от
 * телефона и затова е ограничено от тях.
 */

/**
 * Честотата на пробите, която профилът приема (SPEC инв. 12): един източник за API-то и текста на Allegato A;
 * CHECK-ът в базата (миграцията closure_sampling) пази същия обхват.
 */
export const SAMPLING_SECONDS = { min: 120, max: 900 } as const;

const CLOCK_SKEW_MS = 2 * 60_000;
const DAY_MS = 86_400_000;

export interface TrackingContext {
  profile: { active: boolean; samplingSeconds: number; retentionDays: number };
  session: { startedAt: Date; endedAt: Date | null } | null;
  breaks: { startedAt: Date; endedAt: Date | null }[];
  /** Времето (на пробата) на последната приета проба в сесията. */
  lastAcceptedRecordedAt: Date | null;
  now: Date;
}

export interface SampleInput {
  recordedAt: Date;
  lat: number;
  lng: number;
  accuracyM?: number | null | undefined;
}

export interface AcceptedSample {
  recordedAt: Date;
  lat: number;
  lng: number;
  accuracyM: number | null;
  purgeAt: Date;
}

export type RejectReason =
  'NOT_AUTHORIZED' | 'NO_SESSION' | 'INVALID' | 'ON_BREAK' | 'OUT_OF_WINDOW' | 'TOO_DENSE';

export type SampleDecision =
  { accept: true; sample: AcceptedSample } | { accept: false; reason: RejectReason };

const round = (v: number, digits: number): number => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

const validCoords = (s: SampleInput): boolean =>
  Number.isFinite(s.lat) &&
  Number.isFinite(s.lng) &&
  Math.abs(s.lat) <= 90 &&
  Math.abs(s.lng) <= 180 &&
  !Number.isNaN(s.recordedAt.getTime());

export function decideSample(ctx: TrackingContext, s: SampleInput): SampleDecision {
  if (!ctx.profile.active) return { accept: false, reason: 'NOT_AUTHORIZED' };
  if (!ctx.session) return { accept: false, reason: 'NO_SESSION' };
  if (!validCoords(s)) return { accept: false, reason: 'INVALID' };
  // Докато тече почивка не се приема нищо, каквато и дата да носи пробата (H3).
  if (ctx.breaks.some((b) => b.endedAt === null)) return { accept: false, reason: 'ON_BREAK' };

  const t = s.recordedAt.getTime();
  const from = ctx.session.startedAt.getTime();
  const until = Math.min(
    ctx.session.endedAt ? ctx.session.endedAt.getTime() : Number.POSITIVE_INFINITY,
    ctx.now.getTime() + CLOCK_SKEW_MS,
  );
  if (t < from || t > until) return { accept: false, reason: 'OUT_OF_WINDOW' };
  if (ctx.breaks.some((b) => b.endedAt && t >= b.startedAt.getTime() && t <= b.endedAt.getTime())) {
    return { accept: false, reason: 'ON_BREAK' };
  }
  // Растящо време и поне samplingSeconds между приетите: на сесия има най-много
  // продължителност / samplingSeconds проби, каквито и дати да прати телефонът.
  if (
    ctx.lastAcceptedRecordedAt &&
    t - ctx.lastAcceptedRecordedAt.getTime() < ctx.profile.samplingSeconds * 1000
  ) {
    return { accept: false, reason: 'TOO_DENSE' };
  }

  const accuracy =
    typeof s.accuracyM === 'number' && Number.isFinite(s.accuracyM) && s.accuracyM >= 0
      ? Math.max(10, Math.round(s.accuracyM / 10) * 10)
      : null;
  return {
    accept: true,
    sample: {
      recordedAt: s.recordedAt,
      lat: round(s.lat, 4),
      lng: round(s.lng, 4),
      accuracyM: accuracy,
      purgeAt: new Date(ctx.now.getTime() + ctx.profile.retentionDays * DAY_MS),
    },
  };
}
