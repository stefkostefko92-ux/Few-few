import { promises as dns, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { isPublicAddress, type WebhookErrorKind } from '../domain/webhook.js';

/**
 * Пращането на един уебхук (SPEC инв. 105). DNS отговорите се проверяват при всяко пращане и връзката е към
 * проверения адрес — без втори DNS (DNS rebinding). Пренасочване не се следва; от отговора се четат най-много
 * 64 KB и се изхвърлят. Грешката излиза само като вид.
 */

export class WebhookSendError extends Error {
  constructor(readonly kind: WebhookErrorKind) {
    super(kind);
    this.name = 'WebhookSendError';
  }
}

export interface WebhookRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
  timeoutMs: number;
}

/** Статусът на отговора; мрежова грешка → `WebhookSendError`. Тестовете подават свой. */
export type WebhookTransport = (r: WebhookRequest) => Promise<{ status: number }>;

type Resolve = (hostname: string) => Promise<LookupAddress[]>;
const systemResolve: Resolve = (hostname) => dns.lookup(hostname, { all: true, verbatim: true });

const MAX_READ = 64 * 1024;

/** `lookup` за `https.request`: всички отговори трябва да са публични; връзката е към първия проверен. */
export function safeLookup(resolve: Resolve = systemResolve): LookupFunction {
  return (hostname, options, callback) => {
    resolve(hostname).then(
      (addrs) => {
        if (!addrs.length || !addrs.every((a) => isPublicAddress(a.address))) {
          callback(new WebhookSendError('BLOCKED_ADDRESS'), '');
          return;
        }
        const first = addrs[0] as LookupAddress;
        if (options.all) callback(null, addrs);
        else callback(null, first.address, first.family);
      },
      () => callback(new WebhookSendError('DNS'), ''),
    );
  };
}

const TLS = /CERT|TLS|SSL|ALTNAME|HOSTNAME/;

function kindOf(e: unknown): WebhookErrorKind {
  if (e instanceof WebhookSendError) return e.kind;
  const err = e as { code?: unknown; name?: unknown };
  const code = typeof err?.code === 'string' ? err.code : '';
  if (err?.name === 'AbortError' || code === 'ABORT_ERR' || code === 'ETIMEDOUT') return 'TIMEOUT';
  if (TLS.test(code)) return 'TLS';
  return 'CONNECTION';
}

export function sendWebhook(
  r: WebhookRequest,
  resolve: Resolve = systemResolve,
): Promise<{ status: number }> {
  let url: URL;
  try {
    url = new URL(r.url);
  } catch {
    return Promise.reject(new WebhookSendError('BLOCKED_ADDRESS'));
  }
  const host = url.hostname.replace(/^\[|\]$/g, '');
  // IP литерал не минава през lookup — проверява се тук, преди връзката.
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    (isIP(host) && !isPublicAddress(host))
  ) {
    return Promise.reject(new WebhookSendError('BLOCKED_ADDRESS'));
  }
  return new Promise((resolveSend, reject) => {
    let settled = false;
    const settle = (e: unknown, status?: number): void => {
      if (settled) return;
      settled = true;
      if (status !== undefined) resolveSend({ status });
      else reject(new WebhookSendError(kindOf(e)));
    };
    const req = request(
      url,
      {
        method: 'POST',
        headers: { ...r.headers, 'content-length': String(Buffer.byteLength(r.body)) },
        lookup: safeLookup(resolve),
        // Без общ пул: всяко пращане минава през своя проверка на DNS.
        agent: false,
        timeout: r.timeoutMs,
        signal: AbortSignal.timeout(r.timeoutMs),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        let read = 0;
        res.on('data', (chunk: Buffer) => {
          read += chunk.length;
          if (read > MAX_READ) res.destroy();
        });
        res.on('end', () => settle(null, status));
        res.on('close', () => settle(null, status));
        res.on('error', () => settle(null, status));
      },
    );
    req.on('timeout', () => req.destroy(new WebhookSendError('TIMEOUT')));
    req.on('error', (e) => settle(e));
    req.end(r.body);
  });
}
