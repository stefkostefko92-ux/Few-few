import type { MailPolicy } from '../email/enqueue.js';
import { EMAIL_DISABLED } from '../email/outbox.js';
import type { Mailer, OutgoingMail, SendResult } from '../email/mailer.js';
import type { EffectiveSettings } from './effective.js';
import type { PlatformConfigProvider } from './provider.js';
import type { EmailRuntimeConfig, EmailTestCode } from './runtime-types.js';

/**
 * Имейлите по настройките на мастър панела (AC-PS-07): ключът и подателят се четат при всяко
 * изпращане — нов ключ важи за следващото писмо, без рестарт. Изключен имейл → `policy.enabled()`
 * е false: нови писма не влизат в outbox-а, изпращачът не взима редове.
 */

export function emailRuntimeConfig(eff: EffectiveSettings): EmailRuntimeConfig | null {
  return eff.email.enabled ? emailConfigOf(eff) : null;
}

/** Ключ + подател, независимо от флага — тестовото писмо преди включване. */
export function emailConfigOf(eff: EffectiveSettings): EmailRuntimeConfig | null {
  if (eff.email.apiKey.value === '' || eff.email.fromEmail.value === '') return null;
  return {
    apiKey: eff.email.apiKey.value,
    fromEmail: eff.email.fromEmail.value,
    fromName: eff.email.fromName.value,
  };
}

/** Резултатът на Brevo → код за конзолата (без тялото на отговора). */
export function emailTestCode(result: SendResult): EmailTestCode {
  if (result.ok) return 'ok';
  if (result.code === 'http_401' || result.code === 'http_403') return 'auth_failed';
  return result.retry ? 'unavailable' : 'rejected';
}

export class MailRuntime implements Mailer {
  readonly policy: MailPolicy & { enabled(): boolean };
  private cache: { key: string; mailer: Mailer } | null = null;

  constructor(
    private readonly provider: PlatformConfigProvider,
    private readonly factory: (cfg: EmailRuntimeConfig) => Mailer,
  ) {
    const p = provider;
    this.policy = {
      get delayMs() {
        return p.get().limits.emailDelayMs;
      },
      enabled: () => p.get().email.enabled,
    };
  }

  async send(mail: OutgoingMail): Promise<SendResult> {
    const cfg = emailRuntimeConfig(this.provider.get());
    // Изключено между взимането на реда и изпращането — опит по-късно, не загубено писмо.
    if (!cfg) return { ok: false, retry: true, code: EMAIL_DISABLED };
    const key = JSON.stringify([cfg.apiKey, cfg.fromEmail, cfg.fromName]);
    if (this.cache?.key !== key) this.cache = { key, mailer: this.factory(cfg) };
    return this.cache.mailer.send(mail);
  }
}
