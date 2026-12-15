/**
 * Телематиката на камиона (SPEC инв. 109) — чистото: разборът на отговорите на Webfleet и Geotab и кога е ред на
 * фирмата. От доставчика остават само номерът на уреда, координатите и часът; шофьор, телефон, скорост, гориво и
 * километраж не излизат от разбора.
 */

export interface TelePosition {
  unit: string;
  lat: number;
  lng: number;
  at: Date;
}

export interface TeleUnit {
  unit: string;
  name: string;
  number: string | null;
  plate: string | null;
}

export type TeleError = 'AUTH_FAILED' | 'RATE_LIMITED' | 'UNAVAILABLE' | 'BAD_RESPONSE';

/** Най-рядкото питане на доставчика: Webfleet позволява до 6 заявки в минута за целия акаунт. */
export const MIN_POLL_SECONDS = 120;
/** След лимит на доставчика — следващият опит не по-рано от това. */
export const RATE_LIMIT_BACKOFF_MS = 5 * 60_000;
/** Таванът на текстовете от доставчика (номер, име, регистрационен номер). */
const TEXT_MAX = 100;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const text = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t ? t.slice(0, TEXT_MAX) : null;
};

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})$/;

/** Часът само по ISO 8601 със зона — „вчера“ или час без зона не е час. */
function isoDate(v: unknown): Date | null {
  if (typeof v !== 'string' || !ISO.test(v)) return null;
  const norm = v.replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const d = new Date(norm);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Координатите: крайни, в обхвата и не точно 0/0 (уред без фиксиране). */
function coords(lat: number, lng: number): { lat: number; lng: number } | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

/** Микроградусите на Webfleet — цяло число или низ с цяло число. */
function microDegrees(v: unknown): number | null {
  if (typeof v === 'number' && Number.isInteger(v)) return v;
  if (typeof v === 'string' && /^-?\d{1,10}$/.test(v)) return Number(v);
  return null;
}

/** Webfleet `status`: A — точно, V — приблизително, L — последното известно; всичко друго (0) не е позиция. */
const WEBFLEET_STATUS = new Set(['A', 'V', 'L']);

/** `showObjectReportExtern` с колоните objectuid, latitude_mdeg, longitude_mdeg, pos_time, status. */
export function parseWebfleetPositions(raw: unknown): TelePosition[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TelePosition[] = [];
  for (const row of raw) {
    if (!isObject(row)) continue;
    const unit = text(row.objectuid);
    if (!unit) continue;
    if (typeof row.status !== 'string' || !WEBFLEET_STATUS.has(row.status)) continue;
    const lat = microDegrees(row.latitude_mdeg);
    const lng = microDegrees(row.longitude_mdeg);
    if (lat === null || lng === null) continue;
    const c = coords(lat / 1e6, lng / 1e6);
    const at = isoDate(row.pos_time);
    if (!c || !at) continue;
    out.push({ unit, lat: c.lat, lng: c.lng, at });
  }
  return out;
}

/** Уредите на Webfleet: само номер, име и uid. */
export function parseWebfleetUnits(raw: unknown): TeleUnit[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TeleUnit[] = [];
  for (const row of raw) {
    if (!isObject(row)) continue;
    const unit = text(row.objectuid);
    if (!unit) continue;
    const number = text(row.objectno);
    out.push({ unit, name: text(row.objectname) ?? number ?? unit, number, plate: null });
  }
  return out;
}

/** Кодовете на Webfleet за отказан вход (документацията 1.76.0): грешен вход, ключ, блокиран или без право. */
const WEBFLEET_AUTH = new Set([1101, 1106, 1130, 1132, 1140, 1143, 1146]);
/** „Document contains no data“ — празен списък, не грешка. */
const WEBFLEET_EMPTY = 63;

/** Грешката на Webfleet по кода: текст „<код>, <описание>“ или JSON `{ errorCode }`. */
export function classifyWebfleetError(v: unknown): TeleError | 'EMPTY' {
  let code: number | null = null;
  if (typeof v === 'string') {
    const m = /^\s*(\d{1,6})\s*,/.exec(v);
    if (m?.[1]) code = Number(m[1]);
  } else if (isObject(v)) {
    const c = v.errorCode;
    if (typeof c === 'number' && Number.isInteger(c)) code = c;
    else if (typeof c === 'string' && /^\d{1,6}$/.test(c)) code = Number(c);
  }
  if (code === null) return 'BAD_RESPONSE';
  if (code === WEBFLEET_EMPTY) return 'EMPTY';
  if (WEBFLEET_AUTH.has(code)) return 'AUTH_FAILED';
  return 'UNAVAILABLE';
}

/** `Get DeviceStatusInfo` на Geotab: само `device.id`, `latitude`, `longitude` и `dateTime`. */
export function parseGeotabStatus(raw: unknown): TelePosition[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TelePosition[] = [];
  for (const row of raw) {
    if (!isObject(row) || !isObject(row.device)) continue;
    const unit = text(row.device.id);
    if (!unit) continue;
    if (typeof row.latitude !== 'number' || typeof row.longitude !== 'number') continue;
    const c = coords(row.latitude, row.longitude);
    const at = isoDate(row.dateTime);
    if (!c || !at) continue;
    out.push({ unit, lat: c.lat, lng: c.lng, at });
  }
  return out;
}

/** `Get Device` на Geotab: id, име и регистрационен номер. */
export function parseGeotabUnits(raw: unknown): TeleUnit[] | null {
  if (!Array.isArray(raw)) return null;
  const out: TeleUnit[] = [];
  for (const row of raw) {
    if (!isObject(row)) continue;
    const unit = text(row.id);
    if (!unit) continue;
    out.push({ unit, name: text(row.name) ?? unit, number: null, plate: text(row.licensePlate) });
  }
  return out;
}

/** Видът на изключението в JSON-RPC грешката на Geotab (`data.type` или `errors[].name`). */
function geotabType(body: unknown): string | null | undefined {
  if (!isObject(body) || !isObject(body.error)) return undefined;
  const e = body.error;
  if (isObject(e.data) && typeof e.data.type === 'string') return e.data.type;
  if (Array.isArray(e.errors)) {
    for (const x of e.errors) if (isObject(x) && typeof x.name === 'string') return x.name;
  }
  return null;
}

/** Грешката на Geotab; отговор без `error` не е грешка, която познаваме. */
export function classifyGeotabError(body: unknown): TeleError {
  const type = geotabType(body);
  if (type === undefined) return 'BAD_RESPONSE';
  if (type === 'InvalidUserException') return 'AUTH_FAILED';
  if (type === 'OverLimitException') return 'RATE_LIMITED';
  return 'UNAVAILABLE';
}

/** Има ли JSON-RPC грешка в отговора на Geotab. */
export const isGeotabError = (body: unknown): boolean => geotabType(body) !== undefined;

const GEOTAB_HOST = /^[a-z0-9][a-z0-9-]{0,62}\.geotab\.com$/i;

/**
 * Сървърът от `path` на `Authenticate`: „ThisServer“ — същият; иначе само `<име>.geotab.com` по HTTPS. Всичко
 * друго (чужд адрес, схема, порт, път, IP) → null: данните за вход и сесията не тръгват натам.
 */
export function geotabServer(path: string, base: string): string | null {
  if (path === 'ThisServer') return base;
  if (!GEOTAB_HOST.test(path)) return null;
  return `https://${path.toLowerCase()}/apiv1`;
}

export interface PollState {
  lastPollAt: Date | null;
  pausedAt: Date | null;
  backoffUntil: Date | null;
}

/** Ред ли е на фирмата: не по-често от max(120 s, честотата на профила); спрян акаунт — никога. */
export function pollDue(s: PollState, samplingSeconds: number, now: Date): boolean {
  if (s.pausedAt) return false;
  if (s.backoffUntil && s.backoffUntil.getTime() > now.getTime()) return false;
  if (!s.lastPollAt) return true;
  const every = Math.max(MIN_POLL_SECONDS, samplingSeconds) * 1000;
  return now.getTime() - s.lastPollAt.getTime() >= every;
}
