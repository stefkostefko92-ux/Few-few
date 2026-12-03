import { useMutation, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import type { RegistryKind } from '@/import/templates';
import { upload } from './client';
import { keys } from './queries';

/** Пренасянето от друг софтуер (SPEC инв. 82): проверка с избраните колони, после внос. */
const ImportError = z.object({ line: z.number(), field: z.string(), code: z.string() });
export type RegistryImportError = z.infer<typeof ImportError>;

const RegistryDryRun = z.object({
  dryRun: z.literal(true),
  columns: z.array(z.object({ header: z.string(), field: z.string().nullable() })),
  create: z.number(),
  existing: z.number(),
  errors: z.array(ImportError),
  preview: z.array(
    z.object({
      line: z.number(),
      values: z.record(z.string(), z.string().nullable()),
      existing: z.boolean(),
    }),
  ),
});
export type RegistryDryRun = z.infer<typeof RegistryDryRun>;
const RegistryResult = z.object({ created: z.number(), existing: z.number() });
export type RegistryResult = z.infer<typeof RegistryResult>;

const csv = (text: string) => new Blob([text], { type: 'text/csv' });
/** Колоните по позиция: ключ на поле или празно (пропусни) — `?columns=`. */
const query = (columns: readonly (string | null)[] | null) =>
  columns ? `columns=${encodeURIComponent(columns.map((c) => c ?? '').join(','))}` : '';

export const checkRegistryImport = (
  kind: RegistryKind,
  text: string,
  columns: readonly (string | null)[] | null,
) =>
  upload(
    `/import/${kind}?dryRun=1${columns ? `&${query(columns)}` : ''}`,
    csv(text),
    RegistryDryRun,
  );

const REFRESH: Record<RegistryKind, readonly unknown[]> = {
  drivers: keys.drivers,
  vehicles: keys.fleet('vehicles'),
  trailers: keys.fleet('trailers'),
  customers: keys.customers,
};

export function useRegistryImport(kind: RegistryKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ text, columns }: { text: string; columns: readonly (string | null)[] | null }) =>
      upload(`/import/${kind}${columns ? `?${query(columns)}` : ''}`, csv(text), RegistryResult),
    onSuccess: () => qc.invalidateQueries({ queryKey: REFRESH[kind] }),
  });
}
