import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/**
 * Командировките (SPEC инв. 93): предложение по ден от затворените спирки и часовете на смяната — никога от GPS
 * позициите. Сметката е на сървъра; уебът показва дните и праща поправка на деня с причина.
 */

export const TRASFERTA_BANDS = ['B6_12', 'B12_18', 'B18_24'] as const;
export type TrasfertaBand = (typeof TRASFERTA_BANDS)[number];
export const TRASFERTA_WARNINGS = [
  'PLACE_UNKNOWN',
  'NO_SHIFT',
  'MIXED_COUNTRIES',
  'RETURN_MIDDAY',
  'MEAL_AT_BASE',
  'G1_AGREEMENT',
  'INFO_NOT_ACKED',
] as const;
/** Откъде е предложената сума: CCNL (чл. 62) или ставката на фирмата (ал. 10). */
export const AMOUNT_SOURCES = ['CCNL', 'COMPANY'] as const;
/** Кодовете на перата в „Paghe“: лента в Италия и в чужбина и денят за проверка от консултанта. */
export const TRASFERTA_ITEMS = [
  'TRF_IT_1',
  'TRF_IT_2',
  'TRF_IT_3',
  'TRF_EST_1',
  'TRF_EST_2',
  'TRF_EST_3',
  'TRF_VER',
] as const;
export type TrasfertaItem = (typeof TRASFERTA_ITEMS)[number];

export const TrasfertaDay = z.object({
  date: z.string(),
  awayMin: z.number(),
  /** null — смесен ден: часовете в чужбина ги въвежда офисът. */
  abroadMin: z.number().nullable(),
  countries: z.array(z.string()),
  overnight: z.boolean(),
  continues: z.boolean().default(false),
  // Непозната лента или сигнал от по-нов сървър не чупи страницата.
  band: z.string().nullable(),
  amountCents: z.number().nullable(),
  amountSource: z.string().nullable().default(null),
  /** Денят е за проверка от консултанта: без сума, перото е `TRF_VER`. */
  verify: z.boolean().default(false),
  regime: z.string(),
  mealProvided: z.boolean(),
  lodgingProvided: z.boolean(),
  mealAtBase: z.boolean(),
  corrected: z.boolean(),
  warnings: z.array(z.string()),
});
export type TrasfertaDay = z.infer<typeof TrasfertaDay>;

export const TrasfertaCorrection = z.object({
  id: z.string(),
  date: z.string(),
  awayMin: z.number().nullable(),
  abroadMin: z.number().nullable(),
  overnight: z.boolean().nullable(),
  excluded: z.boolean(),
  mealProvided: z.boolean(),
  lodgingProvided: z.boolean(),
  mealAtBase: z.boolean(),
  reason: z.string(),
  createdAt: z.string(),
});
export type TrasfertaCorrection = z.infer<typeof TrasfertaCorrection>;

const MonthTrasferte = z.object({
  month: z.string(),
  status: z.string(),
  closed: z.boolean(),
  /** Без адрес на седалището няма от какво да се мери „извън“. */
  baseMissing: z.boolean(),
  days: z.array(TrasfertaDay),
  corrections: z.array(TrasfertaCorrection),
});
export type MonthTrasferte = z.infer<typeof MonthTrasferte>;

export const useMonthTrasferte = (driverId: string, month: string, enabled = true) =>
  useQuery({
    queryKey: ['payroll', 'trasferte', driverId, month],
    queryFn: () =>
      api('GET', `/payroll/drivers/${driverId}/months/${month}/trasferte`, MonthTrasferte),
    enabled,
  });

/** Всяка промяна чете наново Presenze; включването чете и /me (секцията в месеца зависи от него). */
function useTrasferteMutation<V, T>(fn: (v: V) => Promise<T>, alsoMe = false) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Паролата и TOTP не остават в кеша на заявките.
    gcTime: 0,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['payroll'] });
      if (alsoMe) await qc.invalidateQueries({ queryKey: ['me'] });
    },
  });
}

const Ok = z.object({}).passthrough();

export interface NewTrasfertaCorrection {
  driverId: string;
  date: string;
  awayMin?: number | null;
  abroadMin?: number | null;
  overnight?: boolean | null;
  excluded?: boolean;
  mealProvided?: boolean;
  lodgingProvided?: boolean;
  mealAtBase?: boolean;
  reason: string;
}

export const useAddTrasfertaCorrection = () =>
  useTrasferteMutation((v: NewTrasfertaCorrection) =>
    api('POST', '/payroll/trasferte/corrections', z.object({ id: z.string() }), v),
  );
export const useVoidTrasfertaCorrection = () =>
  useTrasferteMutation((v: { id: string; reason: string }) =>
    api('POST', `/payroll/trasferte/corrections/${v.id}/void`, Ok, { reason: v.reason }),
  );
export const useEnableTrasferte = () =>
  useTrasferteMutation(
    (v: { acceptContractVersion: string; password: string; totpCode?: string }) =>
      api('POST', '/payroll/trasferte/enable', Ok, v),
    true,
  );
export const useDisableTrasferte = () =>
  useTrasferteMutation(
    (v: { password: string; totpCode?: string }) =>
      api('POST', '/payroll/trasferte/disable', Ok, v),
    true,
  );
