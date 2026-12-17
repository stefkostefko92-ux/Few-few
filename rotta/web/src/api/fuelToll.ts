import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, csvBlob, upload } from './client';
import { EURO_CLASSES, HttpsUrl } from './schemas';
import type { Reauth } from './master';

/**
 * Картите за гориво и пътните такси (SPEC инв. 103): вносът от файла на издателя, вносовете и отмяната им,
 * транзакциите и ориентировъчната справка за акциза. Мастър панелът — ставките на ADM.
 */
export const TX_KINDS = ['FUEL', 'TOLL'] as const;
export type TxKind = (typeof TX_KINDS)[number];
export { EURO_CLASSES, type EuroClass } from './schemas';

/** Полетата на вноса по вид — същите като в сървъра (src/domain/vehicle-tx-fields.ts). */
export const TX_FIELDS: Record<TxKind, readonly string[]> = {
  FUEL: [
    'data',
    'ora',
    'targa',
    'prodotto',
    'litri',
    'netto',
    'iva',
    'lordo',
    'paese',
    'impianto',
    'carta',
    'documento',
  ],
  TOLL: [
    'data',
    'ora',
    'targa',
    'netto',
    'iva',
    'lordo',
    'documento',
    'entrata',
    'uscita',
    'classe',
  ],
};

const ImportError = z.object({ line: z.number(), field: z.string(), code: z.string() });
export type TxImportError = z.infer<typeof ImportError>;
const DryRun = z.object({
  columns: z.array(z.object({ header: z.string(), field: z.string().nullable() })),
  records: z.number(),
  duplicates: z.number(),
  netCents: z.number(),
  ml: z.number(),
  errors: z.array(ImportError),
});
export type TxDryRun = z.infer<typeof DryRun>;
const Result = z.object({ id: z.string(), imported: z.number(), duplicates: z.number() });
export type TxResult = z.infer<typeof Result>;

const ImportRow = z.object({
  id: z.string(),
  kind: z.enum(TX_KINDS),
  rows: z.number(),
  duplicates: z.number(),
  netCents: z.number(),
  createdAt: z.string(),
});
export type TxImport = z.infer<typeof ImportRow>;

const Tx = z.object({
  id: z.string(),
  importId: z.string(),
  kind: z.enum(TX_KINDS),
  at: z.string(),
  day: z.string(),
  ml: z.number().nullable(),
  product: z.string().nullable(),
  netCents: z.number(),
  vatCents: z.number().nullable(),
  country: z.string().nullable(),
  station: z.string().nullable(),
  cardLast4: z.string().nullable(),
  docNumber: z.string().nullable(),
  entry: z.string().nullable(),
  exit: z.string().nullable(),
  tollClass: z.string().nullable(),
  vehicle: z.object({ id: z.string(), plate: z.string() }),
});
export type VehicleTx = z.infer<typeof Tx>;

export const EXCISE_REASONS = [
  'MASS_UNKNOWN',
  'MASS_UNDER_7500',
  'EURO_UNKNOWN',
  'EURO_EXCLUDED',
  'KM_UNKNOWN',
  'RATE_MISSING',
] as const;
export type ExciseReason = (typeof EXCISE_REASONS)[number];
const ExciseRow = z.object({
  vehicleId: z.string(),
  plate: z.string(),
  massKg: z.number().nullable(),
  euroClass: z.enum(EURO_CLASSES).nullable(),
  dieselMl: z.number(),
  unknownCountryMl: z.number(),
  hvoMl: z.number(),
  foreignMl: z.number(),
  otherMl: z.number(),
  km: z.number().nullable(),
  cappedMl: z.number().nullable(),
  periods: z.array(
    z.object({
      from: z.string(),
      to: z.string(),
      centsPer1000L: z.number().nullable(),
      ml: z.number(),
    }),
  ),
  estimateCents: z.number().nullable(),
  reasons: z.array(z.enum(EXCISE_REASONS)),
});
export type ExciseRow = z.infer<typeof ExciseRow>;
const Excise = z.object({
  from: z.string(),
  to: z.string(),
  deadline: z.string(),
  rows: z.array(ExciseRow),
  totals: z.object({ vehicles: z.number(), estimateCents: z.number() }),
  notice: z.string(),
});
export type ExciseReport = z.infer<typeof Excise>;

const keys = {
  imports: ['vehicle-tx', 'imports'] as const,
  tx: (from: string, to: string, kind: TxKind | null) =>
    ['vehicle-tx', 'list', from, to, kind] as const,
  excise: (year: number, quarter: number) => ['vehicle-tx', 'excise', year, quarter] as const,
};

const importPath = (kind: TxKind, columns: readonly (string | null)[] | null, dryRun: boolean) => {
  const q = new URLSearchParams({ kind });
  if (dryRun) q.set('dryRun', '1');
  if (columns) q.set('columns', columns.map((c) => c ?? '').join(','));
  return `/vehicle-tx/import?${q.toString()}`;
};

export const checkTxImport = (
  kind: TxKind,
  text: string,
  columns: readonly (string | null)[] | null,
) => upload(importPath(kind, columns, true), csvBlob(text), DryRun);

/** Внос, отмяна: всичко, което зависи от транзакциите (списъкът, справката, маржът), се чете наново. */
function useTxChange<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['vehicle-tx'] });
      await qc.invalidateQueries({ queryKey: ['margin'] });
    },
  });
}

export const useTxImport = () =>
  useTxChange(
    ({
      kind,
      text,
      columns,
    }: {
      kind: TxKind;
      text: string;
      columns: readonly (string | null)[] | null;
    }) => upload(importPath(kind, columns, false), csvBlob(text), Result),
  );

export const useDeleteTxImport = () =>
  useTxChange((id: string) =>
    api('DELETE', `/vehicle-tx/imports/${id}`, z.object({ ok: z.literal(true) })),
  );

export const useTxImports = () =>
  useQuery({
    queryKey: keys.imports,
    queryFn: () =>
      api('GET', '/vehicle-tx/imports', z.object({ imports: z.array(ImportRow) })).then(
        (r) => r.imports,
      ),
  });

export const useVehicleTx = (from: string, to: string, kind: TxKind | null) =>
  useQuery({
    queryKey: keys.tx(from, to, kind),
    queryFn: () =>
      api(
        'GET',
        `/vehicle-tx?${new URLSearchParams({ from, to, ...(kind ? { kind } : {}) }).toString()}`,
        z.object({ tx: z.array(Tx), truncated: z.boolean() }),
      ),
  });

export const useExcise = (year: number, quarter: number) =>
  useQuery({
    queryKey: keys.excise(year, quarter),
    queryFn: () => api('GET', `/excise/estimate?year=${year}&quarter=${quarter}`, Excise),
  });

export const exciseCsvUrl = (year: number, quarter: number) =>
  `/api/v1/excise/estimate?year=${year}&quarter=${quarter}&format=csv`;

// ── Мастър панелът → „Accise gasolio“ ──
const Rate = z.object({
  id: z.string(),
  fromDate: z.string(),
  toDate: z.string(),
  centsPer1000L: z.number(),
  admProtocol: z.string(),
  publishedOn: z.string(),
  sourceUrl: HttpsUrl,
});
export type ExciseRate = z.infer<typeof Rate>;
export type ExciseRateInput = Omit<ExciseRate, 'id'>;
const RATE_KEY = ['master', 'excise-rates'] as const;

export const useExciseRates = () =>
  useQuery({
    queryKey: RATE_KEY,
    queryFn: () =>
      api('GET', '/master/excise-rates', z.object({ items: z.array(Rate) })).then((r) => r.items),
  });

function useRateChange<T>(fn: (v: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: RATE_KEY });
      await qc.invalidateQueries({ queryKey: ['vehicle-tx', 'excise'] });
    },
  });
}

export const useSaveExciseRate = () =>
  useRateChange((b: ExciseRateInput & Reauth) =>
    api('POST', '/master/excise-rates', z.object({ item: Rate }), b),
  );

export const useDeleteExciseRate = () =>
  useRateChange(({ id, ...r }: { id: string } & Reauth) =>
    api('DELETE', `/master/excise-rates/${id}`, z.object({ ok: z.literal(true) }), r),
  );
