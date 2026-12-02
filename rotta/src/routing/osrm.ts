import { z } from 'zod';

/**
 * Собственият OSRM (SPEC инв. 59), само във вътрешната мрежа. По документацията на OSRM v5:
 * GET /route/v1/driving/{lng,lat;lng,lat…}?overview=false → { code: "Ok", routes: [{ legs: [{ distance, duration }] }] }.
 * Профилът е за кола; камионът е по-бавен — времето се умножава по TRUCK_FACTOR.
 */

export const TRUCK_FACTOR = 1.15;

const RouteAnswer = z.object({
  code: z.string(),
  routes: z
    .array(z.object({ legs: z.array(z.object({ distance: z.number(), duration: z.number() })) }))
    .optional(),
});

export interface Point {
  lat: number;
  lng: number;
}
export interface Leg {
  distanceM: number;
  durationS: number;
}

export async function osrmLegs(baseUrl: string, points: Point[]): Promise<Leg[]> {
  if (points.length < 2) return [];
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const res = await fetch(
    `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${coords}?overview=false`,
    {
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!res.ok) throw new Error(`OSRM ${res.status}`);
  const body = RouteAnswer.parse(await res.json());
  const legs = body.routes?.[0]?.legs;
  if (body.code !== 'Ok' || !legs || legs.length !== points.length - 1) {
    throw new Error(`OSRM ${body.code}`);
  }
  return legs.map((l) => ({
    distanceM: Math.round(l.distance),
    durationS: Math.round(l.duration * TRUCK_FACTOR),
  }));
}
