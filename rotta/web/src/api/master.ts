import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';
import { ContractParty } from './contract';

/** Мастър панелът — интеграциите (SPEC инв. 63). Тайните не идват никога: само дали ги има. */

export const SETTING_KEYS = ['smtp', 'opencage', 'osrm', 'firebase', 'vertex'] as const;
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
  settings: z.object({
    smtp: Status,
    opencage: Status,
    osrm: Status,
    firebase: Status,
    vertex: Status,
  }),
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

/** Дали push стига до телефоните (SPEC инв. 63, 87): само броеве и кодът на последната грешка. */
const PushHealth = z.object({
  enabled: z.boolean(),
  appConfigured: z.boolean(),
  devices: z.object({
    active: z.number().int().nonnegative(),
    withPush: z.number().int().nonnegative(),
    okLast24h: z.number().int().nonnegative(),
  }),
  lastError: z.object({ code: z.string().regex(/^[A-Z0-9_]{1,40}$/), at: z.string() }).nullable(),
});
export type PushHealth = z.infer<typeof PushHealth>;

export const usePushHealth = () =>
  useQuery({
    queryKey: [...KEY, 'firebase', 'health'],
    queryFn: () => api('GET', '/master/settings/firebase/health', PushHealth),
    retry: false,
  });

/** Изданията на приложението (SPEC инв. 64). */
const Release = z.object({
  id: z.string(),
  versionCode: z.number(),
  versionName: z.string(),
  minSupported: z.number(),
  sha256: z.string(),
  sizeBytes: z.number(),
  active: z.boolean(),
  createdAt: z.string(),
  publishedAt: z.string().nullable(),
});
export type Release = z.infer<typeof Release>;
const Releases = z.object({ releases: z.array(Release), enabled: z.boolean() });

const RELEASES = ['master', 'releases'] as const;

export const useReleases = () =>
  useQuery({ queryKey: RELEASES, queryFn: () => api('GET', '/master/releases', Releases) });

export function useUploadRelease() {
  const qc = useQueryClient();
  return useMutation({
    // Версията и кодът се четат от самото APK на сървъра (SPEC инв. 64) — тук само минимумът.
    mutationFn: (v: { file: Blob; minSupported: number | null }) =>
      upload(
        v.minSupported === null
          ? '/master/releases'
          : `/master/releases?${new URLSearchParams({ minSupported: String(v.minSupported) }).toString()}`,
        v.file.type
          ? v.file
          : new Blob([v.file], { type: 'application/vnd.android.package-archive' }),
        z.object({ release: Release }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: RELEASES }),
  });
}

export function usePublishRelease() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string } & Reauth) =>
      api('POST', `/master/releases/${v.id}/publish`, z.object({ release: Release }), {
        password: v.password,
        totpCode: v.totpCode,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: RELEASES }),
  });
}

/** Фирмите (SPEC инв. 65). */
export const SubscriptionKind = z.enum(['unlimited', 'trial', 'active', 'expired']);
const Subscription = z.object({ kind: SubscriptionKind, until: z.string().nullable() });
const CompanyRow = z.object({
  id: z.string(),
  name: z.string(),
  vatNumber: z.string().nullable(),
  createdAt: z.string(),
  owner: z.object({ name: z.string(), email: z.string() }).nullable(),
  pendingInvite: z.object({ expiresAt: z.string() }).nullable(),
  drivers: z.number(),
  maxDrivers: z.number().nullable(),
  subscription: Subscription,
  closureScheduledFor: z.string().nullable(),
  contractParty: ContractParty.nullable(),
});
export type CompanyRow = z.infer<typeof CompanyRow>;
const Invite = z.object({ sent: z.boolean(), url: z.string().nullable() });
export type Invite = z.infer<typeof Invite>;

const COMPANIES = ['master', 'companies'] as const;

export const useCompanies = () =>
  useQuery({
    queryKey: COMPANIES,
    queryFn: () =>
      api('GET', '/master/companies', z.object({ companies: z.array(CompanyRow) })).then(
        (r) => r.companies,
      ),
  });

export function useCreateCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      name: string;
      vatNumber?: string;
      ownerName: string;
      ownerEmail: string;
      trialDays: number;
    }) =>
      api(
        'POST',
        '/master/companies',
        z.object({ company: z.object({ id: z.string() }), invite: Invite.nullable() }),
        body,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: COMPANIES }),
  });
}

export function useResendInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api('POST', `/master/companies/${id}/invite`, z.object({ invite: Invite })).then(
        (r) => r.invite,
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: COMPANIES }),
  });
}

export function useExtendCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      v: {
        id: string;
        days: number | null;
        maxDrivers: number | null;
        reason: string;
      } & Reauth,
    ) =>
      api('POST', `/master/companies/${v.id}/extend`, z.object({ subscription: Subscription }), {
        days: v.days,
        maxDrivers: v.maxDrivers,
        reason: v.reason,
        password: v.password,
        totpCode: v.totpCode,
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: COMPANIES }),
  });
}
