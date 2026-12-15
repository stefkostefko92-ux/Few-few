import { z } from 'zod';

/**
 * OpenCage (ЕС) — по документацията на opencagedata.com/api: `q`, `key`, `countrycode`, `limit`,
 * `no_annotations`, `no_record` (заявката не се пази при тях). Праща се само адресът, не името на клиента
 * (SPEC инв. 59). 402 — квотата е свършила; 401/403 — ключът не важи: и двете спират без повтор.
 */

export interface GeocoderConfig {
  url: string;
  apiKey: string;
}

export interface Address {
  address: string;
  city: string | null;
  postalCode: string | null;
  province: string | null;
  country: string;
}

const Answer = z.object({
  results: z.array(
    z.object({
      confidence: z.number().optional(),
      geometry: z.object({ lat: z.number(), lng: z.number() }),
    }),
  ),
});

/** Под това „точност“ е град или област, не улица — по-добре без точка, отколкото с грешна. */
const MIN_CONFIDENCE = 5;

export type GeocodeResult = { lat: number; lng: number } | 'NOT_FOUND' | 'STOP';

export async function geocode(cfg: GeocoderConfig, a: Address): Promise<GeocodeResult> {
  const place = [a.postalCode, a.city].filter(Boolean).join(' ');
  const q = [a.address, place, a.province]
    .filter((x) => x && x.trim() && x.trim() !== '—')
    .join(', ');
  const params = new URLSearchParams({
    q,
    key: cfg.apiKey,
    countrycode: a.country.toLowerCase(),
    limit: '1',
    no_annotations: '1',
    no_record: '1',
    language: 'it',
  });
  // Ключът е в адреса: пренасочване би го изпратило другаде (прегледът 05.12.2026).
  const res = await fetch(`${cfg.url}?${params.toString()}`, {
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  });
  if (res.status === 402 || res.status === 401 || res.status === 403) return 'STOP';
  if (!res.ok) throw new Error(`OpenCage ${res.status}`);
  const best = Answer.parse(await res.json()).results[0];
  if (!best || (best.confidence ?? 0) < MIN_CONFIDENCE) return 'NOT_FOUND';
  return { lat: best.geometry.lat, lng: best.geometry.lng };
}
