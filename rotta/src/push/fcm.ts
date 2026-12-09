import { readFile } from 'node:fs/promises';
import { SignJWT, importPKCS8 } from 'jose';
import { z } from 'zod';
import { pushErrorCode } from '../domain/push.js';
import type { PushBody, PushFailure, PushProvider, PushResult } from './provider.js';

/**
 * Firebase Cloud Messaging (HTTP v1) със service account — ключът е файл само на сървъра (mode 600).
 * Service account-ът идва от мастър панела (SPEC инв. 63), иначе от файл в средата (PUSH_PROVIDER=fcm).
 */

/** Файлът от средата: само полетата, нужни за токена (типът не се иска — старите файлове го имат или не). */
const FileAccount = z.object({
  project_id: z.string().min(1),
  client_email: z.email(),
  private_key: z.string().includes('PRIVATE KEY'),
});
type Account = z.infer<typeof FileAccount>;
const TokenResponse = z.object({ access_token: z.string(), expires_in: z.number() });

const FcmErrorBody = z.object({
  error: z.object({
    status: z.string().optional(),
    details: z
      .array(
        z.object({
          '@type': z.string().optional(),
          errorCode: z.string().optional(),
          fieldViolations: z.array(z.object({ field: z.string().optional() })).optional(),
        }),
      )
      .optional(),
  }),
});

/** Идентификаторът е мъртъв: телефонът е отписан или е от друг Firebase проект. */
const DEAD = new Set(['UNREGISTERED', 'SENDER_ID_MISMATCH']);
const RETRY = new Set(['QUOTA_EXCEEDED', 'UNAVAILABLE', 'INTERNAL']);
/** Полето с идентификатора на телефона в съобщението (FCM HTTP v1). */
const TOKEN_FIELD = /^message\.(fid|token)$/;

/**
 * Отговорът на FCM с грешка (SPEC инв. 87): по `details[].errorCode`, иначе по `error.status`, иначе по HTTP
 * статуса. `INVALID_ARGUMENT` е мъртъв идентификатор само когато FCM посочва полето с него; иначе грешката е в
 * нашето съобщение и триенето би спряло push за всички телефони. 404 без код е `UNREGISTERED`.
 */
export function classifyFcmError(status: number, body: unknown): PushFailure {
  const parsed = FcmErrorBody.safeParse(body);
  const details = parsed.success ? (parsed.data.error.details ?? []) : [];
  const fcm = details.find((d) => d.errorCode)?.errorCode;
  const grpc = parsed.success ? parsed.data.error.status : undefined;
  const code = pushErrorCode(fcm ?? grpc ?? `HTTP_${status}`);
  const badToken = details.some((d) =>
    (d.fieldViolations ?? []).some((v) => TOKEN_FIELD.test(v.field ?? '')),
  );
  if ((fcm && DEAD.has(fcm)) || (fcm === 'INVALID_ARGUMENT' && badToken)) {
    return { kind: 'DEAD_TOKEN', code };
  }
  if ((fcm && RETRY.has(fcm)) || status === 429 || status >= 500) return { kind: 'RETRY', code };
  if (status === 404) return { kind: 'DEAD_TOKEN', code };
  return { kind: 'CONFIG', code };
}

/** Google OAuth и FCM HTTP v1; тестовете подават фалшиви. */
export interface FcmUrls {
  tokenUrl: string;
  apiUrl: string;
}

export class FcmPush implements PushProvider {
  readonly enabled = true;
  private cached: { value: string; exp: number } | null = null;

  constructor(
    private readonly sa: Account,
    private readonly urls: FcmUrls,
  ) {}

  static async fromFile(path: string, urls: FcmUrls): Promise<FcmPush> {
    const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
    return new FcmPush(FileAccount.parse(raw), urls);
  }

  /** Access token за FCM; кешира се до минута преди изтичането. Пробата от мастър панела вика само това. */
  async accessToken(): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    if (this.cached && this.cached.exp > now + 60) return this.cached.value;
    const key = await importPKCS8(this.sa.private_key, 'RS256');
    const assertion = await new SignJWT({
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(this.sa.client_email)
      .setAudience('https://oauth2.googleapis.com/token')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600)
      .sign(key);
    const res = await fetch(this.urls.tokenUrl, {
      method: 'POST',
      signal: AbortSignal.timeout(15_000),
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) throw new Error(`FCM OAuth ${res.status}`);
    const t = TokenResponse.parse(await res.json());
    this.cached = { value: t.access_token, exp: now + t.expires_in };
    return t.access_token;
  }

  async send(_token: string, body: PushBody): Promise<PushResult> {
    let token: string;
    try {
      token = await this.accessToken();
    } catch (e) {
      // Google не даде токен: отказ (грешен ключ) е настройка, мрежа или 5xx — нов опит.
      const m = e instanceof Error ? /OAuth (\d+)/.exec(e.message) : null;
      const status = m ? Number(m[1]) : 0;
      return status >= 400 && status < 500
        ? { kind: 'CONFIG', code: `OAUTH_${status}` }
        : { kind: 'RETRY', code: status ? `OAUTH_${status}` : 'NETWORK' };
    }
    let res: Response;
    try {
      res = await fetch(
        `${this.urls.apiUrl}/projects/${encodeURIComponent(this.sa.project_id)}/messages:send`,
        {
          method: 'POST',
          signal: AbortSignal.timeout(15_000),
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify(body),
        },
      );
    } catch {
      return { kind: 'RETRY', code: 'NETWORK' };
    }
    if (res.ok) return undefined;
    const json: unknown = await res.json().catch(() => null);
    return classifyFcmError(res.status, json);
  }
}
