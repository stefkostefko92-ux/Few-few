import { useMutation } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** „Ottimizza l’ordine“ (SPEC инв. 99): предложение за реда на спирките; сървърът не записва нищо. */

const Cost = z.object({
  distanceM: z.number().nonnegative(),
  durationS: z.number().nonnegative(),
  lateStops: z.number().int().nonnegative(),
  lateS: z.number().nonnegative(),
});
export type OrderCost = z.infer<typeof Cost>;

const Plan = z.object({
  changed: z.boolean(),
  order: z.array(z.string()),
  before: Cost.nullable(),
  after: Cost.nullable(),
  precedenceFixed: z.boolean(),
  windows: z.boolean(),
  start: z.enum(['LAST_DONE', 'DEPOT', 'FREE']),
  end: z.enum(['DEPOT', 'FREE']),
});
export type OrderPlan = z.infer<typeof Plan>;

const Answer = z.object({ plan: Plan });

/** Грешките от домейна (409), които уебът казва с думи; всичко друго минава през `errorKey`. */
export const OPTIMIZE_ERRORS = [
  'NO_COORDS',
  'ROUTING_OFF',
  'NO_ROUTE',
  'ROUTING_FAILED',
  'TOO_MANY_STOPS',
  'STOPS_CHANGED',
  'TRIP_CLOSED',
] as const;
export type OptimizeError = (typeof OPTIMIZE_ERRORS)[number];
export const isOptimizeError = (code: string): code is OptimizeError =>
  (OPTIMIZE_ERRORS as readonly string[]).includes(code);

export function useOptimizeTrip(tripId: string) {
  return useMutation({
    mutationFn: async (v: { order: string[] }): Promise<OrderPlan> =>
      (await api('POST', `/trips/${tripId}/optimize`, Answer, v)).plan,
  });
}
