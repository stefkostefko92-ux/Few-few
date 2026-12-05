import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';

/** Тахографът (SPEC инв. 69). */
const Kind = z.enum(['DRIVING', 'WORK', 'AVAILABLE', 'REST', 'UNKNOWN']);
export type TachoKind = z.infer<typeof Kind>;
const InfKind = z.enum([
  'CONTINUOUS_DRIVING',
  'DAILY_DRIVING',
  'DAILY_DRIVING_EXTENSIONS',
  'WEEKLY_DRIVING',
  'FORTNIGHT_DRIVING',
  'DAILY_REST',
  'WEEKLY_REST',
]);
export type InfKind = z.infer<typeof InfKind>;

const Driver = z.object({
  days: z.array(
    z.object({
      date: z.string(),
      driving: z.number(),
      work: z.number(),
      available: z.number(),
      rest: z.number(),
      unknown: z.number(),
    }),
  ),
  infringements: z.array(
    z.object({ kind: InfKind, at: z.string(), value: z.number(), limit: z.number() }),
  ),
  activities: z.array(z.object({ start: z.string(), end: z.string(), kind: Kind })),
  lastImport: z.object({ createdAt: z.string(), downloadedAt: z.string() }).nullable(),
});
export type TachoDriver = z.infer<typeof Driver>;

const Imported = z.object({
  id: z.string(),
  activities: z.number(),
  nameMatches: z.boolean(),
  cardNumber: z.string().nullable(),
  holder: z.string().nullable(),
  expiry: z.string().nullable(),
  periodFrom: z.string().nullable(),
  periodTo: z.string().nullable(),
});
export type Imported = z.infer<typeof Imported>;

export const useTachoDriver = (id: string | null, from: string, to: string, valid = true) =>
  useQuery({
    queryKey: ['tacho', id, from, to],
    queryFn: () => api('GET', `/tacho/drivers/${id}?from=${from}&to=${to}`, Driver),
    enabled: Boolean(id) && valid,
  });

export function useUploadTacho() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { driverId: string; file: File }) =>
      upload(
        `/tacho/files?${new URLSearchParams({
          driverId: v.driverId,
          name: v.file.name.replace(/[^\w .()-]/g, '_').slice(0, 120) || 'carta.ddd',
        }).toString()}`,
        new Blob([v.file], { type: 'application/octet-stream' }),
        Imported,
      ),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['tacho'] });
      await qc.invalidateQueries({ queryKey: ['deadlines'] });
    },
  });
}
