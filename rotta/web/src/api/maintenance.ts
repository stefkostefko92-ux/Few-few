import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';

/** Сервизът (SPEC инв. 94): записите по камион или ремарке, снимките до 5, разходът влиза в маржа по камион. */
export const MAINTENANCE_KINDS = [
  'TAGLIANDO',
  'GOMME',
  'FRENI',
  'REVISIONE',
  'TACHIGRAFO',
  'RIPARAZIONE',
  'SINISTRO',
  'ALTRO',
] as const;
export type MaintenanceKind = (typeof MAINTENANCE_KINDS)[number];
export type MaintenanceSubject = 'VEHICLE' | 'TRAILER';
export const MAX_PHOTOS = 5;

const Item = z.object({
  id: z.string(),
  kind: z.enum(MAINTENANCE_KINDS),
  performedOn: z.string(),
  description: z.string(),
  workshop: z.string().nullable(),
  costCents: z.number().nullable(),
  odometerKm: z.number().nullable(),
  reportId: z.string().nullable(),
  subject: z.object({
    type: z.enum(['VEHICLE', 'TRAILER']),
    id: z.string(),
    plate: z.string(),
  }),
  photos: z.array(z.string()),
  createdAt: z.string(),
});
export type MaintenanceRecord = z.infer<typeof Item>;

const KEY = ['maintenance'] as const;
const Ok = z.object({ ok: z.literal(true) });

export const photoUrl = (recordId: string, photoId: string) =>
  `/api/v1/maintenance/${recordId}/photos/${photoId}`;

export const useMaintenance = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () =>
      api('GET', '/maintenance', z.object({ items: z.array(Item), truncated: z.boolean() })),
  });

function useChange<T, R>(fn: (v: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: KEY });
      // Разходът за сервиз е в маржа по камион.
      void qc.invalidateQueries({ queryKey: ['margin'] });
    },
  });
}

export interface MaintenanceFields {
  kind: MaintenanceKind;
  performedOn: string;
  description: string;
  workshop: string | null;
  costCents: number | null;
  odometerKm?: number | null;
}

export const useCreateMaintenance = () =>
  useChange(
    (b: MaintenanceFields & { vehicleId?: string; trailerId?: string; reportId?: string }) =>
      api('POST', '/maintenance', z.object({ item: Item }), b),
  );

export const useUpdateMaintenance = () =>
  useChange((v: MaintenanceFields & { id: string }) => {
    const { id, ...body } = v;
    return api('PATCH', `/maintenance/${id}`, Ok, body);
  });

export const useDeleteMaintenance = () =>
  useChange((id: string) => api('DELETE', `/maintenance/${id}`, Ok));

export const useAddMaintenancePhoto = () =>
  useChange((v: { id: string; file: Blob }) =>
    upload(`/maintenance/${v.id}/photos`, v.file, z.object({ id: z.string() })),
  );

export const useDeleteMaintenancePhoto = () =>
  useChange((v: { id: string; photoId: string }) =>
    api('DELETE', `/maintenance/${v.id}/photos/${v.photoId}`, Ok),
  );
