import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { keys } from './queries';

/** The fields of PATCH /drivers/:id (`DriverBody.partial()` on the server). */
export interface DriverPatch {
  firstName: string;
  lastName: string;
  phone: string | null;
  locale: string;
}

/** Промяна на профила на шофьора: име, телефон, език на приложението. */
export function useUpdateDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: DriverPatch & { id: string }) =>
      api('PATCH', `/drivers/${id}`, z.object({ driver: z.object({ id: z.string() }) }), body),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.drivers }),
  });
}
