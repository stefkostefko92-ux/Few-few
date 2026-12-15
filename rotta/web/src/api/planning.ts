import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { TripDetail } from './schemas';

// `warnings` (инв. 92): DRIVER_ABSENT — шофьорът отсъства в деня; курсът е записан, без блокиране.
const PlanAnswer = TripDetail.extend({
  created: z.boolean(),
  warnings: z.array(z.string()).default([]),
});
export type PlanAnswer = z.infer<typeof PlanAnswer>;

export interface PlanInput {
  commessaIds: string[];
  date: string;
  driverId: string | null;
  startMinute: number | null;
}

/** Commessa върху шофьор и час: в курса му за деня или в нов курс (SPEC инв. 85). */
export function usePlanCommesse() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: PlanInput) => api('POST', '/planning/commesse', PlanAnswer, v),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['commesse'] });
      void qc.invalidateQueries({ queryKey: ['trips'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['trip'] });
    },
  });
}
