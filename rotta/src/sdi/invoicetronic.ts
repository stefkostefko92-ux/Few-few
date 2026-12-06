import { z } from 'zod';
import { MAX_REMOTE_ID } from '../domain/sdi.js';

/**
 * Клиентът на Invoicetronic (SPEC инв. 106; OpenAPI 1.20.9, прочетено 06.12.2026). Само изброените операции —
 * ключът на фирмата не стига до нищо друго: проверка, изпращане, резултатът, търсене по името на файла, списъкът
 * на получените и един получен файл. Basic с ключа като потребител и празна парола; само HTTPS адресът от
 * настройката, без пренасочване, 15 s, таван на отговора. Грешката носи само вида — никога ключа или тялото.
 */

export const INVOICETRONIC_URL = 'https://api.invoicetronic.com/v1';

export interface SdiClient {
  base: string;
  key: string;
  timeoutMs?: number;
}

export class SdiNetworkError extends Error {
  constructor() {
    super('invoicetronic: network');
  }
}

export class SdiResponseError extends Error {
  constructor(readonly status: number) {
    super(`invoicetronic: ${status}`);
  }
}

const MB = 1024 * 1024;
/** Файлът към SdI е до 5 MB; в Base64 — около 6,7 MB. */
const FILE_CAP = 8 * MB;

const authOf = (key: string) => `Basic ${Buffer.from(`${key}:`).toString('base64')}`;

async function readCapped(res: Response, cap: number): Promise<string | null> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > cap) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

interface Raw {
  status: number;
  body: unknown;
}

async function request(
  c: SdiClient,
  method: 'GET' | 'POST',
  path: string,
  o: { query?: Record<string, string>; json?: unknown; idem?: string; cap?: number } = {},
): Promise<Raw> {
  const q = o.query ? `?${new URLSearchParams(o.query).toString()}` : '';
  let res: Response;
  try {
    res = await fetch(`${c.base}${path}${q}`, {
      method,
      headers: {
        Authorization: authOf(c.key),
        Accept: 'application/json',
        ...(o.json === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(o.idem ? { 'Idempotency-Key': o.idem } : {}),
      },
      ...(o.json === undefined ? {} : { body: JSON.stringify(o.json) }),
      redirect: 'error',
      signal: AbortSignal.timeout(c.timeoutMs ?? 15_000),
    });
  } catch {
    throw new SdiNetworkError();
  }
  let text: string | null;
  try {
    text = await readCapped(res, o.cap ?? MB);
  } catch {
    throw new SdiNetworkError();
  }
  if (text === null) return { status: res.status, body: null };
  let body: unknown = null;
  try {
    body = text ? (JSON.parse(text) as unknown) : null;
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

function read<T>(schema: z.ZodType<T>, r: Raw): T {
  if (r.status < 200 || r.status > 299) throw new SdiResponseError(r.status);
  const parsed = schema.safeParse(r.body);
  if (!parsed.success) throw new SdiResponseError(r.status);
  return parsed.data;
}

const id = z.number().int().positive().max(MAX_REMOTE_ID);
const text = (max: number) =>
  z
    .string()
    .nullish()
    .transform((v) => (v ? v.slice(0, max) : null));

/** Проверката на ключа: валиден, отказан (401/403) или няма отговор. */
export async function checkKey(c: SdiClient): Promise<'ok' | 'invalid' | 'unreachable'> {
  try {
    const r = await request(c, 'GET', '/status');
    if (r.status === 200) return 'ok';
    if (r.status === 401 || r.status === 403) return 'invalid';
    return 'unreachable';
  } catch {
    return 'unreachable';
  }
}

/**
 * Изпращането на файла такъв, какъвто е (`file_name` е зададен — Invoicetronic не го подменя). Проверката
 * преди SdI е включена, подписът — не. Връща суровия код и тялото: решава `classifySend`.
 */
export async function sendInvoice(
  c: SdiClient,
  s: { idempotencyKey: string; fileName: string; xml: string },
): Promise<Raw | 'network'> {
  try {
    return await request(c, 'POST', '/send', {
      query: { validate: 'true', signature: 'None' },
      json: { file_name: s.fileName, payload: s.xml, encoding: 'Xml' },
      idem: s.idempotencyKey,
    });
  } catch {
    return 'network';
  }
}

const Send = z.object({
  id,
  identifier: text(50),
  latest_state: text(40),
  last_update: text(40),
});
export type SendState = z.infer<typeof Send>;

export async function getSend(c: SdiClient, remoteId: number): Promise<SendState> {
  return read(Send, await request(c, 'GET', `/send/${remoteId}`));
}

/** Изпратеното с това име — след изчерпаните повтори (идемпотентността е 24 h). */
export async function findSendByFileName(
  c: SdiClient,
  fileName: string,
): Promise<SendState | null> {
  const list = read(
    z.array(Send.extend({ file_name: text(100) })),
    await request(c, 'GET', '/send', { query: { file_name: fileName, page_size: '10' } }),
  );
  return list.find((s) => s.file_name === fileName) ?? null;
}

const Update = z.object({ state: text(40), errors: z.unknown().optional() });

/** Грешките на SdI при отказ — от историята на изпращането (`/update`). */
export async function listUpdates(
  c: SdiClient,
  remoteId: number,
): Promise<{ state: string | null; errors: unknown }[]> {
  const list = read(
    z.array(Update),
    await request(c, 'GET', '/update', {
      query: { send_id: String(remoteId), page_size: '50', sort: '-last_update' },
    }),
  );
  return list.map((u) => ({ state: u.state, errors: u.errors ?? null }));
}

const Doc = z.object({ number: text(60), date: text(40) });

const Received = z.object({
  id,
  committente: text(40),
  prestatore: text(40),
  nome_prestatore: text(200),
  identifier: text(50),
  file_name: text(100),
  date_sent: text(40),
  last_update: text(40),
  documents: z.array(Doc).max(1000).nullish(),
});
export type ReceivedItem = z.infer<typeof Received>;

export const RECEIVE_PAGE_SIZE = 100;

/** Една страница от списъка на получените, без съдържанието, филтрирана по ДДС номера на фирмата. */
export async function listReceived(
  c: SdiClient,
  q: { committente: string; from: Date; page: number },
): Promise<ReceivedItem[]> {
  return read(
    z.array(Received),
    await request(c, 'GET', '/receive', {
      query: {
        committente: q.committente,
        last_update_from: q.from.toISOString(),
        page: String(q.page),
        page_size: String(RECEIVE_PAGE_SIZE),
        sort: 'last_update',
      },
    }),
  );
}

const ReceivedFile = Received.extend({
  encoding: z.enum(['Xml', 'Base64']),
  payload: z.string().min(1),
});

/** Един получен файл със съдържанието (първото сваляне е операция по плана на фирмата). */
export async function getReceived(
  c: SdiClient,
  remoteId: number,
): Promise<z.infer<typeof ReceivedFile>> {
  return read(
    ReceivedFile,
    await request(c, 'GET', `/receive/${remoteId}`, {
      query: { include_payload: 'true' },
      cap: FILE_CAP,
    }),
  );
}
