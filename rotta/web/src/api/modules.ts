import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Модулите, които фирмата включва сама с приемане на версията на договора (SPEC инв. 102). */

export const APP_MODULES = [
  'PALLET_VOUCHERS',
  'FUEL_TOLL',
  'API',
  'SDI',
  'GPS_ETA',
  'AI_ORDERS',
  'TELEMATICS',
] as const;
export type AppModule = (typeof APP_MODULES)[number];

const ModuleRow = z.object({
  module: z.enum(APP_MODULES),
  enabled: z.boolean(),
  contractVersion: z.string().nullable(),
  enabledAt: z.string().nullable(),
});
export const ModulesAnswer = z.object({
  contractVersion: z.string(),
  modules: z.array(ModuleRow),
});
export type ModulesAnswer = z.infer<typeof ModulesAnswer>;

const moduleKeys = { all: ['modules'] as const };

export const useModules = () =>
  useQuery({ queryKey: moduleKeys.all, queryFn: () => api('GET', '/modules', ModulesAnswer) });

/** Състоянието на един модул; `undefined`, докато списъкът се зарежда. */
export function useModule(module: AppModule) {
  const q = useModules();
  const row = q.data?.modules.find((m) => m.module === module);
  return { query: q, row, version: q.data?.contractVersion ?? '' };
}

type Auth = { password: string; totpCode?: string };

function useModuleMutation<V>(fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    // Модулът сменя какво връщат маршрутите му: списъкът и данните му се четат наново.
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: moduleKeys.all });
      await qc.invalidateQueries({ queryKey: ['pallets'] });
      await qc.invalidateQueries({ queryKey: ['vehicle-tx'] });
      await qc.invalidateQueries({ queryKey: ['margin'] });
      await qc.invalidateQueries({ queryKey: ['api-keys'] });
      await qc.invalidateQueries({ queryKey: ['webhooks'] });
      await qc.invalidateQueries({ queryKey: ['sdi'] });
      await qc.invalidateQueries({ queryKey: ['telematics'] });
      await qc.invalidateQueries({ queryKey: ['profile'] });
    },
  });
}

export const useEnableModule = (module: AppModule) =>
  useModuleMutation((v: Auth & { acceptContractVersion: string }) =>
    api('POST', `/modules/${module}/enable`, z.unknown(), v),
  );
export const useDisableModule = (module: AppModule) =>
  useModuleMutation((v: Auth) => api('POST', `/modules/${module}/disable`, z.unknown(), v));
