/**
 * Пътят на курса (SPEC инв. 83) — чиста логика, без база и мрежа.
 * - Две поредни проби се свързват само в една сесия, без пауза между тях и с разлика до 2 × честотата + 120 s:
 *   нито права, нито пътна отсечка не минава през пауза (Garante docweb 10112287), смяна на сесия или празнина.
 * - Пътната отсечка (OSRM) е оценка: правдоподобна е при средна скорост до 140 km/h и път до 2 × правата + 1,5 km;
 *   иначе остава права — изводът трябва да е точен (чл. 5(1)(d) GDPR), не измислен.
 */

/** Защо офисът чете позиции — затвореният списък (инв. 83); OWNER избира от него в профила. */
export const ACCESS_PURPOSES = ['OPERATIONS', 'SAFETY', 'ASSET', 'CUSTOMER_CLAIM'] as const;
export type AccessPurpose = (typeof ACCESS_PURPOSES)[number];

export interface TrackSample {
  sessionId: string;
  recordedAt: Date;
  lat: number;
  lng: number;
}

export interface TrackBreak {
  sessionId: string;
  startedAt: Date;
  endedAt: Date | null;
}

/** [lng, lat] — както в GeoJSON. */
export type LngLat = [number, number];

export interface RoadLeg {
  distanceM: number;
  coords: LngLat[];
}

export interface Segment {
  kind: 'road' | 'straight';
  coords: LngLat[];
}

const EARTH_M = 6_371_008.8;
const MAX_KMH = 140;
const DETOUR_FACTOR = 2;
const DETOUR_SLACK_M = 1500;
/** Под това разстояние посоката между две проби е шум (точността е ~11 m). */
const MIN_HEADING_M = 50;

const rad = (d: number) => (d * Math.PI) / 180;

export function distanceM(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

const lngLatDistance = (a: LngLat, b: LngLat) =>
  distanceM({ lng: a[0], lat: a[1] }, { lng: b[0], lat: b[1] });

/** Пауза в същата сесия, която застъпва интервала между двете проби (незатворената важи до края). */
function breakBetween(a: TrackSample, b: TrackSample, breaks: TrackBreak[]): boolean {
  return breaks.some(
    (br) =>
      br.sessionId === a.sessionId &&
      br.startedAt.getTime() < b.recordedAt.getTime() &&
      (br.endedAt === null || br.endedAt.getTime() > a.recordedAt.getTime()),
  );
}

export function splitRuns<T extends TrackSample>(
  samples: T[],
  breaks: TrackBreak[],
  samplingSeconds: number,
): T[][] {
  const sorted = [...samples].sort((x, y) => x.recordedAt.getTime() - y.recordedAt.getTime());
  const maxGapMs = (2 * samplingSeconds + 120) * 1000;
  const runs: T[][] = [];
  let run: T[] = [];
  for (const s of sorted) {
    const prev = run.at(-1);
    const joined =
      prev !== undefined &&
      prev.sessionId === s.sessionId &&
      s.recordedAt.getTime() - prev.recordedAt.getTime() <= maxGapMs &&
      !breakBetween(prev, s, breaks);
    if (!joined && run.length) {
      runs.push(run);
      run = [];
    }
    run.push(s);
  }
  if (run.length) runs.push(run);
  return runs;
}

function bearing(a: TrackSample, b: TrackSample): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return Math.round(((Math.atan2(y, x) * 180) / Math.PI + 360) % 360) % 360;
}

/** Посоката на движение при всяка проба — от предишната към следващата; без посока, ако са по-близо от 50 m. */
export function headings(run: TrackSample[]): (number | null)[] {
  return run.map((_, i) => {
    const a = run[Math.max(0, i - 1)]!;
    const b = run[Math.min(run.length - 1, i + 1)]!;
    if (a === b || distanceM(a, b) < MIN_HEADING_M) return null;
    return bearing(a, b);
  });
}

export function plausible(
  leg: Pick<RoadLeg, 'distanceM'>,
  a: TrackSample,
  b: TrackSample,
): boolean {
  const seconds = Math.max(1, (b.recordedAt.getTime() - a.recordedAt.getTime()) / 1000);
  const kmh = (leg.distanceM / seconds) * 3.6;
  return kmh <= MAX_KMH && leg.distanceM <= DETOUR_FACTOR * distanceM(a, b) + DETOUR_SLACK_M;
}

const round5 = (v: number) => Math.round(v * 1e5) / 1e5;
const point = (s: TrackSample): LngLat => [s.lng, s.lat];

/** Добавя отсечка: същият вид продължава предишната (без повторената обща точка). */
function push(out: Segment[], kind: Segment['kind'], coords: LngLat[]): void {
  const last = out.at(-1);
  if (last && last.kind === kind) {
    const joint = last.coords.at(-1);
    const first = coords[0];
    const rest =
      joint && first && joint[0] === first[0] && joint[1] === first[1] ? coords.slice(1) : coords;
    last.coords.push(...rest);
  } else {
    out.push({ kind, coords: [...coords] });
  }
}

/**
 * Едно парче (run) с отсечките от OSRM: `legs[i]` е пътят от проба i до i+1 или null (няма/неправдоподобен) →
 * права. Пътните координати се закръглят до 5 знака.
 */
export function assemble(run: TrackSample[], legs: (RoadLeg | null)[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i]!;
    const b = run[i + 1]!;
    const leg = legs[i] ?? null;
    if (leg && leg.coords.length >= 2 && plausible(leg, a, b)) {
      push(
        out,
        'road',
        leg.coords.map(([lng, lat]) => [round5(lng), round5(lat)]),
      );
    } else {
      push(out, 'straight', [point(a), point(b)]);
    }
  }
  return out;
}

export function straightSegments(runs: TrackSample[][]): Segment[] {
  return runs.flatMap((run) => assemble(run, []));
}

export function segmentsKm(segments: Segment[]): number {
  let m = 0;
  for (const s of segments) {
    for (let i = 1; i < s.coords.length; i++) m += lngLatDistance(s.coords[i - 1]!, s.coords[i]!);
  }
  return m / 1000;
}

/**
 * Дисциплинарната употреба (чл. 4, ал. 3 L. 300/1970) важи само за проби, събрани след като OWNER я е обявил:
 * информацията трябва да предхожда събирането. Един курс е годен само ако всичките му проби са след датата.
 */
export function evidenceUsable(
  samples: readonly { recordedAt: Date }[],
  since: Date | null,
): boolean {
  if (!since || samples.length === 0) return false;
  return samples.every((s) => s.recordedAt.getTime() >= since.getTime());
}
