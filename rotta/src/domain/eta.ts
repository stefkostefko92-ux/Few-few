/**
 * ETA от приетите позиции и пристигането в зоната (SPEC инв. 107): чисто, без база и без OSRM. Всичко тук е
 * ориентировъчно — нищо не сменя статус, нищо не отива при шофьора, нищо не стига до часовете или сигналите.
 */

/** Престоят в спирка (ориентировъчно): разтоварване, документи, маневри. */
export const DWELL_S = 20 * 60;
/** За клиента ETA важи само ако позицията, от която е, е от последните 30 мин. */
export const CUSTOMER_FRESH_MS = 30 * 60_000;
/** Позицията е основа за ETA, ако е от последните 3 × честотата на профила (от 6 до 45 мин). */
const FRESH_SAMPLES = 3;
const EARTH_M = 6_371_008.8;
const QUARTER_MS = 15 * 60_000;

/** Клиентът вижда часа закръглен нагоре до 15 мин (инв. 28). */
export function roundEta(d: Date): Date {
  return new Date(Math.ceil(d.getTime() / QUARTER_MS) * QUARTER_MS);
}

export interface EtaStop {
  id: string;
  seq: number;
  kind: 'PICKUP' | 'DELIVERY' | 'RETURN';
  status: 'PENDING' | 'DONE' | 'FAILED';
  lat: number | null;
  lng: number | null;
  windowFrom: Date | null;
}

export type PlacedStop = EtaStop & { lat: number; lng: number };

/**
 * Чакащите спирки по реда им, без „Rientro in sede“. Спирка без точка спира веригата: пътят след нея е
 * неизвестен, затова тя и следващите са без ETA.
 */
export function etaChain(stops: readonly EtaStop[]): PlacedStop[] {
  const pending = stops
    .filter((s) => s.status === 'PENDING' && s.kind !== 'RETURN')
    .sort((a, b) => a.seq - b.seq);
  const out: PlacedStop[] = [];
  for (const s of pending) {
    if (s.lat === null || s.lng === null) break;
    out.push({ ...s, lat: s.lat, lng: s.lng });
  }
  return out;
}

export function isFreshSample(recordedAt: Date, samplingSeconds: number, now: Date): boolean {
  const age = now.getTime() - recordedAt.getTime();
  return age >= 0 && age <= FRESH_SAMPLES * samplingSeconds * 1000;
}

export interface EtaInput {
  /** Часът на позицията. */
  basisAt: Date;
  now: Date;
  chain: readonly { id: string; windowFrom: Date | null }[];
  /** Отсечките: първата е от позицията до първата спирка; по една на спирка (OSRM × TRUCK_FACTOR). */
  legSeconds: readonly number[];
}

/**
 * Пристигането е тръгването от предишната точка плюс отсечката, но никога по-рано от сега; тръгването от спирка
 * е по-късното от пристигането и началото на прозореца, плюс престоя.
 */
export function computeEta(input: EtaInput): { stopId: string; etaAt: Date }[] {
  if (input.legSeconds.length !== input.chain.length) {
    throw new Error('отсечките не съвпадат със спирките');
  }
  const now = input.now.getTime();
  let depart = input.basisAt.getTime();
  return input.chain.map((s, i) => {
    const arrive = Math.max(depart + input.legSeconds[i]! * 1000, now);
    const start = Math.max(arrive, s.windowFrom?.getTime() ?? arrive);
    depart = start + DWELL_S * 1000;
    return { stopId: s.id, etaAt: new Date(arrive) };
  });
}

const rad = (d: number) => (d * Math.PI) / 180;

/** Разстоянието по голяма окръжност в метри (хаверсинус). */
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

/** В зоната: до радиуса и с точност до радиуса; позиция без точност се приема. */
export function isNear(
  sample: { lat: number; lng: number; accuracyM: number | null },
  stop: { lat: number; lng: number },
  radiusM: number,
): boolean {
  if (sample.accuracyM !== null && sample.accuracyM > radiusM) return false;
  return distanceM(sample, stop) <= radiusM;
}

export interface GpsEta {
  etaAt: Date | null;
  basisAt: Date | null;
}

/** ETA-то от позициите, ако е пресно за клиента; иначе null. */
export function freshGpsEta(gps: GpsEta | null, now: Date): Date | null {
  if (!gps?.etaAt || !gps.basisAt) return null;
  return gps.basisAt.getTime() >= now.getTime() - CUSTOMER_FRESH_MS ? gps.etaAt : null;
}

export interface CustomerEtaInput {
  status: 'PENDING' | 'DONE' | 'FAILED';
  windowFrom: Date | null;
  windowTo: Date | null;
  requiredAt: Date | null;
  delayEtaAt: Date | null;
  gps: GpsEta | null;
}

/**
 * Какво вижда клиентът при пресна ETA от позициите: по-късното от нея и сигнала за закъснение, закръглено нагоре
 * до 15 мин и не по-рано от сега. `delayed` — сигналът е след плана или ETA е след края на прозореца. Без пресна
 * ETA (или спирката не чака) — null: изгледите остават както досега.
 */
export function customerEta(
  s: CustomerEtaInput,
  now: Date,
): { etaAt: Date; delayed: boolean } | null {
  if (s.status !== 'PENDING') return null;
  const gps = freshGpsEta(s.gps, now);
  if (!gps) return null;
  const planned = s.requiredAt ?? s.windowFrom;
  const end = s.windowTo ?? s.requiredAt ?? s.windowFrom;
  const late = s.delayEtaAt;
  const signalled = late !== null && (!planned || late > planned);
  const behind = end !== null && gps > end;
  const latest = Math.max(gps.getTime(), late?.getTime() ?? 0, now.getTime());
  return { etaAt: roundEta(new Date(latest)), delayed: signalled || behind };
}
