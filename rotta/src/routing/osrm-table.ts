import { z } from 'zod';
import { TRUCK_FACTOR, type Point } from './osrm.js';

/**
 * Матрицата на пътищата от собствения OSRM (SPEC инв. 59, 99). По документацията на OSRM v5 (Table service):
 * GET /table/v1/driving/{lng,lat;…}?annotations=duration,distance → { code: "Ok", durations, distances };
 * секунди и метри, `null` — няма път между двете точки. Времето е за камион (× TRUCK_FACTOR).
 * Грешката никога не носи координати; пренасочване не се следва.
 */

export class RoutingError extends Error {
  constructor(readonly code: 'NO_ROUTE' | 'ROUTING_FAILED') {
    super(code);
  }
}

const Cell = z.number().nonnegative().nullable();
const TableAnswer = z.object({
  code: z.string(),
  durations: z.array(z.array(Cell)),
  distances: z.array(z.array(Cell)),
});

export interface Matrix {
  durationS: number[][];
  distanceM: number[][];
}

export async function osrmTable(
  baseUrl: string,
  points: Point[],
  signal?: AbortSignal,
): Promise<Matrix> {
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const timeout = AbortSignal.timeout(15_000);
  let body: z.infer<typeof TableAnswer>;
  try {
    const res = await fetch(
      `${baseUrl.replace(/\/$/, '')}/table/v1/driving/${coords}?annotations=duration,distance`,
      { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: 'error' },
    );
    if (!res.ok) throw new RoutingError('ROUTING_FAILED');
    body = TableAnswer.parse(await res.json());
  } catch {
    throw new RoutingError('ROUTING_FAILED');
  }
  const n = points.length;
  const square = (m: (number | null)[][]) => m.length === n && m.every((row) => row.length === n);
  if (body.code !== 'Ok' || !square(body.durations) || !square(body.distances)) {
    throw new RoutingError('ROUTING_FAILED');
  }
  const whole = (m: (number | null)[][], k: number): number[][] =>
    m.map((row) =>
      row.map((v) => {
        if (v === null) throw new RoutingError('NO_ROUTE');
        return Math.round(v * k);
      }),
    );
  return { durationS: whole(body.durations, TRUCK_FACTOR), distanceM: whole(body.distances, 1) };
}
