import { createHmac } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

/** A fake Revolut Merchant API and a fake VIES for the billing tests (SPEC inv. 66). */

export interface FakeOrder {
  id: string;
  state: string;
  amount: number;
  currency: string;
  checkout_url: string;
  merchant_order_data: { reference: string };
}

export interface FakeRevolut {
  url: string;
  orders: Map<string, FakeOrder>;
  webhooks: Map<string, { url: string; events: string[]; signing_secret: string }>;
  disputes: Map<string, Record<string, unknown>>;
  seen: { method: string; path: string; auth: string; version: string; body: unknown }[];
  /** The next order creation answers late (the caller times out) but the order exists. */
  timeoutNextCreate: boolean;
  /** Like Sandbox may: a webhook that asks for DISPUTE_* events gets 422. */
  rejectDisputes: boolean;
  close: () => Promise<void>;
}

const json = (res: import('node:http').ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
};

export async function fakeRevolut(validKey: string): Promise<FakeRevolut> {
  const fake: Omit<FakeRevolut, 'url' | 'close'> = {
    orders: new Map(),
    webhooks: new Map(),
    disputes: new Map(),
    seen: [],
    timeoutNextCreate: false,
    rejectDisputes: false,
  };
  let n = 0;
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString('utf8')));
    req.on('end', () => {
      const u = new URL(req.url ?? '/', 'http://x');
      const body: unknown = raw ? JSON.parse(raw) : undefined;
      fake.seen.push({
        method: req.method ?? '',
        path: u.pathname + u.search,
        auth: String(req.headers.authorization ?? ''),
        version: String(req.headers['revolut-api-version'] ?? ''),
        body,
      });
      if (req.headers.authorization !== `Bearer ${validKey}`)
        return json(res, 401, { code: 'unauthorized' });
      const m = (re: RegExp) => re.exec(u.pathname);
      if (req.method === 'POST' && u.pathname === '/api/orders') {
        const b = body as {
          amount: number;
          currency: string;
          merchant_order_data: { reference: string };
        };
        const id = `ord-${++n}`;
        const order: FakeOrder = {
          id,
          state: 'pending',
          amount: b.amount,
          currency: b.currency,
          checkout_url: `https://sandbox-checkout.revolut.com/payment-link/${id}`,
          merchant_order_data: { reference: b.merchant_order_data.reference },
        };
        fake.orders.set(id, order);
        if (fake.timeoutNextCreate) {
          fake.timeoutNextCreate = false;
          return void setTimeout(() => json(res, 201, order), 3_000);
        }
        return json(res, 201, order);
      }
      if (req.method === 'GET' && u.pathname === '/api/orders') {
        const ref = u.searchParams.get('merchant_order_data_reference');
        // Order list (merchant.yaml 2026-09-22): `{ orders: [...] }`, filtered by our reference.
        return json(res, 200, {
          orders: [...fake.orders.values()].filter(
            (o) => !ref || o.merchant_order_data.reference === ref,
          ),
        });
      }
      const order = m(/^\/api\/orders\/([^/]+)$/);
      if (req.method === 'GET' && order) {
        const o = fake.orders.get(order[1]!);
        return o ? json(res, 200, o) : json(res, 404, { code: 'not_found' });
      }
      if (req.method === 'POST' && u.pathname === '/api/webhooks') {
        const b = body as { url: string; events: string[] };
        if (fake.rejectDisputes && b.events.some((e) => e.startsWith('DISPUTE_'))) {
          return json(res, 422, { code: 'invalid_events' });
        }
        const id = `wh-${++n}`;
        const hook = {
          url: b.url,
          events: b.events,
          signing_secret: `wsk_secret_${id}_0123456789`,
        };
        fake.webhooks.set(id, hook);
        return json(res, 201, { id, ...hook });
      }
      if (req.method === 'GET' && u.pathname === '/api/webhooks') {
        return json(
          res,
          200,
          [...fake.webhooks.entries()].map(([id, w]) => ({ id, url: w.url, events: w.events })),
        );
      }
      const hook = m(/^\/api\/webhooks\/([^/]+)$/);
      if (req.method === 'DELETE' && hook) {
        fake.webhooks.delete(hook[1]!);
        res.writeHead(204);
        return res.end();
      }
      const dispute = m(/^\/api\/disputes\/([^/]+)$/);
      if (req.method === 'GET' && dispute) {
        const d = fake.disputes.get(dispute[1]!);
        return d ? json(res, 200, d) : json(res, 404, { code: 'not_found' });
      }
      return json(res, 404, { code: 'not_found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  // The same object the server reads: a flag set by the test reaches the next request.
  return Object.assign(fake, {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  });
}

/** Valid: IT01234567890 and BG208725180 (with name and address). Down: any number starting 000. Else invalid. */
export async function fakeVies(): Promise<{
  url: string;
  asked: string[];
  close: () => Promise<void>;
}> {
  const asked: string[] = [];
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (c: Buffer) => (raw += c.toString('utf8')));
    req.on('end', () => {
      const b = JSON.parse(raw || '{}') as { countryCode: string; vatNumber: string };
      asked.push(`${b.countryCode}${b.vatNumber}`);
      if (b.vatNumber.startsWith('000')) {
        return json(res, 200, {
          actionSucceed: false,
          errorWrappers: [{ error: 'MS_UNAVAILABLE' }],
        });
      }
      const valid =
        (b.countryCode === 'IT' && b.vatNumber === '01234567890') ||
        (b.countryCode === 'BG' && b.vatNumber === '208725180');
      return json(res, 200, {
        valid,
        requestDate: new Date().toISOString(),
        requestIdentifier: valid ? 'WAPIAAAAZ123' : undefined,
        name: valid ? 'AUTOTRASPORTI BIANCHI SRL' : '---',
        address: valid ? 'VIA EMILIA 10 40121 BOLOGNA BO' : '---',
      });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    asked,
    close: () => new Promise((r) => server.close(() => r())),
  };
}

/** What Revolut sends: `Revolut-Signature: v1=<hex>` over `v1.<timestamp>.<raw body>`. */
export function signWebhook(secret: string, body: string, at = Date.now()): Record<string, string> {
  const sig = createHmac('sha256', secret).update(`v1.${at}.${body}`).digest('hex');
  return { 'revolut-request-timestamp': String(at), 'revolut-signature': `v1=${sig}` };
}
