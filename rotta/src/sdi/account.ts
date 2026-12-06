import type { PrismaClient, SdiAccount } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { decryptSecret, encryptSecret } from '../auth/crypto.js';
import type { SdiClient } from './invoicetronic.js';

/**
 * Ключът на Invoicetronic на фирмата (SPEC инв. 106): шифрован със settingsKey, AAD = „<companyId>:sdi“ —
 * записът не става за друга фирма. Разшифрова се само тук, само за заявката.
 */

const aad = (companyId: string) => `${companyId}:sdi`;

export const sealSdiKey = (key: string, settingsKey: string, companyId: string): string =>
  encryptSecret(key, settingsKey, aad(companyId));

/** Клиентът за фирмата; null — ключ няма или не се разшифрова (сменен ключ на сървъра, повреден запис). */
export function clientOf(config: AppConfig, account: SdiAccount): SdiClient | null {
  try {
    return {
      base: config.invoicetronicUrl,
      key: decryptSecret(account.keyEnc, config.settingsKey, aad(account.companyId)),
    };
  } catch {
    return null;
  }
}

/** Фирмите с включен модул SDI и ключ — само тях докосва работникът. */
export async function activeAccounts(db: PrismaClient): Promise<SdiAccount[]> {
  const on = await db.moduleConsent.findMany({
    where: { module: 'SDI' },
    select: { companyId: true },
  });
  if (!on.length) return [];
  return db.sdiAccount.findMany({ where: { companyId: { in: on.map((m) => m.companyId) } } });
}
