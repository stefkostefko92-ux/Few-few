const BASE = '/api';

let token: string | null = null;
try {
  token = localStorage.getItem('nexus-dominion.token');
} catch {
  /* no-op */
}

/**
 * Стабилен идентификатор на устройството (браузър „HWID"). Пази се в
 * localStorage и се праща като `x-device-id` — сървърът го ползва за
 * ban по устройство (chargeback → permanent ban). Не е истински хардуерен
 * идентификатор (браузърът не дава такъв) и се нулира при чистене на
 * storage — затова сървърът банва И по IP едновременно.
 */
const DEVICE_KEY = 'nexus-dominion.device';
function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = (globalThis.crypto?.randomUUID?.()
        || `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`);
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return '';
  }
}

export function setToken(t: string | null): void {
  token = t;
  try {
    if (t) localStorage.setItem('nexus-dominion.token', t);
    else localStorage.removeItem('nexus-dominion.token');
  } catch {
    /* no-op */
  }
}

export function getToken(): string | null {
  return token;
}

/**
 * Изход на сървъра (POST /api/auth/logout вдига token_version → всички сесии
 * спират). СОБСТВЕН fetch, не request(): токенът се подава изрично (вече е
 * изчистен от модула), а грешките не вдигат авто-logout/бан екрана. Best-effort
 * — изходът в браузъра става и без отговор; keepalive оцелява смяната на страницата.
 */
export function serverLogout(tok: string): void {
  try {
    void fetch(BASE + '/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tok}` },
      keepalive: true,
    }).catch(() => undefined);
  } catch {
    /* no-op */
  }
}

// Глобален бан хендлър — при 403 { error:'banned' } сървърът е спрял
// достъпа (акаунт/IP/устройство). Регистрира се от store-а, за да
// покаже пълноекранен ban screen вместо генерична грешка.
let bannedHandler: ((reason: string, until: number) => void) | null = null;
export function setBannedHandler(fn: ((reason: string, until: number) => void) | null): void {
  bannedHandler = fn;
}

// Изтекла/невалидна сесия (401, докато ИМАМЕ токен) → авто-logout, вместо
// UI да засяда на генерично „Request failed (401)".
// САМО при грешка на сесията: 401 „Current password is incorrect“ от смяната на
// парола (или изтриването на акаунта) е грешка във формата, не изтекла сесия —
// без този списък грешно въведената текуща парола изхвърляше играча.
const SESSION_ERRORS = new Set(['Session expired', 'Invalid token', 'Authentication required']);
let unauthorizedHandler: (() => void) | null = null;
export function setUnauthorizedHandler(fn: (() => void) | null): void {
  unauthorizedHandler = fn;
}

async function request<T = any>(method: string, path: string, body?: any): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const dev = deviceId();
  if (dev) headers['x-device-id'] = dev;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    // Бан → глобален екран (акаунт/IP/устройство спрян от сървъра).
    if (res.status === 403 && data?.error === 'banned') {
      bannedHandler?.(data.reason || 'Access has been suspended.', Number(data.until) || 0);
    }
    // Изтекла сесия — само ако сме имали токен (иначе това е обикновен
    // неуспешен login/register, който НЕ трябва да прави redirect).
    if (res.status === 401 && token && SESSION_ERRORS.has(String(data?.error))) {
      unauthorizedHandler?.();
    }
    // Zod's `.flatten()` ships back `{ formErrors, fieldErrors }` and most
    // route handlers either wrap it as `data.error` or echo a plain string.
    // The old ternary chained `||` with `?:` at the wrong precedence, so a
    // form-level error path returned `undefined` and surfaced the generic
    // fallback instead of the real message.
    const err = data?.error;
    let message: string | undefined;
    if (typeof err === 'string') {
      message = err;
    } else if (err && typeof err === 'object') {
      const fe = err.fieldErrors as Record<string, string[]> | undefined;
      const firstField = fe && Object.values(fe).flat()[0];
      message = firstField || err.formErrors?.[0];
    }
    // 429 → колко да чакаме преди повторен опит. `Retry-After` (секунди или
    // HTTP-дата) е стандартният хедър; нашият лимитер праща `standardHeaders`
    // (RateLimit-Reset, секунди до края на прозореца) вместо него — четем и
    // двата, за да работим независимо кой е наличен. Липсват ли — разумен
    // фиксиран fallback (не 0, за да не спамим веднага повторна заявка).
    let retryAfterMs: number | undefined;
    if (res.status === 429) {
      const ra = res.headers.get('retry-after');
      const rl = res.headers.get('ratelimit-reset');
      const seconds = ra ? Number(ra) : rl ? Number(rl) : NaN;
      retryAfterMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 5000;
    }
    throw Object.assign(new Error(message || `Request failed (${res.status})`), { status: res.status, retryAfterMs });
  }
  return data as T;
}

export const api = {
  get: <T = any>(path: string) => request<T>('GET', path),
  post: <T = any>(path: string, body?: any) => request<T>('POST', path, body),
  put: <T = any>(path: string, body?: any) => request<T>('PUT', path, body),
  patch: <T = any>(path: string, body?: any) => request<T>('PATCH', path, body),
  delete: <T = any>(path: string) => request<T>('DELETE', path),
};
