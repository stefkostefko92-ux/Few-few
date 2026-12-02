import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Картата на деня (SPEC инв. 75): координатите на адресите на спирките — не позициите на шофьорите. */
const MapStop = z.object({
  id: z.string(),
  seq: z.number(),
  kind: z.enum(['PICKUP', 'DELIVERY']),
  name: z.string(),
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
