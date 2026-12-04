import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, upload } from './client';
import {
  AccountAnswer,
  ActivationCode,
  AuditList,
  ChatList,
  ChatThread,
  Board,
  CustomerList,
  CustomerSaved,
  DriverCreated,
  DriverList,
  ExportStatus,
  Me,
  MemberList,
  ProfileAnswer,
  TrackingLink,
  TripDetail,
  TripList,
  VehicleList,
  VehicleSaved,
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
const OkAnswer = z.object({ ok: z.boolean() });
const TripAnswer = z.object({ trip: z.object({ id: z.string() }) });

export const useMe = () =>
  useQuery({ queryKey: keys.me, queryFn: () => api('GET', '/me', Me), retry: false });

export const useBoard = (date: string) =>
  useQuery({ queryKey: keys.board(date), queryFn: () => api('GET', `/board?date=${date}`, Board) });

export const useTrips = (from: string, to: string, enabled = true) =>
  useQuery({
    queryKey: keys.trips(from, to),
    queryFn: () => api('GET', `/trips?from=${from}&to=${to}`, TripList).then((r) => r.trips),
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
    queryFn: () => api('GET', '/members', MemberList).then((r) => r.members),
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

export interface StopInput {
  id?: string;
  seq: number;
  kind: 'PICKUP' | 'DELIVERY';
  customerId: string | null;
  name: string;
  address: string;
  city: string | null;
  postalCode: string | null;
  province: string | null;
  /** ISO 3166-1 alpha-2; влиза в адреса на CMR/eFTI. */
  country: string;
  requiredAt: string | null;
  windowFrom: string | null;
  windowTo: string | null;
  goodsDescription: string | null;
  packageCount: number | null;
  expectedCents: number | null;
  notes: string | null;
  consignorName: string | null;
  consignorAddress: string | null;
  consigneeName: string | null;
  packaging: string | null;
  marks: string | null;
  dangerousGoods: string | null;
  grossWeightGrams: number | null;
  /** SPEC инв. 86. */
  needs: string[];
  loadingDm: number | null;
}

export interface TripInput {
  date: string;
  startMinute: number | null;
  reference: string | null;
  driverId: string | null;
  vehicleId: string | null;
  trailerId: string | null;
  notes: string | null;
  customerId: string | null;
  priceCents: number | null;
}

/**
 * Курсът със спирките — винаги с една заявка и в една транзакция на сървъра (SPEC инв. 55): нов — POST, промяна
 * — PUT. Редът `seq` е позицията в целия списък, заедно с приключените спирки.
 */
export function useSaveTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      id?: string;
      trip: TripInput;
      stops: StopInput[];
      /** Commesse за новия курс — спирките им влизат след ръчните (SPEC инв. 84). */
      commessaIds?: string[];
    }): Promise<string> => {
      if (!v.id) {
        const created = await api('POST', '/trips', TripAnswer, {
          ...v.trip,
          stops: v.stops.map(({ id: _drop, ...s }) => s),
          ...(v.commessaIds?.length ? { commessaIds: v.commessaIds } : {}),
        });
        return created.trip.id;
      }
      await api('PUT', `/trips/${v.id}`, TripAnswer, { ...v.trip, stops: v.stops });
      return v.id;
    },
    onSuccess: (id) => {
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['trips'] });
      void qc.invalidateQueries({ queryKey: ['commesse'] });
      void qc.invalidateQueries({ queryKey: keys.trip(id) });
    },
  });
}

/** Планирането: курсът сменя шофьора, деня или часа (SPEC инв. 85). */
export function useMoveTrip() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: {
      id: string;
      date?: string;
      driverId?: string | null;
      vehicleId?: string | null;
      startMinute?: number | null;
      status?: string;
    }) => {
      const { id, ...patch } = v;
      return api('PATCH', `/trips/${id}`, TripAnswer, patch);
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['trips'] });
      void qc.invalidateQueries({ queryKey: ['board'] });
      void qc.invalidateQueries({ queryKey: ['trip'] });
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
    mutationFn: (v: { id?: string; plate: string; description: string | null }) =>
      v.id
        ? api('PATCH', `/${kind}/${v.id}`, VehicleSaved, {
            plate: v.plate,
            description: v.description,
          })
        : api('POST', `/${kind}`, VehicleSaved, { plate: v.plate, description: v.description }),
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

// ── Хората в офиса, правилата за GPS, износът ──

export function useMemberActions() {
  const qc = useQueryClient();
  const done = () => qc.invalidateQueries({ queryKey: keys.members });
  return {
    add: useMutation({
      mutationFn: (v: { email: string; name: string; role: string; password?: string }) =>
        api('POST', '/members', z.object({ id: z.string() }), v),
      onSuccess: done,
    }),
    role: useMutation({
      mutationFn: (v: { id: string; role: string }) =>
        api('PATCH', `/members/${v.id}`, OkAnswer, { role: v.role }),
      onSettled: done,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api('DELETE', `/members/${id}`, OkAnswer),
      onSuccess: done,
    }),
  };
}

export const useUploadLegalDoc = () =>
  useMutation({
    mutationFn: (file: Blob) =>
      upload('/compliance-profile/document', file, z.object({ id: z.string() })),
  });

export function useSaveProfile() {
  const qc = useQueryClient();
  return useMutation({
    // Тайната (временна парола, парола, TOTP) не остава в кеша на заявките.
    gcTime: 0,
    mutationFn: (body: Record<string, unknown>) =>
      api('PUT', '/compliance-profile', ProfileAnswer, body),
    // /me носи дали GPS е включен и кой вижда позициите (SPEC инв. 80).
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.profile }),
        qc.invalidateQueries({ queryKey: ['me'] }),
      ]),
  });
}

export const useStartExport = () =>
  useMutation({ mutationFn: () => api('POST', '/exports', ExportStatus) });

export const useExportStatus = (id: string | null) =>
  useQuery({
    queryKey: ['export', id],
    queryFn: () => api('GET', `/exports/${id}`, ExportStatus),
    enabled: id !== null,
    // Докато се подготвя — на 3 с; токенът за сваляне идва веднъж и се пази в кеша.
    refetchInterval: (q) =>
      q.state.data && ['QUEUED', 'RUNNING'].includes(q.state.data.status) ? 3000 : false,
    staleTime: Infinity,
    gcTime: 0,
  });

// ── Чатът (SPEC инв. 52) ──

export const useChats = (enabled = true) =>
  useQuery({
    queryKey: ['chats'],
    queryFn: () => api('GET', '/chats', ChatList).then((r) => r.chats),
    enabled,
  });

export const useChat = (driverId: string | null) =>
  useQuery({
    queryKey: ['chat', driverId],
    queryFn: () => api('GET', `/chats/${driverId}`, ChatThread).then((r) => r.messages),
    enabled: driverId !== null,
  });

export function useSendChat() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { driverId: string; body: string }) =>
      api('POST', `/chats/${v.driverId}`, z.object({ message: z.object({ id: z.string() }) }), {
        body: v.body,
      }),
    onSuccess: (_r, v) => {
      void qc.invalidateQueries({ queryKey: ['chat', v.driverId] });
      void qc.invalidateQueries({ queryKey: ['chats'] });
    },
  });
}
