import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
  timingSafeEqual,
} from 'node:crypto';

/** Случаен токен, url-safe. 16 байта = 128 бита по подразбиране. */
export function randomToken(bytes = 16): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Сравнение на два hex хеша в постоянно време. */
export function sameHash(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'hex');
  const bb = Buffer.from(b, 'hex');
  return ba.length === bb.length && ba.length > 0 && timingSafeEqual(ba, bb);
}

/** Токен с вид `id.secret`: id-то намира реда, тайната се сравнява като хеш. */
export function splitToken(token: string): { id: string; secret: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  return { id: parts[0], secret: parts[1] };
}

const keyBytes = (b64: string): Buffer => {
  const k = Buffer.from(b64, 'base64');
  if (k.length !== 32) throw new Error('ключът трябва да е 32 байта');
  return k;
};

function seal(plain: Buffer, key: Buffer, aad?: Buffer): Buffer {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(aad);
  const body = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]);
}

function open(box: Buffer, key: Buffer, aad?: Buffer): Buffer {
  if (box.length < 28) throw new Error('повреден шифрован текст');
  const d = createDecipheriv('aes-256-gcm', key, box.subarray(0, 12));
  if (aad) d.setAAD(aad);
  d.setAuthTag(box.subarray(12, 28));
  return Buffer.concat([d.update(box.subarray(28)), d.final()]);
}

/**
 * Малки тайни (TOTP, настройките на мастър панела) — AES-256-GCM, base64 текст за колона в базата. `aad`
 * връзва шифъра с мястото му: тайната на една настройка не се отваря като тайна на друга.
 */
export function encryptSecret(plain: string, keyB64: string, aad?: string): string {
  return seal(
    Buffer.from(plain, 'utf8'),
    keyBytes(keyB64),
    aad === undefined ? undefined : Buffer.from(aad, 'utf8'),
  ).toString('base64');
}

export function decryptSecret(enc: string, keyB64: string, aad?: string): string {
  return open(
    Buffer.from(enc, 'base64'),
    keyBytes(keyB64),
    aad === undefined ? undefined : Buffer.from(aad, 'utf8'),
  ).toString('utf8');
}

/** Ключ по фирма от главния ключ (HKDF-SHA256) — изтекъл ключ на една фирма не отваря другите. */
function fileKey(masterB64: string, companyId: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', keyBytes(masterB64), Buffer.alloc(0), `rotta-file-v1:${companyId}`, 32),
  );
}

/** Файловете в покой (SPEC инв. 24): AAD = id на файла — подменен файл не се отваря. */
export function encryptFile(
  plain: Buffer,
  masterB64: string,
  companyId: string,
  fileId: string,
): Buffer {
  return seal(plain, fileKey(masterB64, companyId), Buffer.from(fileId, 'utf8'));
}

export function decryptFile(
  box: Buffer,
  masterB64: string,
  companyId: string,
  fileId: string,
): Buffer {
  return open(box, fileKey(masterB64, companyId), Buffer.from(fileId, 'utf8'));
}

/**
 * Видът и протоколът на отсъствието (SPEC инв. 92, чл. 9 GDPR): собствен ключ по фирма (друго HKDF info от
 * файловете), AAD = id на записа — шифърът на едно отсъствие не се отваря като друго, нито като файл.
 */
function absenceKey(masterB64: string, companyId: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', keyBytes(masterB64), Buffer.alloc(0), `rotta-absence-v1:${companyId}`, 32),
  );
}

export function encryptAbsence(
  plain: string,
  masterB64: string,
  companyId: string,
  absenceId: string,
): string {
  return seal(
    Buffer.from(plain, 'utf8'),
    absenceKey(masterB64, companyId),
    Buffer.from(absenceId, 'utf8'),
  ).toString('base64');
}

export function decryptAbsence(
  enc: string,
  masterB64: string,
  companyId: string,
  absenceId: string,
): string {
  return open(
    Buffer.from(enc, 'base64'),
    absenceKey(masterB64, companyId),
    Buffer.from(absenceId, 'utf8'),
  ).toString('utf8');
}
