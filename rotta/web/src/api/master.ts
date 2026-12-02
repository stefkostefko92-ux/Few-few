import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/** Мастър панелът — интеграциите (SPEC инв. 63). Тайните не идват никога: само дали ги има. */

export const SETTING_KEYS = ['smtp', 'opencage', 'osrm', 'firebase'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];

const Status = z.object({
  source: z.enum(['panel', 'env', 'none']),
  value: z.record(z.string(), z.unknown()).nullable(),
  secretSet: z.boolean(),
  updatedAt: z.string().nullable(),
  updatedBy: z.string().nullable(),
});
export type SettingStatus = z.infer<typeof Status>;
const Statuses = z.object({
  settings: z.object({ smtp: Status, opencage: Status, osrm: Status, firebase: Status }),
});
export type Statuses = z.infer<typeof Statuses>['settings'];
const Probe = z.object({ ok: z.boolean(), error: z.string().nullable() });
export type Probe = z.infer<typeof Probe>;

export interface Reauth {
  password: string;
  totpCode: string;
}

const KEY = ['master', 'settings'] as const;

export const useMasterSettings = () =>
  useQuery({
    queryKey: KEY,
    queryFn: () => api('GET', '/master/settings', Statuses).then((r) => r.settings),
  });

export function useSaveSetting(key: SettingKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown> & Reauth) =>
      api('PUT', `/master/settings/${key}`, Statuses, body).then((r) => r.settings),
    onSuccess: (s) => qc.setQueryData(KEY, s),
  });
}

export function useRemoveSetting(key: SettingKey) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Reauth) =>
      api('DELETE', `/master/settings/${key}`, Statuses, body).then((r) => r.settings),
    onSuccess: (s) => qc.setQueryData(KEY, s),
  });
}

export const useTestSetting = (key: SettingKey) =>
  useMutation({ mutationFn: () => api('POST', `/master/settings/${key}/test`, Probe) });
