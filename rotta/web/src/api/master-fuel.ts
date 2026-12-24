import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { HttpsUrl } from './schemas';
import { FUEL_CLASSES, type FuelClass } from './invoices';
import type { Reauth } from './master';

/**
 * Мастър панелът → „Carburante MIT“ (SPEC инв. 90): минималният и максималният процент на горивото по
 * тримесечие и клас, преписани ръчно от публикацията на MIT. Само платформеният админ, с повторен вход.
 */
const Incidence = z.object({
  id: z.string(),
  year: z.number(),
  quarter: z.number(),
  fuelClass: z.enum(FUEL_CLASSES),
  minBp: z.number(),
  maxBp: z.number(),
  sourceUrl: HttpsUrl,
  publishedOn: z.string(),
  updatedAt: z.string(),
});
export type FuelIncidence = z.infer<typeof Incidence>;

export interface IncidenceInput {
  year: number;
  quarter: number;
  fuelClass: FuelClass;
  minBp: number;
  maxBp: number;
  sourceUrl: string;
  publishedOn: string;
}

const KEY = ['master', 'fuel-incidence'] as const;

export const useFuelIncidence = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      api('GET', '/master/fuel-incidence', z.object({ items: z.array(Incidence) })).then(
        (r) => r.items,
      ),
  });

function useIncidenceChange<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}

export const useSaveFuelIncidence = () =>
  useIncidenceChange((b: IncidenceInput & Reauth) =>
    api('PUT', '/master/fuel-incidence', z.object({ item: Incidence }), b),
  );

export const useDeleteFuelIncidence = () =>
  useIncidenceChange(({ id, ...r }: { id: string } & Reauth) =>
    api('DELETE', `/master/fuel-incidence/${id}`, z.object({ ok: z.literal(true) }), r),
  );
