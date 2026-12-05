import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Доставките на шофьора за месеца и проверката от офиса (SPEC инв. 78). */
const Row = z.object({
  stopId: z.string(),
  tripId: z.string(),
  reference: z.string().nullable(),
  completedAt: z.string(),
  name: z.string(),
  city: z.string().nullable(),
  outcomeCode: z.string().nullable(),
  checked: z.boolean(),
});
export type DeliveryRow = z.infer<typeof Row>;

const Month = z.object({
  month: z.string(),
  total: z.number(),
  failedCount: z.number(),
  pending: z.number(),
  lastCheckAt: z.string().nullable(),
  items: z.array(Row),
  failed: z.array(Row),
  checks: z.array(
    z.object({
      id: z.string(),
      checkedAt: z.string(),
      deliveries: z.number(),
      by: z.string().nullable().optional(),
    }),
  ),
  truncated: z.boolean(),
});
export type DeliveryMonth = z.infer<typeof Month>;

const KEY = 'deliveries';

export const useDeliveries = (driverId: string, month: string) =>
  useQuery({
    queryKey: [KEY, driverId, month],
    queryFn: () => api('GET', `/drivers/${driverId}/deliveries?month=${month}`, Month),
  });

export const useCheckDeliveries = (driverId: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (expected: number) =>
      api(
        'POST',
        `/drivers/${driverId}/delivery-checks`,
        z.object({ check: z.object({ id: z.string(), deliveries: z.number() }) }),
        { expected },
      ),
    // И при 409: броят е друг — показваме новия.
    onSettled: () => qc.invalidateQueries({ queryKey: [KEY, driverId] }),
  });
};

export const deliveriesCsvUrl = (driverId: string, month: string) =>
  `/api/v1/drivers/${driverId}/deliveries?month=${month}&format=csv`;
