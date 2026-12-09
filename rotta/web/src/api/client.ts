import type { ZodType } from 'zod';

/**
 * Заявките към API-то на офиса. Същият адрес, бисквитката е httpOnly (никога в JS), Origin го праща браузърът —
 * така минава проверката за CSRF на сървъра. Всеки отговор минава през zod схема: данните от мрежата са вход.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    /** При 400 VALIDATION: полетата с грешка, както ги назовава сървърът („taxCode“, „stops.0.name“). */
    readonly fields: readonly string[] = [],
  ) {
    super(code);
  }
}

const BASE = '/api/v1';

/**
 * Пътят на заявката, проверен: без „.“ и „..“ сегменти, „#“ и „\\“ (защита в дълбочина срещу client-side path
 * traversal — параметрите от пътя на страницата се проверяват с `useIdParam`).
 */
function urlOf(path: string): string {
  const pathname = path.split('?', 1)[0] ?? '';
  if (/[#\\]/.test(path) || pathname.split('/').some((s) => s === '.' || s === '..')) {
    throw new ApiError(0, 'BAD_PATH');
  }
  return BASE + path;
}

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

/** Кодът на грешката и полетата от `issues` („път:код“) — всичко друго в тялото се пренебрегва. */
async function errorOf(res: Response): Promise<ApiError> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      const issues =
        'issues' in body && Array.isArray(body.issues) ? (body.issues as unknown[]) : [];
      const fields = issues
        .filter((i): i is string => typeof i === 'string')
        .map((i) => i.slice(0, Math.max(0, i.lastIndexOf(':'))))
        .filter((f) => f.length > 0);
      // Липсващите данни от домейна (напр. 409 PROFILE_INCOMPLETE `{ fields: ['taxId'] }`) — само имена.
      const named =
        'fields' in body && Array.isArray(body.fields)
          ? (body.fields as unknown[]).filter(
              (f): f is string => typeof f === 'string' && /^[A-Za-z]{1,40}$/.test(f),
            )
          : [];
      return new ApiError(res.status, body.error, [...new Set([...fields, ...named])]);
    }
  } catch {
    // тялото не е JSON — остава кодът по статуса
  }
  return new ApiError(res.status, `HTTP_${res.status}`);
}

export async function api<T>(
  method: Method,
  path: string,
  schema: ZodType<T>,
  body?: unknown,
): Promise<T> {
  const url = urlOf(path);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  if (!res.ok) throw await errorOf(res);
  // 204 (изтрито) е без тяло: отговорът е null, а не грешка при разчитането.
  const data: unknown = res.status === 204 ? null : await res.json();
  const parsed = schema.safeParse(data);
  if (!parsed.success) throw new ApiError(res.status, 'BAD_RESPONSE');
  return parsed.data;
}

/** Изпращане на файл (снимка на документ) като суров поток — сървърът проверява вида по байтовете. */
/** Текстът на CSV файл за качване (вносът на курсове, commesse и регистри). */
export const csvBlob = (text: string): Blob => new Blob([text], { type: 'text/csv' });

export async function upload<T>(
  path: string,
  file: Blob,
  schema: ZodType<T>,
  method: 'POST' | 'PUT' = 'POST',
): Promise<T> {
  const url = urlOf(path);
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  if (!res.ok) throw await errorOf(res);
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new ApiError(res.status, 'BAD_RESPONSE');
  return parsed.data;
}

/** Сваляне на файл (износа) — отговорът е двоичен, не JSON. */
export async function download(path: string, body: unknown): Promise<Blob> {
  const url = urlOf(path);
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  if (!res.ok) throw await errorOf(res);
  return res.blob();
}

/** Сваляне на файл с GET (получена фактура от SdI): байтовете и името от `Content-Disposition`. */
export async function downloadGet(path: string): Promise<{ blob: Blob; name: string | null }> {
  const url = urlOf(path);
  let res: Response;
  try {
    res = await fetch(url, { method: 'GET', credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  if (!res.ok) throw await errorOf(res);
  const m = /filename="([A-Za-z0-9._-]{1,100})"/.exec(res.headers.get('Content-Disposition') ?? '');
  return { blob: await res.blob(), name: m?.[1] ?? null };
}

export const isUnauthorized = (e: unknown): boolean => e instanceof ApiError && e.status === 401;
