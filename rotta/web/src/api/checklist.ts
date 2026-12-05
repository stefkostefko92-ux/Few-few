import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Чеклист преди тръгване (SPEC инв. 58): шаблонът на фирмата и попълването на един курс. */

export const ChecklistTemplate = z.object({
  id: z.string(),
  required: z.boolean(),
  items: z.array(
    z.object({ id: z.string(), seq: z.number(), text: z.string(), critical: z.boolean() }),
  ),
});
export type ChecklistTemplate = z.infer<typeof ChecklistTemplate>;
const TemplateAnswer = z.object({ template: ChecklistTemplate.nullable() });

export const ChecklistRun = z.object({
  submittedAt: z.string(),
  issues: z.number(),
  answers: z.array(
    z.object({
      text: z.string(),
      critical: z.boolean(),
      ok: z.boolean(),
      note: z.string().nullable(),
    }),
  ),
});
export type ChecklistRun = z.infer<typeof ChecklistRun>;
const RunAnswer = z.object({ run: ChecklistRun.nullable() });

const keys = {
  template: ['checklist'] as const,
  run: (tripId: string) => ['checklist', 'trip', tripId] as const,
};

export const useChecklist = () =>
  useQuery({
    queryKey: keys.template,
    queryFn: () => api('GET', '/checklist', TemplateAnswer).then((r) => r.template),
  });

export function useSaveChecklist() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { required: boolean; items: { text: string; critical: boolean }[] }) =>
      api('PUT', '/checklist', TemplateAnswer, v).then((r) => r.template),
    onSuccess: (template) => qc.setQueryData(keys.template, template),
  });
}

export const useTripChecklist = (tripId: string) =>
  useQuery({
    queryKey: keys.run(tripId),
    queryFn: () => api('GET', `/trips/${tripId}/checklist`, RunAnswer).then((r) => r.run),
  });
