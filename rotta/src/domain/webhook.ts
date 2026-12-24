import { createHmac } from 'node:crypto';
import { isIPv4, isIPv6 } from 'node:net';

/**
 * Уебхуците (SPEC инв. 105): събитията, подписът, повторните опити и кой адрес е публичен. Чисти функции —
 * проверката на DNS отговорите при пращане (`webhooks/transport.ts`) ползва същото `isPublicAddress`.
 */

export const WEBHOOK_EVENTS = [
  'trip.created',
  'trip.status_changed',
  'stop.status_changed',
  'stop.delayed',
] as const;
export type WebhookEvent = (typeof WEBHOOK_EVENTS)[number];
export const isWebhookEvent = (s: string): s is WebhookEvent =>
  (WEBHOOK_EVENTS as readonly string[]).includes(s);

/**
 * Видовете грешка при пращане — тялото на отговора не се пази никога. `SECRET`: тайната за подписа не се
 * разшифрова (сменен ключ на сървъра) — брои се като неуспех; поправката е „Nuovo segreto“.
 */
export type WebhookErrorKind =
  'TIMEOUT' | 'DNS' | 'BLOCKED_ADDRESS' | 'TLS' | 'CONNECTION' | 'SECRET';

export const MAX_WEBHOOKS = 5;
export const MAX_URL_LENGTH = 500;
/** Поредни неуспешни доставки, след които адресът спира. */
export const MAX_FAILED_DELIVERIES = 5;

/** `t=<секунди>,v1=<hex HMAC-SHA256(тайна, "t.тяло")>` — както го проверява получателят. */
export function signatureHeader(secret: string, body: string, unixSeconds: number): string {
  const v1 = createHmac('sha256', secret).update(`${unixSeconds}.${body}`).digest('hex');
  return `t=${unixSeconds},v1=${v1}`;
}

export const MAX_DELIVERY_ATTEMPTS = 7;
const MIN = 60_000;
const BACKOFF = [1, 5, 30, 120, 480, 1440].map((m) => m * MIN);

/** Паузата след `attempts` неуспешни опита; null — опитите са свършили. */
export function retryDelayMs(attempts: number): number | null {
  if (attempts < 1 || attempts >= MAX_DELIVERY_ATTEMPTS) return null;
  return BACKOFF[attempts - 1] ?? null;
}

// Специалните мрежи на IPv4 (регистърът на IANA): нито една не е глобално достъпна.
const SPECIAL4: readonly [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
];

const v4Number = (ip: string): number =>
  ip.split('.').reduce((n, o) => ((n << 8) | Number(o)) >>> 0, 0);

const SPECIAL4_NUM = SPECIAL4.map(([base, bits]) => [v4Number(base), bits] as const);

function isPublic4(n: number): boolean {
  return !SPECIAL4_NUM.some(([base, bits]) => n >>> (32 - bits) === base >>> (32 - bits));
}

/** Осемте 16-битови групи на IPv6 адрес (с вграден IPv4 в края); null — не е IPv6. */
function groups6(raw: string): number[] | null {
  const ip = raw.split('%')[0] ?? '';
  if (!isIPv6(ip)) return null;
  let head = ip;
  const tail: number[] = [];
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(ip);
  if (dotted?.[1]) {
    const n = v4Number(dotted[1]);
    tail.push(n >>> 16, n & 0xffff);
    head = ip.slice(0, -dotted[1].length);
    if (head.endsWith(':') && !head.endsWith('::')) head = head.slice(0, -1);
  }
  const hex = (part: string) => (part ? part.split(':').map((g) => parseInt(g, 16)) : []);
  const [left, right] = head.includes('::') ? head.split('::') : [head, undefined];
  const l = hex(left ?? '');
  const r = right === undefined ? [] : hex(right);
  const fill = right === undefined ? 0 : 8 - l.length - r.length - tail.length;
  return [...l, ...Array<number>(fill).fill(0), ...r, ...tail];
}

/**
 * Глобален (публичен) адрес. IPv4 — извън специалните мрежи; IPv6 — само 2000::/3 без документацията, 6to4,
 * Teredo и блока на IETF (2001::/23); IPv4 в IPv6 (::ffff:0:0/96) се проверява като IPv4. Всичко друго — не.
 */
export function isPublicAddress(ip: string): boolean {
  if (isIPv4(ip)) return isPublic4(v4Number(ip));
  const g = groups6(ip);
  if (!g || g.length !== 8) return false;
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = g;
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0 && g5 === 0xffff) {
    return isPublic4(((g6 << 16) | g7) >>> 0);
  }
  if ((g0 & 0xe000) !== 0x2000) return false;
  if (g0 === 0x2001 && g1 < 0x200) return false; // 2001::/23 (Teredo, бенчмарк, ORCHID)
  if (g0 === 0x2001 && g1 === 0x0db8) return false; // документация
  if (g0 === 0x2002) return false; // 6to4 — вграден IPv4
  if (g0 === 0x3fff && g1 < 0x1000) return false; // 3fff::/20, документация (RFC 9637)
  return true;
}

// Имената без точка и вътрешните домейни не са адрес в интернет.
const INTERNAL_NAMES = /(^|\.)(localhost|local|internal|lan|localdomain|home\.arpa|intranet)$/;

export type WebhookUrlError =
  'URL_INVALID' | 'URL_TOO_LONG' | 'URL_HTTPS' | 'URL_CREDENTIALS' | 'URL_PRIVATE';

/** null — адресът става; иначе кодът на грешката. DNS се проверява чак при пращането. */
export function checkWebhookUrl(raw: string): WebhookUrlError | null {
  if (raw.length > MAX_URL_LENGTH) return 'URL_TOO_LONG';
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return 'URL_INVALID';
  }
  if (u.protocol !== 'https:') return 'URL_HTTPS';
  if (u.username || u.password) return 'URL_CREDENTIALS';
  const host = u.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();
  if (!host) return 'URL_INVALID';
  if (isIPv4(host) || isIPv6(host)) return isPublicAddress(host) ? null : 'URL_PRIVATE';
  if (!host.includes('.') || INTERNAL_NAMES.test(host)) return 'URL_PRIVATE';
  return null;
}
