import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { SecretError, type SecretKeyring, type SecretValues } from '../integrations/secrets.js';

/**
 * Тайните на мастър панела в покой (ключът на Brevo, JSON ключът на service account за Vertex):
 * AES-256-GCM с SETTINGS_KEK — отделен ключ от всички останали. Форматът е като на конекторите
 * (`v1.<id на ключа>.<base64(iv | tag | шифър)>`), но AAD-ът е друг: шифър на конектор (AAD по
 * клиента) не се отваря като настройки на платформата и обратно. Отвореното живее само в паметта
 * на доставчика (`provider.ts`) — никога в API, одит, лог или грешка.
 */

const IV_BYTES = 12;
const TAG_BYTES = 16;
const VERSION = 'v1';

const aad = (kid: string) => Buffer.from(`chatchat/platform-settings/${VERSION}|${kid}`, 'utf8');

export function sealPlatformSecrets(keyring: SecretKeyring, values: SecretValues): string {
  const kid = keyring.currentId;
  const key = keyring.find(kid);
  if (!key) throw new SecretError('unknown_key');
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(kid));
  const body = Buffer.concat([cipher.update(JSON.stringify(values), 'utf8'), cipher.final()]);
  return `${VERSION}.${kid}.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64')}`;
}

export function openPlatformSecrets(keyring: SecretKeyring, sealed: string): SecretValues {
  const [version, kid, payload, extra] = sealed.split('.');
  if (version !== VERSION || !kid || !payload || extra !== undefined) {
    throw new SecretError('corrupt');
  }
  const key = keyring.find(kid);
  if (!key) throw new SecretError('unknown_key');
  const raw = Buffer.from(payload, 'base64');
  if (raw.length <= IV_BYTES + TAG_BYTES) throw new SecretError('corrupt');
  let parsed: unknown;
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, IV_BYTES));
    decipher.setAAD(aad(kid));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const text = Buffer.concat([
      decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)),
      decipher.final(),
    ]).toString('utf8');
    parsed = JSON.parse(text);
  } catch {
    throw new SecretError('corrupt');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SecretError('corrupt');
  }
  const out: SecretValues = {};
  for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string') out[k] = v;
  return out;
}
