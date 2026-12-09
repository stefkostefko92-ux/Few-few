import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Сроковете (SPEC инв. 68); километрите — само за камион (инв. 94). */
export const SUBJECT_KINDS = {
  VEHICLE: [
    'REVISIONE',
    'ASSICURAZIONE',
    'BOLLO',
    'TACHIGRAFO_REVISIONE',
    'TACHIGRAFO_SCARICO_VEICOLO',
    'ATP',
    'ADR_VEICOLO',
    'TAGLIANDO',
    'ALTRO',
  ],
  TRAILER: ['REVISIONE', 'ASSICURAZIONE', 'ATP', 'ADR_VEICOLO', 'TAGLIANDO', 'ALTRO'],
  DRIVER: [
    'PATENTE',
    'CQC',
    'CARTA_TACHIGRAFICA',
    'TACHIGRAFO_SCARICO_CARTA',
    'ADR_AUTISTA',
    'VISITA_MEDICA',
    'ALTRO',
  ],
} as const;
export type Subject = keyof typeof SUBJECT_KINDS;
export type DeadlineKind = (typeof SUBJECT_KINDS)[Subject][number];
export const REPEAT_DEFAULT: Partial<Record<DeadlineKind, number>> = {
  TACHIGRAFO_SCARICO_CARTA: 28,
  TACHIGRAFO_SCARICO_VEICOLO: 90,
};

const Kind = z.enum([
  'REVISIONE',
  'ASSICURAZIONE',
  'BOLLO',
  'TACHIGRAFO_REVISIONE',
  'TACHIGRAFO_SCARICO_VEICOLO',
  'ATP',
  'ADR_VEICOLO',
  'TAGLIANDO',
  'PATENTE',
  'CQC',
  'CARTA_TACHIGRAFICA',
  'TACHIGRAFO_SCARICO_CARTA',
  'ADR_AUTISTA',
  'VISITA_MEDICA',
  'ALTRO',
]);
const Item = z.object({
  id: z.string(),
  kind: Kind,
  label: z.string().nullable(),
  dueOn: z.string(),
  daysLeft: z.number(),
  repeatDays: z.number().nullable(),
  /** Показанието на таблото, до което важи срокът; `kmLeft` е null без него или без показание на камиона. */
  dueKm: z.number().nullish(),
  repeatKm: z.number().nullish(),
  kmLeft: z.number().nullish(),
  subject: z.object({
    type: z.enum(['VEHICLE', 'TRAILER', 'DRIVER']),
    label: z.string(),
    active: z.boolean(),
  }),
});
export type Deadline = z.infer<typeof Item>;

/** Скорошен по километри: до 1000 км преди прага (като напомнянето на сървъра). */
export const KM_SOON = 1000;
/** Групата на срока: кое дойде първо — датата или километрите (инв. 94). */
export function urgencyOf(d: Deadline): 'overdue' | 'soon' | 'later' {
  if (d.daysLeft < 0 || (d.kmLeft ?? 0) < 0) return 'overdue';
  if (d.daysLeft <= 30 || (d.kmLeft != null && d.kmLeft <= KM_SOON)) return 'soon';
  return 'later';
}

const KEY = ['deadlines'] as const;
const SUMMARY = ['deadlines', 'summary'] as const;

export const useDeadlines = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      api('GET', '/deadlines', z.object({ items: z.array(Item) })).then((r) => r.items),
  });

export const useDeadlineSummary = (enabled: boolean) =>
  useQuery({
    queryKey: SUMMARY,
    queryFn: () =>
      api('GET', '/deadlines/summary', z.object({ overdue: z.number(), soon: z.number() })),
    enabled,
    staleTime: 5 * 60_000,
  });

function useChange<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => qc.invalidateQueries({ queryKey: KEY }) });
}

export const useCreateDeadline = () =>
  useChange(
    (b: {
      kind: DeadlineKind;
      vehicleId?: string;
      trailerId?: string;
      driverId?: string;
      dueOn: string;
      label: string | null;
      repeatDays: number | null;
      dueKm?: number | null;
      repeatKm?: number | null;
    }) => api('POST', '/deadlines', z.object({ item: z.object({ id: z.string() }) }), b),
  );
export const useUpdateDeadline = () =>
  useChange(
    (v: { id: string; dueOn?: string; label?: string | null; repeatDays?: number | null }) => {
      const { id, ...body } = v;
      return api('PATCH', `/deadlines/${id}`, z.object({ ok: z.literal(true) }), body);
    },
  );
export const useDoneDeadline = () =>
  useChange((id: string) =>
    api(
      'POST',
      `/deadlines/${id}/done`,
      z.object({ dueOn: z.string(), dueKm: z.number().nullish() }),
    ),
  );
export const useDeleteDeadline = () =>
  useChange((id: string) => api('DELETE', `/deadlines/${id}`, z.object({ ok: z.literal(true) })));
