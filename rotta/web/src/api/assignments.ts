import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Камионите по шофьори с история (SPEC инв. 77). */
const Row = z.object({
  id: z.string(),
  fromDate: z.string(),
  toDate: z.string().nullable(),
  note: z.string().nullable(),
  vehicle: z.object({ id: z.string(), plate: z.string() }),
  driver: z.object({ id: z.string(), firstName: z.string(), lastName: z.string() }),
});
export type Assignment = z.infer<typeof Row>;
const Active = z.object({
  id: z.string(),
  driverId: z.string(),
  vehicleId: z.string(),
  plate: z.string(),
  fromDate: z.string(),
  toDate: z.string().nullable(),
});
export type ActiveAssignment = z.infer<typeof Active>;

const ALL = ['assignments'] as const;

export const useActiveAssignments = (date: string) =>
  useQuery({
    queryKey: [...ALL, 'active', date],
    queryFn: () =>
      api(
        'GET',
        `/vehicle-assignments?date=${date}`,
        z.object({ assignments: z.array(Active) }),
      ).then((r) => r.assignments),
  });

export const useVehicleAssignments = (vehicleId: string) =>
  useQuery({
    queryKey: [...ALL, 'vehicle', vehicleId],
    queryFn: () =>
      api(
        'GET',
        `/vehicles/${vehicleId}/assignments`,
        z.object({ assignments: z.array(Row) }),
      ).then((r) => r.assignments),
  });

function useChange<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: ALL }) });
}
const One = z.object({ assignment: Row });

export const useAssignVehicle = (vehicleId: string) =>
  useChange(
    (b: { driverId: string; fromDate: string; toDate: string | null; note: string | null }) =>
      api('POST', `/vehicles/${vehicleId}/assignments`, One, b),
  );
export const useEndAssignment = () =>
  useChange((v: { id: string; toDate: string | null }) =>
    api('PATCH', `/vehicle-assignments/${v.id}`, One, { toDate: v.toDate }),
  );
export const useDeleteAssignment = () =>
  useChange((id: string) =>
    api('DELETE', `/vehicle-assignments/${id}`, z.object({ ok: z.literal(true) })),
  );
