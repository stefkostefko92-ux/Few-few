import { z } from 'zod';
import { isKey32, withoutEmpty } from './config-env.js';

/**
 * Мастър панелът (docs/specs/platform-settings.md) — ключът, с който се шифроват тайните на
 * панела в базата (ключът на Brevo, ключът на service account за Vertex). Отделен ключ за отделна
 * цел: различен от MFA_ENC_KEY, FILES_KEK, INTEGRATION_KEK и SSO_KEK. Самият ключ никога не е в
 * панела (той отваря панела). Без ключ панелът е само за четене, приложението работи с `.env`.
 */

function splitKeys(v: string): string[] {
  return v
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

const OTHER_KEYS = ['MFA_ENC_KEY', 'FILES_KEK', 'INTEGRATION_KEK', 'SSO_KEK'] as const;

const PlatformEnvSchema = z.object({
  /** 32 байта в base64 (`openssl rand -base64 32`). Празно → панелът е само за четене. */
  SETTINGS_KEK: z.string().trim().default(''),
  /** Стари ключове след ротация (запетаи) — само за четене; записът шифрова с новия. */
  SETTINGS_KEK_PREVIOUS: z.string().trim().default(''),
  /** През колко секунди другите процеси проверяват версията на настройките. */
  SETTINGS_REFRESH_SECONDS: z.coerce.number().int().min(1).max(300).default(15),
});

export type PlatformEnvConfig = z.infer<typeof PlatformEnvSchema>;

export function loadPlatformConfig(env: NodeJS.ProcessEnv = process.env): PlatformEnvConfig {
  const clean = withoutEmpty(env);
  const parsed = PlatformEnvSchema.superRefine((c, ctx) => {
    if (c.SETTINGS_KEK === '') return;
    if (!isKey32(c.SETTINGS_KEK)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SETTINGS_KEK'],
        message: 'SETTINGS_KEK трябва да е 32 байта в base64 (openssl rand -base64 32)',
      });
      return;
    }
    if (!splitKeys(c.SETTINGS_KEK_PREVIOUS).every(isKey32)) {
      ctx.addIssue({
        code: 'custom',
        path: ['SETTINGS_KEK_PREVIOUS'],
        message: 'SETTINGS_KEK_PREVIOUS: ключове по 32 байта в base64, разделени със запетая',
      });
    }
    const mine = Buffer.from(c.SETTINGS_KEK, 'base64');
    for (const other of OTHER_KEYS) {
      const value = clean[other]?.trim() ?? '';
      if (isKey32(value) && Buffer.from(value, 'base64').equals(mine)) {
        ctx.addIssue({
          code: 'custom',
          path: ['SETTINGS_KEK'],
          message: `SETTINGS_KEK трябва да е различен от ${other} (отделен ключ за всяка цел)`,
        });
      }
    }
  }).safeParse(clean);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Невалидна конфигурация на мастър панела: ${issues}`);
  }
  return parsed.data;
}

/** Ключовете като байтове (валидирани от схемата); null → панелът е само за четене. */
export function settingsKeys(
  cfg: PlatformEnvConfig,
): { current: Buffer; previous: Buffer[] } | null {
  if (cfg.SETTINGS_KEK === '') return null;
  return {
    current: Buffer.from(cfg.SETTINGS_KEK, 'base64'),
    previous: splitKeys(cfg.SETTINGS_KEK_PREVIOUS).map((k) => Buffer.from(k, 'base64')),
  };
}
