import type { PrismaClient } from '@prisma/client';
import { loadPlatformConfig, settingsKeys } from '../../config-platform.js';
import type { Config } from '../../config.js';
import { SecretKeyring } from '../integrations/secrets.js';
import type { EmbeddingChoice, EnvDefaults } from './effective.js';
import { PlatformConfigProvider } from './provider.js';

/**
 * Сглобяването на доставчика на платформените настройки — едно за приложението, worker-а и
 * CLI-тата: `.env` е подразбирането под панела; SETTINGS_KEK отваря тайните; другите процеси
 * виждат промяната по версията (`watch`). Без SETTINGS_KEK — само `.env` (панелът е само за четене).
 */

type AiEnv = Partial<
  Pick<
    Config,
    | 'VERTEX_PROJECT_ID'
    | 'VERTEX_REGION'
    | 'AI_MODEL'
    | 'EMBEDDING_MODEL'
    | 'GOOGLE_APPLICATION_CREDENTIALS'
    | 'BREVO_API_KEY'
    | 'MAIL_FROM_EMAIL'
    | 'MAIL_FROM_NAME'
    | 'EMAIL_DIGEST_HOUR'
    | 'EMAIL_DELAY_SECONDS'
  >
>;

/** Процесите четат различни части на `.env` — липсващото пада към подразбирането на config.ts. */
export function platformEnvDefaults(cfg: AiEnv, retention: EnvDefaults['retention']): EnvDefaults {
  return {
    email: {
      apiKey: cfg.BREVO_API_KEY ?? '',
      fromEmail: cfg.MAIL_FROM_EMAIL ?? '',
      fromName: cfg.MAIL_FROM_NAME ?? 'ChatChat',
      digestHour: cfg.EMAIL_DIGEST_HOUR ?? 7,
      delaySeconds: cfg.EMAIL_DELAY_SECONDS ?? 300,
    },
    ai: {
      projectId: cfg.VERTEX_PROJECT_ID ?? '',
      region: cfg.VERTEX_REGION ?? 'eu',
      model: cfg.AI_MODEL ?? 'claude-opus-5',
      embeddingModel: (cfg.EMBEDDING_MODEL ?? 'gemini-embedding-001') as EmbeddingChoice,
      credentialsFile: cfg.GOOGLE_APPLICATION_CREDENTIALS ?? '',
    },
    retention,
  };
}

/** Доставчикът с прочетения ред; `watch` — само за дълго живеещите процеси (приложение, worker). */
export async function platformProviderFrom(
  system: PrismaClient,
  env: EnvDefaults,
  logger: { warn: (o: object, m: string) => void },
  opts: { watch: boolean; processEnv?: NodeJS.ProcessEnv } = { watch: true },
): Promise<{ provider: PlatformConfigProvider; keyring: SecretKeyring | null }> {
  const platformEnv = loadPlatformConfig(opts.processEnv);
  const keys = settingsKeys(platformEnv);
  const keyring = keys ? new SecretKeyring(keys.current, keys.previous) : null;
  const provider = new PlatformConfigProvider({ system, keyring, env, logger });
  await provider.refresh();
  if (opts.watch) provider.watch(platformEnv.SETTINGS_REFRESH_SECONDS);
  if (!keyring) logger.warn({}, 'SETTINGS_KEK липсва — мастър панелът е само за четене, важи .env');
  return { provider, keyring };
}
