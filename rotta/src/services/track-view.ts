import {
  assemble,
  headings,
  segmentsKm,
  splitRuns,
  straightSegments,
  type RoadLeg,
  type Segment,
  type TrackBreak,
  type TrackSample,
} from '../domain/track.js';
import { isInternalUrl } from '../routing/internal-url.js';
import { osrmRunGeometry } from '../routing/osrm.js';

/**
 * Пътят на курса за офиса (SPEC инв. 83): правите линии по пробите, прекъснати по пауза, сесия и празнина, или —
 * при включена реконструкция — пътят по улиците от собствения OSRM. Смята се при всяко четене: нищо не се пази.
 */

export type Reconstruction = 'ok' | 'off' | 'unavailable';

export interface TrackView {
  segments: Segment[];
  km: number;
  reconstruction: Reconstruction;
}

export interface TrackInput {
  samples: TrackSample[];
  breaks: TrackBreak[];
  samplingSeconds: number;
  reconstruct: boolean;
  osrmUrl: string | null;
  /** Затворената връзка на клиента: реконструкцията спира. */
  signal?: AbortSignal;
  /** Общият срок на реконструкцията за едно четене. */
  deadlineMs?: number;
}

/** До толкова чака едно четене за целия път (всички части); после — правите линии. */
export const RECONSTRUCTION_DEADLINE_MS = 20_000;

const view = (segments: Segment[], reconstruction: Reconstruction): TrackView => ({
  segments,
  km: Math.round(segmentsKm(segments) * 10) / 10,
  reconstruction,
});

export async function buildTrackView(input: TrackInput): Promise<TrackView> {
  const runs = splitRuns(input.samples, input.breaks, input.samplingSeconds);
  const url = input.osrmUrl;
  // Публичен адрес не получава координати, дори ако е стигнал дотук (fail closed).
  if (!input.reconstruct || !url || !isInternalUrl(url)) return view(straightSegments(runs), 'off');
  const deadline = AbortSignal.timeout(input.deadlineMs ?? RECONSTRUCTION_DEADLINE_MS);
  const stop = input.signal ? AbortSignal.any([input.signal, deadline]) : deadline;
  try {
    const segments: Segment[] = [];
    for (const run of runs) {
      if (run.length < 2) continue;
      stop.throwIfAborted();
      const legs: RoadLeg[] = await osrmRunGeometry(url, run, headings(run), stop);
      segments.push(...assemble(run, legs));
    }
    return view(segments, 'ok');
  } catch {
    // OSRM не отговори или отговори криво — правите линии; грешката не носи координати и не се логва с тях.
    return view(straightSegments(runs), 'unavailable');
  }
}
