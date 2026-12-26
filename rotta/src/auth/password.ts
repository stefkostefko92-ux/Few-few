import { randomInt } from 'node:crypto';
import * as argon2 from 'argon2';
import { z } from 'zod';

/** Argon2id по втората препоръка на RFC 9106: m = 64 MiB, t = 3 (SPEC инв. 4). */
const OPTIONS = { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 } as const;

export const passwordSchema = z.string().min(12).max(256);

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, OPTIONS);
}

export async function verifyPassword(hash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}

/** При непознат имейл проверката отнема същото време — без изброяване на акаунти. */
let dummyHash: Promise<string> | null = null;
export async function dummyVerify(password: string): Promise<false> {
  dummyHash ??= argon2.hash('rotta-dummy-password-for-timing', OPTIONS);
  await verifyPassword(await dummyHash, password);
  return false;
}

/** Без 0/o/1/i/l — пише се на телефон без объркване. 31 знака × 16 ≈ 79 бита (SPEC инв. 39). */
const TEMP_ALPHABET = '23456789abcdefghjkmnpqrstuvwxyz';

/** Временна парола за шофьора, `xxxx-xxxx-xxxx-xxxx`. randomInt е без отклонение по модула. */
export function generateTempPassword(): string {
  const groups: string[] = [];
  for (let g = 0; g < 4; g++) {
    let part = '';
    for (let i = 0; i < 4; i++) part += TEMP_ALPHABET[randomInt(TEMP_ALPHABET.length)];
    groups.push(part);
  }
  return groups.join('-');
}
