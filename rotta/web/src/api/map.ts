import { useMutation, useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { Live } from './schemas';

/** Картата на деня (SPEC инв. 75): координатите на адресите на спирките — не позициите на шофьорите. */
const MapStop = z.object({
  id: z.string(),
  seq: z.number(),
  kind: z.enum(['PICKUP', 'DELIVERY']),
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
  });

/**
 * Позициите на живо (SPEC инв. 80). Всяко четене е ред в одита, затова без таймер и без опресняване при фокус:
 * опреснява го само сигналът `position` (lib/live.ts, най-много веднъж на 15 s).
 */
export const useLive = (enabled: boolean) =>
  useQuery({
    queryKey: ['live'],
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () => api('GET', '/live', Live),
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

/** Пътят на курса — само след изрично искане (всяко четене е в одита), без повторно четене само по себе си. */
export const useTrack = (tripId: string, enabled: boolean) =>
  useQuery({
    queryKey: ['track', tripId],
    enabled,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    queryFn: () =>
      api('GET', `/trips/${tripId}/positions`, z.object({ positions: z.array(TrackPoint) })).then(
        (r) => r.positions,
      ),
  });
