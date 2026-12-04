import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';

/** Порталът на възложителя (SPEC инв. 73) и вносът от CSV (инв. 74). */
const LinkState = z.object({
  link: z
    .object({ createdAt: z.string(), expiresAt: z.string(), lastUsedAt: z.string().nullable() })
    .nullable(),
});
const key = (id: string) => ['portal-link', id] as const;

export const usePortalLink = (customerId: string) =>
  useQuery({
    queryKey: key(customerId),
    queryFn: () =>
      api('GET', `/customers/${customerId}/portal-link`, LinkState).then((r) => r.link),
  });

export function useCreatePortalLink(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api('POST', `/customers/${customerId}/portal-link`, z.object({ url: z.string() })).then(
        (r) => r.url,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(customerId) }),
  });
}
export function useRevokePortalLink(customerId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      api('DELETE', `/customers/${customerId}/portal-link`, z.object({ ok: z.literal(true) })),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(customerId) }),
  });
}

export const ImportError = z.object({ line: z.number(), field: z.string(), code: z.string() });
export type ImportError = z.infer<typeof ImportError>;
const DryRun = z.object({
  dryRun: z.literal(true),
  trips: z.number(),
  stops: z.number(),
  errors: z.array(ImportError),
  preview: z.array(
    z.object({
      date: z.string(),
      reference: z.string().nullable(),
      customerName: z.string().nullable(),
      priceCents: z.number().nullable(),
      stops: z.number(),
    }),
  ),
});
export type DryRun = z.infer<typeof DryRun>;

const csv = (text: string) => new Blob([text], { type: 'text/csv' });
export const checkImport = (text: string) => upload('/trips/import?dryRun=1', csv(text), DryRun);

export function useImportTrips() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (text: string) =>
      upload('/trips/import', csv(text), z.object({ trips: z.number(), stops: z.number() })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['trips'] }),
  });
}

/** Шаблонът — същите заглавия, които сървърът чете (src/domain/csv-import.ts). */
export const IMPORT_TEMPLATE =
  'data;riferimento;cliente;ritiro_nome;ritiro_indirizzo;ritiro_citta;ritiro_cap;ritiro_provincia;' +
  'consegna_nome;consegna_indirizzo;consegna_citta;consegna_cap;consegna_provincia;consegna_paese;' +
  'merce;colli;peso_kg;contrassegno;prezzo;note;metri_pianale;caratteristiche\n';
