import { z } from 'zod';

/**
 * Клиентът на Revolut Merchant API (SPEC инв. 66; справката на `revolut-payment`, версия 2026-09-22): поръчка с
 * hosted checkout (данните на картата не минават през нас), четене на поръчката (кое е вярно решава тя, не
 * известието), търсене по нашия reference (при таймаут на създаването — поръчката няма Idempotency-Key),
 * webhook-ът и спорът. Ключът е само в заглавието; грешката носи само кода.
 */

export const REVOLUT_API_VERSION = '2026-09-22';

/** Страницата за плащане е само на Revolut. */
export const CHECKOUT_ORIGINS = [
  'https://checkout.revolut.com',
  'https://sandbox-checkout.revolut.com',
];

export interface RevolutClient {
  base: string;
  key: string;
  timeoutMs?: number;
}

export class RevolutError extends Error {
  constructor(readonly status: number | 'network' | 'response') {
    super(`revolut: ${status}`);
  }
}

const STATES = ['pending', 'processing', 'authorised', 'completed', 'cancelled', 'failed'] as const;

const Order = z.object({
  id: z.string().min(1).max(100),
  state: z.enum(STATES),
  amount: z.number().int().nonnegative(),
  currency: z.string().length(3),
  checkout_url: z.url().optional(),
  merchant_order_data: z.object({ reference: z.string().max(100).optional() }).optional(),
});
export type RevolutOrder = z.infer<typeof Order>;

const ID = /^[A-Za-z0-9_-]{1,100}$/;

async function request(
  c: RevolutClient,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<unknown> {
  const timeoutMs = c.timeoutMs ?? 15_000;
  let res: Response;
  try {
    res = await fetch(`${c.base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${c.key}`,
        'Revolut-Api-Version': REVOLUT_API_VERSION,
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch {
    throw new RevolutError('network');
  }
  if (!res.ok) throw new RevolutError(res.status);
  if (res.status === 204) return null;
  try {
    return (await res.json()) as unknown;
  } catch {
    throw new RevolutError('response');
  }
}

function read<T>(schema: z.ZodType<T>, raw: unknown): T {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw new RevolutError('response');
  return parsed.data;
}

/** Нова поръчка за `amount` евроцента; изтича след час — старият линк не плаща стария план. */
export async function createOrder(
  c: RevolutClient,
  o: { amount: number; description: string; reference: string; redirectUrl: string },
): Promise<RevolutOrder> {
  const order = read(
    Order,
    await request(c, 'POST', '/api/orders', {
      amount: o.amount,
      currency: 'EUR',
      description: o.description,
      merchant_order_data: { reference: o.reference },
      redirect_url: o.redirectUrl,
      expire_pending_after: 'PT1H',
    }),
  );
  if (order.amount !== o.amount || order.currency !== 'EUR') throw new RevolutError('response');
  return order;
}

export function getOrder(c: RevolutClient, id: string): Promise<RevolutOrder> {
  if (!ID.test(id)) return Promise.reject(new RevolutError('response'));
  return request(c, 'GET', `/api/orders/${encodeURIComponent(id)}`).then((r) => read(Order, r));
}

/** Списъкът носи съкратени поръчки — нужни са само id и reference; пълната се чете отделно. */
const Brief = z.object({
  id: z.string().min(1).max(100),
  merchant_order_data: z.object({ reference: z.string().max(100).optional() }).optional(),
});
const OrderList = z.union([z.object({ orders: z.array(Brief) }), z.array(Brief)]);

/** Поръчката с нашия reference — при таймаут на създаването, преди нов опит. */
export async function findOrderByReference(
  c: RevolutClient,
  reference: string,
): Promise<RevolutOrder | null> {
  const q = new URLSearchParams({ merchant_order_data_reference: reference, limit: '10' });
  const list = read(OrderList, await request(c, 'GET', `/api/orders?${q.toString()}`));
  const orders = Array.isArray(list) ? list : list.orders;
  const hit = orders.find((o) => o.merchant_order_data?.reference === reference);
  return hit ? getOrder(c, hit.id) : null;
}

const Webhook = z.object({
  id: z.string().min(1).max(100),
  signing_secret: z.string().min(8).max(200),
});

export const ORDER_EVENTS = [
  'ORDER_COMPLETED',
  'ORDER_AUTHORISED',
  'ORDER_CANCELLED',
  'ORDER_FAILED',
  'ORDER_PAYMENT_DECLINED',
  'ORDER_PAYMENT_FAILED',
] as const;
export const DISPUTE_EVENTS = [
  'DISPUTE_ACTION_REQUIRED',
  'DISPUTE_UNDER_REVIEW',
  'DISPUTE_WON',
  'DISPUTE_LOST',
] as const;

const WebhookList = z.array(
  z.object({ id: z.string().min(1).max(100), url: z.string().max(2000) }),
);

/**
 * Webhook-ите на акаунта — и проверка на ключа: списъкът иска ключ с права (и версия ≥ 2024-09-01). Тайната
 * (`signing_secret`) оттук не се чете.
 */
export async function listWebhooks(c: RevolutClient): Promise<{ id: string; url: string }[]> {
  return read(WebhookList, await request(c, 'GET', '/api/webhooks'));
}

/**
 * Нов webhook за поръчките и споровете. Споровете са само в Production — ако Revolut откаже събитията им
 * (400/422, напр. в Sandbox), webhook-ът се регистрира само за поръчките и това се казва (`disputes: false`).
 */
export async function registerWebhook(
  c: RevolutClient,
  url: string,
): Promise<{ id: string; secret: string; disputes: boolean }> {
  try {
    const w = read(
      Webhook,
      await request(c, 'POST', '/api/webhooks', {
        url,
        events: [...ORDER_EVENTS, ...DISPUTE_EVENTS],
      }),
    );
    return { id: w.id, secret: w.signing_secret, disputes: true };
  } catch (e) {
    if (!(e instanceof RevolutError && (e.status === 400 || e.status === 422))) throw e;
  }
  const w = read(
    Webhook,
    await request(c, 'POST', '/api/webhooks', { url, events: [...ORDER_EVENTS] }),
  );
  return { id: w.id, secret: w.signing_secret, disputes: false };
}

export async function deleteWebhook(c: RevolutClient, id: string): Promise<void> {
  if (!ID.test(id)) return;
  await request(c, 'DELETE', `/api/webhooks/${encodeURIComponent(id)}`);
}

/** Спорът (само в Production). Имената на полетата извън `id` и `state` са за проверка с истински спор. */
const DisputeAnswer = z
  .object({
    id: z.string().min(1).max(100),
    state: z.string().min(1).max(40),
    reason: z.string().max(100).optional(),
    amount: z.number().int().nonnegative().optional(),
    order_id: z.string().max(100).optional(),
    due_at: z.string().max(40).optional(),
  })
  .passthrough();
export type RevolutDispute = z.infer<typeof DisputeAnswer>;

export function getDispute(c: RevolutClient, id: string): Promise<RevolutDispute> {
  if (!ID.test(id)) return Promise.reject(new RevolutError('response'));
  return request(c, 'GET', `/api/disputes/${encodeURIComponent(id)}`).then((r) =>
    read(DisputeAnswer, r),
  );
}
