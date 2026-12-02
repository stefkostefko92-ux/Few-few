import type { ZodType } from 'zod';

/**
 * Заявките към API-то на офиса. Същият адрес, бисквитката е httpOnly (никога в JS), Origin го праща браузърът —
 * така минава проверката за CSRF на сървъра. Всеки отговор минава през zod схема: данните от мрежата са вход.
 */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

const BASE = '/api/v1';

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';

async function errorCode(res: Response): Promise<string> {
  try {
    const body: unknown = await res.json();
    if (body && typeof body === 'object' && 'error' in body && typeof body.error === 'string') {
      return body.error;
    }
  } catch {
    // тялото не е JSON — остава кодът по статуса
  }
  return `HTTP_${res.status}`;
}

export async function api<T>(
  method: Method,
  path: string,
  schema: ZodType<T>,
  body?: unknown,
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'OFFLINE');
  }
  if (!res.ok) throw new ApiError(res.status, await errorCode(res));
  const parsed = schema.safeParse(await res.json());
  if (!parsed.success) throw new ApiError(res.status, 'BAD_RESPONSE');
  return parsed.data;
}

export const isUnauthorized = (e: unknown): boolean => e instanceof ApiError && e.status === 401;
