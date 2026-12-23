import { Prisma } from '@prisma/client';
import { prisma } from '../db.js';
import { DAY, HOUR, MINUTE } from '../time.js';

/**
 * Заключване след грешни пароли (SPEC 46). Опитът се ЗАЕМА атомарно преди бавната проверка на паролата
 * (условен UPDATE): паралелни заявки не получават повече от `MAX_FAILED` проверки. При пет грешни подред
 * профилът се заключва за 15 минути, после за час (таван — ревюто: по-дълго заключване е оръжие срещу
 * собственика); стъпката отшумява след ден без заключване. Доверено устройство (src/auth/device.ts) не
 * спира от заключването. Успешен вход и нова парола по връзка нулират. Кодът от приложението има свой брояч
 * (`failedCodes`) със същия праг и същото заключване: верните пароли не го пълнят и не заключват.
 */
export const MAX_FAILED = 5;
export const LOCK_STEPS_MS = [15 * MINUTE, HOUR] as const;
/** След толкова без ново заключване стъпката започва отначало. */
export const LOCKOUT_DECAY_MS = DAY;
/** Несъществуващ id — за непознат имейл се изпълняват същите заявки (времето не издава профила). */
export const NO_USER = '-';
/**
 * Довереното устройство заобикаля заключването само за толкова опита (парола или код) след последния
 * успешен вход — иначе бисквитката + паролата биха дали неограничени опити за кода (ревюто, 16.11.2026).
 */
export const TRUSTED_MAX_FAILED = 10;

export function lockDuration(lockouts: number): number {
  return LOCK_STEPS_MS[Math.min(lockouts, LOCK_STEPS_MS.length - 1)] ?? HOUR;
}

/** Паролата и кодът от приложението имат отделни броячи; заключването (`lockedUntil`) е едно за профила. */
export type Factor = 'password' | 'code';
const COUNTER = {
  password: Prisma.raw('"failedLogins"'),
  code: Prisma.raw('"failedCodes"'),
} as const;
/** Пълен брояч без заключване остава само от прекъсната заявка — след толкова опитите тръгват отначало. */
const STALE_MS = MINUTE;

/** true — опитът е зает и паролата (кодът) може да се провери; false — профилът е заключен. */
export async function reserveAttempt(
  userId: string,
  now: Date = new Date(),
  factor: Factor = 'password',
): Promise<boolean> {
  const counter = COUNTER[factor];
  const stale = new Date(now.getTime() - STALE_MS);
  const updated = await prisma.$executeRaw`
    UPDATE "User"
    SET ${counter} = CASE WHEN ${counter} >= ${MAX_FAILED} THEN 1 ELSE ${counter} + 1 END,
        "updatedAt" = ${now}
    WHERE "id" = ${userId}
      AND ("lockedUntil" IS NULL OR "lockedUntil" <= ${now})
      AND (${counter} < ${MAX_FAILED} OR "updatedAt" <= ${stale})`;
  return updated === 1;
}

/** Вярна парола, след която се иска код: заетият опит се връща — верните пароли не заключват (одит 3, №4). */
export async function passwordAccepted(userId: string): Promise<void> {
  await prisma.$executeRaw`
    UPDATE "User" SET "failedLogins" = GREATEST("failedLogins" - 1, 0) WHERE "id" = ${userId}`;
}

/** Опит от доверено устройство — атомарно, като `reserveAttempt`; false — таванът е изчерпан. */
export async function reserveTrustedAttempt(userId: string): Promise<boolean> {
  const updated = await prisma.$executeRaw`
    UPDATE "User" SET "trustedFailures" = "trustedFailures" + 1
    WHERE "id" = ${userId} AND "trustedFailures" < ${TRUSTED_MAX_FAILED}`;
  return updated === 1;
}

/** Успешен вход (паролата и кодът, ако е включен): броячите се нулират. */
export async function attemptSucceeded(userId: string): Promise<void> {
  await prisma.user.update({
    where: { id: userId },
    data: {
      failedLogins: 0,
      failedCodes: 0,
      lockouts: 0,
      lockedUntil: null,
      trustedFailures: 0,
    },
  });
}

/**
 * Грешна парола или код (опитът вече е зает). Петият подред заключва: `lockedUntil`, `lockouts + 1`, броячът
 * отначало. Връща края на заключването, ако тази грешка го е предизвикала.
 */
export async function attemptFailed(
  userId: string,
  now: Date = new Date(),
  factor: Factor = 'password',
): Promise<Date | null> {
  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{ failed: number; lockouts: number; lockedUntil: Date | null }>
    >`SELECT ${COUNTER[factor]} AS "failed", "lockouts", "lockedUntil" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
    const row = rows[0];
    if (!row || row.failed < MAX_FAILED) return null;
    const decayed =
      row.lockedUntil !== null && row.lockedUntil.getTime() < now.getTime() - LOCKOUT_DECAY_MS;
    const lockouts = decayed ? 0 : row.lockouts;
    const until = new Date(now.getTime() + lockDuration(lockouts));
    await tx.user.update({
      where: { id: userId },
      data: {
        ...(factor === 'code' ? { failedCodes: 0 } : { failedLogins: 0 }),
        lockouts: lockouts + 1,
        lockedUntil: until,
      },
    });
    return until;
  });
}
