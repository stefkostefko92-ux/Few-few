import { readFile } from 'node:fs/promises';
import { SignJWT, importPKCS8 } from 'jose';
import { z } from 'zod';
import type { PushBody, PushProvider, PushResult } from './provider.js';

/**
 * Firebase Cloud Messaging (HTTP v1) със service account — ключът е файл само на сървъра (mode 600).
 * Включва се с PUSH_PROVIDER=fcm, след като собственикът потвърди трансфера (SPEC, раздел 6).
 */

const ServiceAccount = z.object({
  project_id: z.string().min(1),
  client_email: z.email(),
  private_key: z.string().includes('PRIVATE KEY'),
});
const TokenResponse = z.object({ access_token: z.string(), expires_in: z.number() });

export class FcmPush implements PushProvider {
  readonly enabled = true;
  private cached: { value: string; exp: number } | null = null;

  private constructor(private readonly sa: z.infer<typeof ServiceAccount>) {}

  static async fromFile(path: string): Promise<FcmPush> {
    const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
    return new FcmPush(ServiceAccount.parse(raw));
  }

  private async accessToken(): Promise<string> {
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
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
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
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.sa.project_id)}/messages:send`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${await this.accessToken()}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
      },
    );
    // 404 UNREGISTERED / 400 INVALID_ARGUMENT — идентификаторът е мъртъв: махаме го.
    if (res.status === 404 || res.status === 400) return 'INVALID_TOKEN';
    if (!res.ok) throw new Error(`FCM ${res.status}`);
    return undefined;
  }
}
