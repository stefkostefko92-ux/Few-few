import { readCapped } from '../net/read-capped.js';
import type { TeleError } from '../domain/telematics.js';

/**
 * Общото на клиентите за телематиката (SPEC инв. 109): без пренасочване, до 10 s и до 5 MB. Грешката носи само
 * вида — никога данните за вход, адреса или тялото.
 */

export const TIMEOUT_MS = 10_000;
export const MAX_BYTES = 5 * 1024 * 1024;

export interface FetchDeps {
  fetch?: typeof fetch;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: TeleError };

export const fail = (error: TeleError): { ok: false; error: TeleError } => ({ ok: false, error });

export interface RawReply {
  status: number;
  text: string;
}

/** Заявката и тялото до тавана; мрежа или срок → UNAVAILABLE, твърде голямо → BAD_RESPONSE. */
export async function send(
  url: string,
  init: RequestInit,
  deps: FetchDeps,
): Promise<Result<RawReply>> {
  const f = deps.fetch ?? fetch;
  let res: Response;
  try {
    res = await f(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return fail('UNAVAILABLE');
  }
  if (res.status === 429) {
    await res.body?.cancel();
    return fail('RATE_LIMITED');
  }
  if (res.status === 401 || res.status === 403) {
    await res.body?.cancel();
    return fail('AUTH_FAILED');
  }
  if (res.status < 200 || res.status > 299) {
    await res.body?.cancel();
    return fail('UNAVAILABLE');
  }
  let text: string | null;
  try {
    text = await readCapped(res, MAX_BYTES);
  } catch {
    return fail('UNAVAILABLE');
  }
  if (text === null) return fail('BAD_RESPONSE');
  return { ok: true, value: { status: res.status, text } };
}

/** JSON или `undefined`, ако не е JSON. */
export function jsonOf(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}
