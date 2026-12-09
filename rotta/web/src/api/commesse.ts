import { PalletStopFields } from './cargo-schemas';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, csvBlob, upload } from './client';
import type { StopInput } from './trip-save';
import { ImportError, IMPORT_TEMPLATE } from './portal';
import { CargoKind, TripDetail, TripStatus } from './schemas';

/** Commesse — поръчките на клиентите (SPEC инв. 84): списък, запис, отказ, внос и влизане в курс. */

export const COMMESSA_STATES = [
  'DA_PIANIFICARE',
  'PIANIFICATA',
  'IN_CORSO',
  'CHIUSA',
  'ANNULLATA',
] as const;
export const CommessaState = z.enum(COMMESSA_STATES);
export type CommessaState = z.infer<typeof CommessaState>;

const when = z.string().nullable();
const text = z.string().nullable();
const opt = text.optional();

/** Шаблонът на спирките: само полетата за планиране, без статус и доказателства. */
export const CommessaStop = z.object({
  id: z.string(),
  seq: z.number(),
  kind: CargoKind,
  customerId: text,
  name: z.string(),
  address: z.string(),
  city: text,
  postalCode: text,
  province: text,
  country: z.string(),
  windowFrom: when,
  windowTo: when,
  requiredAt: when,
  notes: text,
  goodsDescription: text,
  packageCount: z.number().nullable(),
  consignorName: opt,
  consignorAddress: opt,
  consigneeName: opt,
  packaging: opt,
  marks: opt,
  dangerousGoods: opt,
  grossWeightGrams: z.number().nullable().optional(),
  expectedCents: z.number().nullable(),
  /** Изискванията на мястото и метрите от пода (SPEC инв. 86). */
  needs: z.array(z.string()).optional(),
  loadingDm: z.number().nullable().optional(),
  ...PalletStopFields,
  /** Координатите от геокодирането (сървърът); цената от тарифата ги ползва само при непроменен адрес. */
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});
export type CommessaStop = z.infer<typeof CommessaStop>;

export const Commessa = z.object({
  id: z.string(),
  number: z.number(),
  year: z.number(),
  code: z.string(),
  state: CommessaState,
  reference: text,
  loadDate: z.string(),
  deliveryDate: when,
  priceCents: z.number().nullable(),
  notes: text,
  tripId: text,
  /** Записана от чернова на AI (инв. 108). */
  aiDraft: z.boolean().default(false),
  customerId: z.string(),
  customer: z.object({ id: z.string(), name: z.string() }),
  trip: z
    .object({
      id: z.string(),
      date: z.string(),
      status: TripStatus,
      driver: z.object({ firstName: z.string(), lastName: z.string() }).nullable(),
      vehicle: z.object({ plate: z.string() }).nullable(),
    })
    .nullable(),
  stops: z.array(CommessaStop),
});
export type Commessa = z.infer<typeof Commessa>;

export interface CommessaFilter {
  state?: CommessaState;
  from?: string;
  to?: string;
  customerId?: string;
}

export interface CommessaInput {
  customerId: string;
  reference: string | null;
  loadDate: string;
  deliveryDate: string | null;
  priceCents: number | null;
  notes: string | null;
  stops: Omit<StopInput, 'id'>[];
  /** Само при създаване от черновата на AI (инв. 108). */
  aiDraft?: true;
}

const ALL = ['commesse'] as const;
const query = (f: CommessaFilter) =>
  new URLSearchParams(
    Object.entries(f).filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]),
  ).toString();

export const useCommesse = (f: CommessaFilter = {}, enabled = true) =>
  useQuery({
    queryKey: [...ALL, 'list', f],
    enabled,
    queryFn: () => {
      const q = query(f);
      return api(
        'GET',
        `/commesse${q ? `?${q}` : ''}`,
        z.object({ commesse: z.array(Commessa) }),
      ).then((r) => r.commesse);
    },
  });

export const useCommessa = (id: string, enabled = true) =>
  useQuery({
    queryKey: [...ALL, 'one', id],
    enabled,
    queryFn: () =>
      api('GET', `/commesse/${id}`, z.object({ commessa: Commessa })).then((r) => r.commessa),
  });

const One = z.object({ commessa: Commessa });

function useCommessaMutation<V, R>(fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: ALL }),
  });
}

export const useSaveCommessa = () =>
  useCommessaMutation((v: { id?: string; body: CommessaInput }) =>
    (v.id
      ? api('PUT', `/commesse/${v.id}`, One, v.body)
      : api('POST', '/commesse', One, v.body)
    ).then((r) => r.commessa),
  );

export const useCancelCommessa = () =>
  useCommessaMutation((id: string) => api('POST', `/commesse/${id}/cancel`, One));

export const useDeleteCommessa = () =>
  useCommessaMutation((id: string) => api('DELETE', `/commesse/${id}`, z.unknown()));

/** Курсът след промяна на commesse в него — редакторът слива спирките с отговора. */
function useTripCommesse<V>(tripId: string, fn: (v: V) => Promise<TripDetail>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ALL });
      void qc.invalidateQueries({ queryKey: ['trips'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['trip', tripId] });
    },
  });
}

export const useAddCommesse = (tripId: string) =>
  useTripCommesse(tripId, (ids: string[]) =>
    api('POST', `/trips/${tripId}/commesse`, TripDetail, { commessaIds: ids }).then((r) => r.trip),
  );

export const useRemoveCommessa = (tripId: string) =>
  useTripCommesse(tripId, (id: string) =>
    api('DELETE', `/trips/${tripId}/commesse/${id}`, TripDetail).then((r) => r.trip),
  );

/** Проверката на файла преди вноса — същата форма като при курсовете, с датата на товарене. */
export const CommesseDryRun = z.object({
  dryRun: z.literal(true),
  commesse: z.number(),
  stops: z.number(),
  errors: z.array(ImportError),
  preview: z.array(
    z.object({
      loadDate: z.string(),
      reference: z.string().nullable(),
      customerName: z.string().nullable(),
      priceCents: z.number().nullable(),
      stops: z.number(),
    }),
  ),
});

export const checkCommesseImport = (body: string) =>
  upload('/commesse/import?dryRun=1', csvBlob(body), CommesseDryRun);

export const useImportCommesse = () =>
  useCommessaMutation((body: string) =>
    upload(
      '/commesse/import',
      csvBlob(body),
      z.object({ commesse: z.number(), stops: z.number() }),
    ),
  );

/** Същите заглавия като при курсовете; колоната „cliente“ тук е задължителна. */
export const COMMESSE_TEMPLATE = IMPORT_TEMPLATE;
