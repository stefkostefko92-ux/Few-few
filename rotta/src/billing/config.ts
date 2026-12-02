import type { PrismaClient, RevolutEnv } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { decryptSecret, encryptSecret } from '../auth/crypto.js';
import type { RevolutClient } from './revolut.js';

/**
 * Настройката на плащанията (SPEC инв. 66): средата, ключът и тайната на webhook-а — шифровани със
 * SETTINGS_KEY (AAD = мястото им). Чете се при всяка нужда — един ред, без кеш: смяната важи веднага.
 */

export interface Terms {
  version: string;
  conditionsUrl: string;
  dpaUrl: string;
}

export interface PaymentSettings {
  environment: RevolutEnv;
  active: boolean;
  key: string | null;
  webhookId: string | null;
  webhookSecret: string | null;
  webhookDisputes: boolean;
  /** Условията и договорът по чл. 28 GDPR, които се приемат (SPEC инв. 66); null — не са въведени. */
  terms: Terms | null;
}

const open = (cfg: AppConfig, enc: string | null, aad: string): string | null => {
  if (!enc) return null;
  try {
    return decryptSecret(enc, cfg.settingsKey, aad);
  } catch {
    return null;
  }
};

export const sealKey = (cfg: AppConfig, key: string) =>
  encryptSecret(key, cfg.settingsKey, 'revolut:key');
export const sealWebhookSecret = (cfg: AppConfig, secret: string) =>
  encryptSecret(secret, cfg.settingsKey, 'revolut:webhook');

export async function loadPaymentSettings(
  db: PrismaClient,
  cfg: AppConfig,
): Promise<PaymentSettings> {
  const row = await db.paymentConfig.findUnique({ where: { id: 'revolut' } });
  return {
    environment: row?.environment ?? 'SANDBOX',
    active: row?.active ?? false,
    key: open(cfg, row?.keyEnc ?? null, 'revolut:key'),
    webhookId: row?.webhookId ?? null,
    webhookSecret: open(cfg, row?.webhookSecretEnc ?? null, 'revolut:webhook'),
    webhookDisputes: row?.webhookDisputes ?? false,
    terms:
      row?.termsVersion && row.termsUrl && row.dpaUrl
        ? { version: row.termsVersion, conditionsUrl: row.termsUrl, dpaUrl: row.dpaUrl }
        : null,
  };
}

/** Клиентът за дадена среда — само ако ключът е за нея (плащане от Sandbox не се чете с ключа от Production). */
export function clientFor(
  cfg: AppConfig,
  s: PaymentSettings,
  environment: RevolutEnv = s.environment,
): RevolutClient | null {
  if (!s.key || environment !== s.environment) return null;
  return { base: cfg.revolutBase[environment], key: s.key, timeoutMs: cfg.revolutTimeoutMs };
}
