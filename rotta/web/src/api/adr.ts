import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import { keys } from './queries';
import { AdrBlock, type AdrChecks } from './cargo-schemas';

/** ADR в детайла на курса (SPEC инв. 101): ориентировъчни предупреждения и трите отметки на превозвача. */

export function useAdrCheck(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: AdrChecks) =>
      api('PUT', `/trips/${tripId}/adr-check`, z.object({ adr: AdrBlock.nullable() }), v),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.trip(tripId) }),
  });
}
