import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/**
 * Телематиката на камиона (SPEC инв. 109): акаунтът при Webfleet или Geotab (записва го OWNER с повторен вход),
 * уредите (ADMIN+, без позиции) и връзката камион ↔ уред. Данните за вход не идват тук.
 */

export const PROVIDERS = ['WEBFLEET', 'GEOTAB'] as const;
export type Provider = (typeof PROVIDERS)[number];
export const TELE_ERRORS = ['AUTH_FAILED', 'RATE_LIMITED', 'UNAVAILABLE', 'BAD_RESPONSE'] as const;

const Account = z.object({
  provider: z.enum(PROVIDERS),
  label: z.string(),
  username: z.string(),
  setAt: z.string(),
  lastPollAt: z.string().nullable(),
  lastOkAt: z.string().nullable(),
  lastError: z.enum(TELE_ERRORS).nullable(),
  pausedAt: z.string().nullable(),
});
export type TeleAccount = z.infer<typeof Account>;
const State = z.object({ enabled: z.boolean(), account: Account.nullable() });

export const Unit = z.object({
  unit: z.string(),
  name: z.string(),
  number: z.string().nullable(),
  plate: z.string().nullable(),
});
export type Unit = z.infer<typeof Unit>;

export type WebfleetLogin = { account: string; username: string; password: string; apiKey: string };
export type GeotabLogin = { database: string; username: string; password: string };
type Auth = { password: string; totpCode?: string };
export type AccountInput =
  | ({ provider: 'WEBFLEET'; login: WebfleetLogin } & Auth)
  | ({ provider: 'GEOTAB'; login: GeotabLogin } & Auth);

const KEY = ['telematics'] as const;

export const useTelematics = (enabled: boolean) =>
  useQuery({
    queryKey: [...KEY, 'state'],
    queryFn: () => api('GET', '/telematics', State),
    enabled,
  });

function useTeleMutation<V, T>(fn: (v: V) => Promise<T>, also: readonly string[] = []) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: KEY });
      for (const k of also) await qc.invalidateQueries({ queryKey: [k] });
    },
  });
}

export const useSetTeleAccount = () =>
  useTeleMutation((v: AccountInput) =>
    api('PUT', '/telematics/account', z.object({ account: Account }), v),
  );
export const useRemoveTeleAccount = () =>
  useTeleMutation((_: void) => api('DELETE', '/telematics/account', z.object({ ok: z.boolean() })));

/** Уредите се четат при поискване (бутон), не при всяко отваряне: доставчикът има лимит на заявките. */
export const useReadUnits = () =>
  useMutation({
    mutationFn: () => api('GET', '/telematics/units', z.object({ units: z.array(Unit) })),
  });

export const useLinkUnit = () =>
  useTeleMutation(
    (v: { vehicleId: string; unit: string | null }) =>
      api(
        'PUT',
        `/vehicles/${v.vehicleId}/telematics`,
        z.object({
          vehicle: z.object({
            id: z.string(),
            plate: z.string(),
            telematicsUnit: z.string().nullable(),
          }),
        }),
        { unit: v.unit },
      ),
    ['fleet'],
  );
