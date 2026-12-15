import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api } from './client';

/**
 * „Integrazioni“ (SPEC инв. 104–105): ключовете на публичното API и адресите за уебхуци. Тайните (токенът на
 * ключа, тайната за подписа) идват само в отговора на създаването или на новата тайна и не се пазят в кеша:
 * `gcTime: 0` и `reset()`, щом тайната е предадена на диалога „само веднъж“.
 */

export const API_SCOPES = ['trips:read', 'orders:write', 'pod:read'] as const;
export type ApiScope = (typeof API_SCOPES)[number];
export const WEBHOOK_EVENTS = [
  'trip.created',
  'trip.status_changed',
  'stop.status_changed',
  'stop.delayed',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const DELIVERY_STATES = ['PENDING', 'DELIVERED', 'FAILED', 'CANCELLED'] as const;

/** Ключ или адрес за един клиент: вижда само каквото вижда порталът му; `null` — цялата фирма. */
const ScopeCustomer = z.object({ id: z.string(), name: z.string() }).nullable();

const ApiKey = z.object({
  id: z.string(),
  name: z.string(),
  scopes: z.array(z.enum(API_SCOPES)),
  prefix: z.string(),
  createdAt: z.string(),
  lastUsedAt: z.string().nullable(),
  expiresAt: z.string().nullable(),
  revokedAt: z.string().nullable(),
  customer: ScopeCustomer,
});
export type ApiKey = z.infer<typeof ApiKey>;

const Webhook = z.object({
  id: z.string(),
  url: z.string(),
  events: z.array(z.enum(WEBHOOK_EVENTS)),
  active: z.boolean(),
  disabledAt: z.string().nullable(),
  disabledReason: z.enum(['MANUAL', 'FAILURES']).nullable(),
  failureCount: z.number(),
  createdAt: z.string(),
  customer: ScopeCustomer,
});
export type Webhook = z.infer<typeof Webhook>;

const Delivery = z.object({
  id: z.string(),
  eventType: z.string(),
  status: z.enum(DELIVERY_STATES),
  attempts: z.number(),
  nextAttemptAt: z.string(),
  lastStatus: z.number().nullable(),
  lastError: z.string().nullable(),
  deliveredAt: z.string().nullable(),
  createdAt: z.string(),
});
export type Delivery = z.infer<typeof Delivery>;

export type Reauth = { password: string; totpCode?: string };

const keys = {
  apiKeys: ['api-keys'] as const,
  webhooks: ['webhooks'] as const,
  deliveries: (id: string) => ['webhooks', id, 'deliveries'] as const,
};

export const useApiKeys = (enabled = true) =>
  useQuery({
    queryKey: keys.apiKeys,
    enabled,
    queryFn: async () => (await api('GET', '/api-keys', z.object({ keys: z.array(ApiKey) }))).keys,
  });

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    // Токенът, паролата и TOTP не остават в кеша на заявките.
    gcTime: 0,
    mutationFn: (
      v: { name: string; scopes: ApiScope[]; expiresAt?: string; customerId?: string } & Reauth,
    ) => api('POST', '/api-keys', z.object({ key: ApiKey, token: z.string() }), v),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.apiKeys }),
  });
}

export function useRevokeApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api('POST', `/api-keys/${id}/revoke`, z.unknown(), {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.apiKeys }),
  });
}

export const useWebhooks = (enabled = true) =>
  useQuery({
    queryKey: keys.webhooks,
    enabled,
    queryFn: async () =>
      (await api('GET', '/webhooks', z.object({ webhooks: z.array(Webhook) }))).webhooks,
  });

function useWebhookMutation<V, T>(fn: (v: V) => Promise<T>) {
  const qc = useQueryClient();
  return useMutation({
    // Тайната за подписа, паролата и TOTP не остават в кеша на заявките.
    gcTime: 0,
    mutationFn: fn,
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.webhooks }),
  });
}

export const useCreateWebhook = () =>
  useWebhookMutation((v: { url: string; events: WebhookEvent[]; customerId?: string } & Reauth) =>
    api('POST', '/webhooks', z.object({ webhook: Webhook, secret: z.string() }), v),
  );

export const useUpdateWebhook = () =>
  useWebhookMutation(
    ({
      id,
      ...body
    }: { id: string; url?: string; events?: WebhookEvent[]; active?: boolean } & Partial<Reauth>) =>
      api('PATCH', `/webhooks/${id}`, z.object({ webhook: Webhook }), body),
  );

export const useRotateWebhook = () =>
  useWebhookMutation(({ id, ...auth }: { id: string } & Reauth) =>
    api('POST', `/webhooks/${id}/rotate`, z.object({ secret: z.string() }), auth),
  );

export const useDeleteWebhook = () =>
  useWebhookMutation((id: string) => api('DELETE', `/webhooks/${id}`, z.null()));

export const useDeliveries = (id: string | null) =>
  useQuery({
    queryKey: keys.deliveries(id ?? ''),
    enabled: id !== null,
    queryFn: async () =>
      (
        await api(
          'GET',
          `/webhooks/${id ?? ''}/deliveries`,
          z.object({ deliveries: z.array(Delivery) }),
        )
      ).deliveries,
  });

export function useTestWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      api('POST', `/webhooks/${id}/test`, z.object({ deliveryId: z.string() }), {}),
    onSuccess: (_d, id) => qc.invalidateQueries({ queryKey: keys.deliveries(id) }),
  });
}

export function useRetryDelivery(endpointId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (deliveryId: string) =>
      api('POST', `/webhooks/${endpointId}/deliveries/${deliveryId}/retry`, z.unknown(), {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: keys.deliveries(endpointId) }),
  });
}
