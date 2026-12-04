import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { isIsoDate } from '@/lib/format';
import { api } from './client';
import { Live, type AccessPurpose } from './schemas';

/** Картата на деня (SPEC инв. 75): координатите на адресите на спирките — не позициите на шофьорите. */
const MapStop = z.object({
  id: z.string(),
  seq: z.number(),
  kind: z.enum(['PICKUP', 'DELIVERY', 'RETURN']),
  name: z.string(),
  city: z.string().nullable().optional(),
  status: z.enum(['PENDING', 'DONE', 'FAILED']),
  lat: z.number().nullable(),
  lng: z.number().nullable(),
});
const MapTrip = z.object({
  id: z.string(),
  reference: z.string().nullable(),
  stops: z.array(MapStop),
});
export type MapTrip = z.infer<typeof MapTrip>;

export const useMapDay = (date: string) =>
  useQuery({
    queryKey: ['map', date],
    queryFn: () =>
      api('GET', `/map?date=${date}`, z.object({ trips: z.array(MapTrip) })).then((r) => r.trips),
    // A cleared date field asks nothing of the server (it would answer BAD_DATE).
    enabled: isIsoDate(date),
  });

/**
 * Позициите на живо (SPEC инв. 80, 83). Всяко четене е ред в одита с целта, затова без таймер и без опресняване
 * при фокус: опреснява го само сигналът `position` (lib/live.ts, най-много веднъж на 15 s). Без цел — нищо.
 */
export const useLive = (purpose: AccessPurpose | null, enabled: boolean) =>
  useQuery({
    queryKey: ['live', purpose],
    enabled: enabled && purpose !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () => api('GET', `/live?purpose=${purpose ?? ''}`, Live),
  });

/** Спирките без координати на деня — геокодиране наново (SPEC инв. 80). */
export const useGeocodeDay = () =>
  useMutation({
    mutationFn: (date: string) =>
      api('POST', '/map/geocode', z.object({ queued: z.number() }), { date }),
  });

const TrackPoint = z.object({
  recordedAt: z.string(),
  lat: z.number(),
  lng: z.number(),
  accuracyM: z.number().nullable(),
});
const LngLat = z.tuple([z.number(), z.number()]);
const TrackSegment = z.object({
  kind: z.enum(['road', 'straight']),
  coords: z.array(LngLat),
});
export type TrackSegment = z.infer<typeof TrackSegment>;
const Track = z.object({
  positions: z.array(TrackPoint),
  segments: z.array(TrackSegment),
  km: z.number(),
  reconstruction: z.enum(['ok', 'off', 'unavailable']),
  /** Инв. 83: дисциплинарната употреба е обявена преди първата проба на курса. */
  disciplinary: z.boolean().default(false),
});
export type Track = z.infer<typeof Track>;

/**
 * Пътят на курса (SPEC инв. 83) — само след изрично искане и с цел (всяко четене е в одита с нея), без повторно
 * четене само по себе си. Пътните отсечки са оценка от сървъра; нищо от тях не се пази в браузъра извън кеша.
 */
export const useTrack = (tripId: string, purpose: AccessPurpose | null, enabled: boolean) =>
  useQuery({
    queryKey: ['track', tripId, purpose],
    enabled: enabled && purpose !== null,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () => api('GET', `/trips/${tripId}/positions?purpose=${purpose ?? ''}`, Track),
  });
