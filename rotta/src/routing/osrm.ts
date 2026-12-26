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

/** `signal` — общ срок на извикващия (напр. „Applica tariffa“); заявката пак не чака над 10 s. */
export async function osrmLegs(
  baseUrl: string,
  points: Point[],
  signal?: AbortSignal,
): Promise<Leg[]> {
  if (points.length < 2) return [];
  const coords = points.map((p) => `${p.lng},${p.lat}`).join(';');
  const timeout = AbortSignal.timeout(10_000);
  const res = await fetch(
    `${baseUrl.replace(/\/$/, '')}/route/v1/driving/${coords}?overview=false`,
    { signal: signal ? AbortSignal.any([signal, timeout]) : timeout, redirect: 'error' },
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

const GeometryAnswer = z.object({
  code: z.string(),
  routes: z
    .array(
      z.object({
        legs: z.array(
          z.object({
            distance: z.number().nonnegative(),
            steps: z.array(
              z.object({
                geometry: z.object({
                  coordinates: z.array(z.tuple([z.number(), z.number()])),
                }),
              }),
            ),
          }),
        ),
      }),
    )
    .optional(),
});

export interface RoadLegGeometry {
  distanceM: number;
  coords: [number, number][];
}

/** До толкова точки на заявка (`--max-viaroute-size` на OSRM е 500 по подразбиране). */
export const ROUTE_CHUNK = 100;

/**
 * Пътят през пробите на едно парче (SPEC инв. 83): `/route` с посоката на движение (±90°) и радиус 50 m, на части
 * до 100 точки със застъпване. Връща отсечка за всяка двойка поредни точки. Грешката никога не носи координати.
 * Пренасочване не се следва (координатите са в адреса); `signal` спира всичко — срокът и затворената връзка.
 */
export async function osrmRunGeometry(
  baseUrl: string,
  points: Point[],
  headings: (number | null)[],
  signal?: AbortSignal,
): Promise<RoadLegGeometry[]> {
  const legs: RoadLegGeometry[] = [];
  for (let from = 0; from < points.length - 1; from += ROUTE_CHUNK - 1) {
    const part = points.slice(from, from + ROUTE_CHUNK);
    const heads = headings.slice(from, from + ROUTE_CHUNK);
    const coords = part.map((p) => `${p.lng},${p.lat}`).join(';');
    // Без процентно кодиране: OSRM чете `;` и `,` буквално (стойностите са само числа).
    const q = [
      'overview=false',
      'steps=true',
      'geometries=geojson',
      'continue_straight=false',
      `bearings=${heads.map((h) => (h === null ? '' : `${h},90`)).join(';')}`,
      `radiuses=${part.map(() => '50').join(';')}`,
    ].join('&');
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/route/v1/driving/${coords}?${q}`, {
      signal: signal
        ? AbortSignal.any([signal, AbortSignal.timeout(10_000)])
        : AbortSignal.timeout(10_000),
      redirect: 'error',
    });
    if (!res.ok) throw new Error(`OSRM ${res.status}`);
    const parsed = GeometryAnswer.safeParse(await res.json());
    if (!parsed.success) throw new Error('OSRM BAD_ANSWER');
    const got = parsed.data.routes?.[0]?.legs;
    if (parsed.data.code !== 'Ok' || !got || got.length !== part.length - 1) {
      throw new Error(`OSRM ${parsed.data.code}`);
    }
    for (const leg of got) {
      legs.push({
        distanceM: leg.distance,
        coords: leg.steps.flatMap((s) => s.geometry.coordinates),
      });
    }
  }
  return legs;
}
