import type { Me } from '@/api/schemas';
import { ME } from './helpers';

/** Общото за уеб тестовете на „Integrazioni“ (SPEC инв. 104–105): ролите, модулът, ключ, адрес, сървърът. */

export const ADMIN = { ...ME, role: 'ADMIN' } as Me;
export const OWNER = { ...ME, role: 'OWNER' } as Me;
export const modules = (enabled: boolean) => ({
  contractVersion: '2026-12.6',
  modules: [
    {
      module: 'API',
      enabled,
      contractVersion: enabled ? '2026-12.6' : null,
      enabledAt: enabled ? '2026-12-06T09:00:00.000Z' : null,
    },
  ],
});
export const key = (o: object = {}) => ({
  id: 'k1',
  name: 'Gestionale magazzino',
  scopes: ['trips:read', 'pod:read'],
  prefix: 'rotta_0a1b2c3d',
  createdAt: '2026-12-01T08:00:00.000Z',
  lastUsedAt: null,
  expiresAt: null,
  revokedAt: null,
  createdById: 'u1',
  customer: null,
  ...o,
});
export const hook = (o: object = {}) => ({
  id: 'w1',
  url: 'https://erp.example.com/rotta?token=q-segreto',
  events: ['trip.created', 'stop.delayed'],
  active: true,
  disabledAt: null,
  disabledReason: null,
  failureCount: 0,
  createdAt: '2026-12-01T08:00:00.000Z',
  updatedAt: '2026-12-01T08:00:00.000Z',
  customer: null,
  ...o,
});
export const base = (enabled: boolean, keys: object[] = [], webhooks: object[] = []) => ({
  'GET /modules': () => ({ status: 200, json: modules(enabled) }),
  'GET /api-keys': () => ({ status: 200, json: { keys } }),
  'GET /webhooks': () => ({ status: 200, json: { webhooks } }),
});
