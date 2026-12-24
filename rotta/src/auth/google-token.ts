import { SignJWT, importPKCS8 } from 'jose';
import { z } from 'zod';

/**
 * Access token на Google по service account (OAuth 2.0 JWT bearer) — за FCM и за пробата на Vertex AI от мастър
 * панела (SPEC инв. 63, 108). Ключът не излиза от процеса; грешката носи само HTTP статуса.
 */

export const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
export const CLOUD_PLATFORM_SCOPE = 'https://www.googleapis.com/auth/cloud-platform';
/** Аудиторията на твърдението е винаги Google, и когато тестовете подават фалшив адрес за токена. */
const AUDIENCE = 'https://oauth2.googleapis.com/token';

const TokenResponse = z.object({ access_token: z.string(), expires_in: z.number() });

export interface GoogleAccount {
  client_email: string;
  private_key: string;
}

export async function googleAccessToken(
  sa: GoogleAccount,
  scope: string,
  tokenUrl: string,
  now = Math.floor(Date.now() / 1000),
): Promise<{ token: string; expiresIn: number }> {
  const key = await importPKCS8(sa.private_key, 'RS256');
  const assertion = await new SignJWT({ scope })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(sa.client_email)
    .setAudience(AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + 3600)
    .sign(key);
  const res = await fetch(tokenUrl, {
    method: 'POST',
    signal: AbortSignal.timeout(15_000),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!res.ok) throw new Error(`Google OAuth ${res.status}`);
  const t = TokenResponse.parse(await res.json());
  return { token: t.access_token, expiresIn: t.expires_in };
}
