import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';
import {
  AccountAnswer,
  ActivationCode,
  AuditList,
  Board,
  CustomerList,
  CustomerSaved,
  DriverCreated,
  DriverList,
  Me,
  MemberList,
  ProfileAnswer,
  TrackingLink,
  TripDetail,
  TripList,
  VehicleList,
  VehicleSaved,
  type EuroClass,
  type Locale,
  type Theme,
} from './schemas';

/** Ключовете на кеша: събитията на живо опресняват по тях (lib/live.ts). */
export const keys = {
  me: ['me'] as const,
  board: (date: string) => ['board', date] as const,
  trips: (from: string, to: string) => ['trips', from, to] as const,
  trip: (id: string) => ['trip', id] as const,
  drivers: ['drivers'] as const,
  fleet: (kind: FleetKind) => ['fleet', kind] as const,
  customers: ['customers'] as const,
  members: ['members'] as const,
  audit: ['audit'] as const,
  profile: ['profile'] as const,
};

export type FleetKind = 'vehicles' | 'trailers';
export const OkAnswer = z.object({ ok: z.boolean() });
export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: () => api('GET', '/me', Me), retry: false });

export const useBoard = (date: string) =>
  useQuery({ queryKey: keys.board(date), queryFn: () => api('GET', `/board?date=${date}`, Board) });

export const useTrips = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: keys.trips(from, to),
    queryFn: () =>
      api('GET', `/trips?from=${from}&to=${to}`, TripList).then((r) => ({
        trips: r.trips,
        truncated: r.truncated === true,
      })),
    enabled,
  });

export const useTrip = (id: string, enabled = true) =>
  useQuery({
    queryKey: keys.trip(id),
    queryFn: () => api('GET', `/trips/${id}`, TripDetail).then((r) => r.trip),
    enabled: enabled && id !== '',
  });

export const useDrivers = () =>
  useQuery({
    queryKey: keys.drivers,
    queryFn: () => api('GET', '/drivers', DriverList).then((r) => r.drivers),
  });

export const useFleet = (kind: FleetKind) =>
  useQuery({
    queryKey: keys.fleet(kind),
    queryFn: () => api('GET', `/${kind}`, VehicleList).then((r) => r.items),
  });

export const useCustomers = () =>
  useQuery({
    queryKey: keys.customers,
    queryFn: () => api('GET', '/customers', CustomerList).then((r) => r.customers),
  });

export const useMembers = (enabled: boolean) =>
  useQuery({
    queryKey: keys.members,
    queryFn: () => api('GET', '/members', MemberList),
    enabled,
  });

export const useAudit = (enabled: boolean) =>
  useQuery({
    queryKey: keys.audit,
    queryFn: () => api('GET', '/audit', AuditList).then((r) => r.entries),
    enabled,
  });

export const useProfile = (enabled: boolean) =>
  useQuery({
    queryKey: keys.profile,
    queryFn: () => api('GET', '/compliance-profile', ProfileAnswer).then((r) => r.profile),
    enabled,
  });

// ── Промени ──

export function usePrefs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (prefs: { locale?: Locale; theme?: Theme }) =>
      api('PATCH', '/me', z.object({ prefs: z.object({}).passthrough() }), prefs),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.me }),
  });
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api('POST', '/auth/logout', OkAnswer),
    onSettled: () => qc.clear(),
  });
}

export function useSwitchCompany() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (companyId: string) => api('POST', '/auth/company', OkAnswer, { companyId }),
    // Друга фирма: кешът и потокът на живо са на старата — презареждаме от нулата.
    onSuccess: () => {
      qc.clear();
      window.location.assign('/');
    },
  });
}

export function useCreateDriver() {
  const qc = useQueryClient();
  return useMutation({
    // Тайната (временна парола, парола, TOTP) не остава в кеша на заявките.
    gcTime: 0,
    mutationFn: (v: {
      firstName: string;
      lastName: string;
      phone: string | null;
      locale: string;
      email?: string;
    }) => api('POST', '/drivers', DriverCreated, v),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.drivers }),
  });
}

export function useDriverAccount() {
  const qc = useQueryClient();
  return useMutation({
    // Тайната (временна парола, парола, TOTP) не остава в кеша на заявките.
    gcTime: 0,
    mutationFn: (v: { id: string; email: string }) =>
      api('POST', `/drivers/${v.id}/account`, AccountAnswer, { email: v.email }),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.drivers }),
  });
}

export function useResetDriverPassword() {
  const qc = useQueryClient();
  return useMutation({
    // Тайната (временна парола, парола, TOTP) не остава в кеша на заявките.
    gcTime: 0,
    mutationFn: (id: string) => api('POST', `/drivers/${id}/password-reset`, AccountAnswer),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.drivers }),
  });
}

export function useDeactivateDriver() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('POST', `/drivers/${id}/deactivate`, OkAnswer),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.drivers }),
  });
}

export const useActivationCode = () =>
  useMutation({
    mutationFn: (id: string) => api('POST', `/drivers/${id}/activation-code`, ActivationCode),
  });

export function useSaveFleet(kind: FleetKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      id,
      ...body
    }: {
      id?: string;
      plate: string;
      description: string | null;
      /** Само за камионите; ремаркетата нямат полето (сървърът го отказва). */
      massKg?: number | null;
      euroClass?: EuroClass | null;
    }) =>
      id
        ? api('PATCH', `/${kind}/${id}`, VehicleSaved, body)
        : api('POST', `/${kind}`, VehicleSaved, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.fleet(kind) }),
  });
}

export function useSaveCustomer() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      id?: string;
      name: string;
      vatNumber: string | null;
      email: string | null;
      phone: string | null;
      address: string | null;
      podEmail: boolean;
      taxCode: string | null;
      sdiCode: string | null;
      pec: string | null;
      postalCode: string | null;
      city: string | null;
      province: string | null;
      country: string;
    }) => {
      const { id, ...body } = v;
      return id
        ? api('PATCH', `/customers/${id}`, CustomerSaved, body)
        : api('POST', '/customers', CustomerSaved, body);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.customers }),
  });
}

/** POD по имейл до клиента — отново, от офиса (SPEC инв. 56); самото писмо го праща сървърът. */
export function useSendPod(tripId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (stopId: string) => api('POST', `/stops/${stopId}/pod-email`, OkAnswer),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.trip(tripId) }),
  });
}

export const useTrackingLink = () =>
  useMutation({
    mutationFn: (tripId: string) => api('POST', `/trips/${tripId}/tracking-link`, TrackingLink),
  });

export const useChangePassword = () =>
  useMutation({
    // Тайната (временна парола, парола, TOTP) не остава в кеша на заявките.
    gcTime: 0,
    mutationFn: (v: { currentPassword: string; newPassword: string }) =>
      api('POST', '/auth/password', OkAnswer, v),
  });
