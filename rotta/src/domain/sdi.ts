/**
 * SdI през Invoicetronic (SPEC инв. 106) — чистата логика: средата на ключа, състоянията на SdI, сроковете за нов
 * опит и за проверка на резултата, смяната само на ProgressivoInvio при нов опит и грешките без съдържание.
 * Справката: OpenAPI на Invoicetronic 1.20.9 и invoicetronic.com/en/docs/{trasmissione,polling} (06.12.2026).
 */

export type SdiMode = 'LIVE' | 'TEST';
export type SdiStatus =
  | 'QUEUED'
  | 'SENT'
  | 'DELIVERED'
  | 'NOT_DELIVERABLE'
  | 'REJECTED'
  | 'INVALID'
  | 'FAILED'
  | 'DUPLICATE';

/** Печатни ASCII знаци без интервал и без „:“ — ключът е потребителят в Basic. */
const KEY = /^ik_(live|test)_[\x21-\x39\x3b-\x7e]{16,248}$/;

export function sdiModeOf(key: string): SdiMode | null {
  const m = KEY.exec(key);
  if (!m) return null;
  return m[1] === 'live' ? 'LIVE' : 'TEST';
}

/** След тези — нов опит; при останалите опитът е в ход или фактурата е стигнала до SdI. */
export const RESENDABLE: ReadonlySet<SdiStatus> = new Set(['REJECTED', 'INVALID', 'FAILED']);

/** Докато има такъв опит, датата на изпращане идва от SdI — ръчната отметка е заключена (409 `SDI_MANAGED`). */
export const SDI_MANAGED: ReadonlySet<SdiStatus> = new Set([
  'QUEUED',
  'SENT',
  'DELIVERED',
  'NOT_DELIVERABLE',
]);

/**
 * Заключва ли опитът ръчната отметка: `SENT` със спряна проверка (ключ, 15 дни, няма го в Invoicetronic) — не:
 * човекът записва видяното в Invoicetronic (ревюто на Кодаджията, 06.12.2026).
 */
export const locksManualMark = (s: { status: SdiStatus; nextAttemptAt: Date | null }): boolean =>
  SDI_MANAGED.has(s.status) && (s.status !== 'SENT' || s.nextAttemptAt !== null);

/** `latest_state` на Invoicetronic. Състоянията само за ПА (FPR12 е между частни) не се тълкуват. */
export function statusOfState(
  state: string | null,
): 'SENT' | 'DELIVERED' | 'NOT_DELIVERABLE' | 'REJECTED' {
  if (state === 'Consegnato') return 'DELIVERED';
  if (state === 'ImpossibilitaDiRecapito') return 'NOT_DELIVERABLE';
  if (state === 'Scartato') return 'REJECTED';
  return 'SENT';
}

/**
 * Отказът по код: 00404 значи, че фактура със същия доставчик, година и номер вече е при SdI (по друг канал) —
 * тя е издадена и нов опит не се предлага (Specifiche tecniche SdI v1.10, Прил. 1, стр. 126). Иначе — `REJECTED`:
 * фактурата се смята за неиздадена (Provv. AdE 89757/2018, т. 2.4).
 */
export const rejectedStatus = (errors: readonly SdiError[]): 'REJECTED' | 'DUPLICATE' =>
  errors.some((e) => e.code === '00404') ? 'DUPLICATE' : 'REJECTED';

const MIN = 60_000;
const H = 60 * MIN;
const RETRY = [MIN, 5 * MIN, 30 * MIN, 2 * H, 6 * H];
/** Колко пъти тръгва файлът (`POST /send`); после — само търсене по името. */
export const SEND_TRIES = RETRY.length + 1;
const SEARCH_TRIES = 4;

/**
 * Нов опит след мрежа, 409, 429 или 5xx. `tries` е броят на неуспелите досега (≥ 1). Общо под 24 h — докато
 * Invoicetronic помни ключа за идемпотентност; после `null` (търсене по името на файла).
 */
export const sendRetryDelayMs = (tries: number): number | null => RETRY[tries - 1] ?? null;

/**
 * Търсенето по името след изчерпаните повтори пада временно: `tries` е броят с това търсене. До 4 търсения през
 * 6 h — файлът може да е стигнал; само отговор без съвпадение или изчерпаните търсения правят опита `FAILED`.
 */
export const searchRetryDelayMs = (tries: number): number | null =>
  tries < SEND_TRIES + SEARCH_TRIES ? 6 * H : null;

/** Колко да чака следващата проверка на резултата спрямо възрастта на изпращането; `null` — спира. */
export function nextCheckDelayMs(ageMs: number): number | null {
  if (ageMs < 2 * H) return 10 * MIN;
  if (ageMs < 48 * H) return 30 * MIN;
  if (ageMs < 15 * 24 * H) return 6 * H;
  return null;
}

const PROG = /^[0-9A-Z]{1,5}$/;
const ELEMENT = /<ProgressivoInvio>[^<]*<\/ProgressivoInvio>/g;

/** Същият XML с друг ProgressivoInvio: елементът е точно един, иначе грешка (файлът не е наш). */
export function withProgressivo(xml: string, prog: string): string {
  if (!PROG.test(prog)) throw new Error('невалиден ProgressivoInvio');
  const found = xml.match(ELEMENT);
  if (found?.length !== 1) throw new Error('ProgressivoInvio трябва да е точно един');
  return xml.replace(ELEMENT, `<ProgressivoInvio>${prog}</ProgressivoInvio>`);
}

/** `IT<код>_<progressivo>.xml` с новия ProgressivoInvio. */
export function renameWithProgressivo(fileName: string, prog: string): string {
  const m = /^([A-Z]{2}[0-9A-Za-z]{1,28})_[0-9A-Za-z]{1,5}\.xml$/.exec(fileName);
  if (!m || !PROG.test(prog)) throw new Error('името на файла не следва SdI');
  return `${m[1]}_${prog}.xml`;
}

export interface SdiError {
  code: string;
  description: string;
}

const MAX_ERRORS = 20;
const MAX_TEXT = 500;
const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const cut = (s: string) => s.slice(0, MAX_TEXT);

/**
 * Грешките от `Update.errors` ([{ code, description }]) или от проверката (ProblemDetails с `errors` като масив или
 * като { поле: [съобщения] }, иначе `detail`). Нищо друго от отговора не се пази.
 */
export function sdiErrors(raw: unknown): SdiError[] {
  const out: SdiError[] = [];
  const push = (code: unknown, description: unknown) => {
    if (typeof description !== 'string' || !description) return;
    out.push({ code: typeof code === 'string' ? cut(code) : '', description: cut(description) });
  };
  const list = Array.isArray(raw) ? raw : isRecord(raw) ? raw.errors : undefined;
  if (Array.isArray(list)) {
    for (const e of list) if (isRecord(e)) push(e.code, e.description);
  } else if (isRecord(list)) {
    for (const [field, msgs] of Object.entries(list)) {
      for (const m of Array.isArray(msgs) ? msgs : [msgs]) push(field, m);
    }
  }
  if (!out.length && isRecord(raw)) push('', raw.detail);
  return out.slice(0, MAX_ERRORS);
}

/** `id` на Invoicetronic е int32 (OpenAPI 1.20.9) — колоната е INTEGER; по-голямо е грешен отговор. */
export const MAX_REMOTE_ID = 2_147_483_647;

export type SendOutcome =
  | { kind: 'sent'; remoteId: number }
  | { kind: 'invalid'; errors: SdiError[] }
  | { kind: 'failed'; error: 'COMPANY_ELSEWHERE' | 'REQUEST' | 'KEY' | 'USAGE_LIMIT' }
  | { kind: 'retry'; error: 'CONFLICT' | 'RATE' | 'SERVER' | 'NETWORK' | 'RESPONSE' };

const codeOf = (body: unknown): string | null =>
  isRecord(body) && typeof body.code === 'string' ? body.code : null;

/** Отговорът на `POST /send`: окончателно ли е, или се опитва пак (ключът за идемпотентност пази от дубликат). */
export function classifySend(status: number | 'network', body: unknown): SendOutcome {
  if (status === 'network') return { kind: 'retry', error: 'NETWORK' };
  if (status === 201 || status === 200) {
    const id = isRecord(body) ? body.id : undefined;
    return typeof id === 'number' && Number.isInteger(id) && id > 0 && id <= MAX_REMOTE_ID
      ? { kind: 'sent', remoteId: id }
      : { kind: 'retry', error: 'RESPONSE' };
  }
  if (status === 422) return { kind: 'invalid', errors: sdiErrors(body) };
  if (status === 400) {
    return codeOf(body) === 'company_already_registered'
      ? { kind: 'failed', error: 'COMPANY_ELSEWHERE' }
      : { kind: 'failed', error: 'REQUEST' };
  }
  if (status === 401) return { kind: 'failed', error: 'KEY' };
  if (status === 403) {
    return codeOf(body) === 'usage_limit_exceeded'
      ? { kind: 'failed', error: 'USAGE_LIMIT' }
      : { kind: 'failed', error: 'KEY' };
  }
  if (status === 409) return { kind: 'retry', error: 'CONFLICT' };
  if (status === 429) return { kind: 'retry', error: 'RATE' };
  if (status >= 500) return { kind: 'retry', error: 'SERVER' };
  return { kind: 'failed', error: 'REQUEST' };
}

/** ДДС номерът без кода на държавата — така Invoicetronic филтрира `committente`/`prestatore`. */
export const vatCode = (vat: string): string => vat.replace(/^[A-Z]{2}(?=\d)/, '');
