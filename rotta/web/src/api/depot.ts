import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Адресът на базата за „Rientro in sede“ (SPEC инв. 89): четат всички, пише ADMIN+. */
const text = z.string().nullable();
export const Depot = z.object({
  address: text,
  postalCode: text,
  city: text,
  province: text,
  country: z.string(),
  autoReturn: z.boolean(),
});
export type Depot = z.infer<typeof Depot>;

const KEY = ['company-depot'] as const;
const Answer = z.object({ depot: Depot });

export const useDepot = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api('GET', '/company-depot', Answer).then((r) => r.depot),
  });

export function useSaveDepot() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (b: Depot) => api('PUT', '/company-depot', Answer, b).then((r) => r.depot),
    onSuccess: (d) => qc.setQueryData(KEY, d),
  });
}

/** „Via del Lavoro 8, 40056 Valsamoggia (BO)“ — една линия за редактора; празно без адрес. */
export function depotLine(d: Pick<Depot, 'address' | 'postalCode' | 'city' | 'province'>): string {
  if (!d.address) return '';
  const place = [d.postalCode, d.city].filter(Boolean).join(' ');
  return [d.address, place].filter(Boolean).join(', ') + (d.province ? ` (${d.province})` : '');
}
