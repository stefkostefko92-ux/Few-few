import { randomUUID } from 'node:crypto';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { randomToken, sha256Hex } from '../../src/auth/crypto.js';
import { formatApiToken, type ApiScope } from '../../src/domain/api-key.js';
import { call, currentTotp, type Harness, type SeedUser } from './harness.js';

/** Общото за тестовете на публичното API и уебхуците (SPEC инв. 104–105). */

/** Модулът `API` направо в базата — включването с повторен вход се проверява в modules.test.ts. */
export async function enableApi(h: Harness, companyId: string, userId: string): Promise<void> {
  await h.db.moduleConsent.upsert({
    where: { companyId_module: { companyId, module: 'API' } },
    create: {
      companyId,
      module: 'API',
      contractVersion: CONTRACT_VERSION,
      enabledAt: new Date(),
      enabledById: userId,
    },
    update: {},
  });
}

export const disableApi = (h: Harness, companyId: string) =>
  h.db.moduleConsent.deleteMany({ where: { companyId, module: 'API' } });

/** Кодът от TOTP се изразходва при всеки повторен вход; тестът не чака нов 30-секунден прозорец. */
export const reauth = async (h: Harness, u: SeedUser) => {
  await h.db.user.update({ where: { id: u.id }, data: { totpLastStep: null } });
  return { password: u.password, totpCode: currentTotp(u) };
};

/** Ключ през офиса (с повторен вход): токенът е само в този отговор. */
export async function createKey(
  h: Harness,
  cookie: string,
  u: SeedUser,
  scopes: ApiScope[],
  extra: { name?: string; expiresAt?: string } = {},
): Promise<{ id: string; token: string }> {
  const r = await call(h, 'POST', '/api/v1/api-keys', {
    cookie,
    body: { name: extra.name ?? 'ERP', scopes, ...extra, ...(await reauth(h, u)) },
  });
  if (r.status !== 201) throw new Error(`ключ: ${r.status} ${JSON.stringify(r.json)}`);
  const key = r.json.key as { id: string };
  return { id: key.id, token: String(r.json.token) };
}

/** Ключ направо в базата — за случаите (изтекъл, чужд), които през офиса не стават. */
export async function insertKey(
  h: Harness,
  companyId: string,
  scopes: ApiScope[],
  over: { expiresAt?: Date | null; revokedAt?: Date | null; customerId?: string } = {},
): Promise<{ id: string; token: string }> {
  const id = randomUUID();
  const secret = randomToken(32);
  await h.db.apiKey.create({
    data: {
      id,
      companyId,
      name: 'test',
      scopes,
      secretHash: sha256Hex(secret),
      expiresAt: over.expiresAt ?? null,
      revokedAt: over.revokedAt ?? null,
      customerId: over.customerId ?? null,
    },
  });
  return { id, token: formatApiToken(id, secret) };
}

export const api = (h: Harness, method: string, path: string, token?: string, body?: unknown) =>
  call(h, method, `/api/public/v1${path}`, { bearer: token, body, origin: null });

export async function customerOf(h: Harness, companyId: string, name = 'Cliente Srl') {
  return h.db.customer.create({ data: { companyId, name, vatNumber: 'IT01234567890' } });
}

/** Тяло на поръчка, както го праща ERP-то на клиента (инв. 84 + externalId). */
export const orderBody = (customerId: string, externalId?: string) => ({
  customerId,
  reference: 'PO-778',
  loadDate: '2026-12-10',
  ...(externalId ? { externalId } : {}),
  stops: [
    { kind: 'PICKUP', name: 'Magazzino', address: 'Via Emilia 1', city: 'Modena' },
    { kind: 'DELIVERY', name: 'Negozio', address: 'Via Roma 2', city: 'Bologna' },
  ],
});
