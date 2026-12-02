import type { PrismaClient } from '@prisma/client';
import type { Scanner } from '../../storage/antivirus.js';
import type { Mailer } from '../email/mailer.js';
import type { SecretKeyring } from '../integrations/secrets.js';
import type { PlatformConfigProvider } from './provider.js';
import type { AiRuntimeConfig, AiTestCode, EmailRuntimeConfig } from './runtime-types.js';

/** Зависимостите на мастър панела (рутерът, публичната марка). */
export interface PlatformDeps {
  /** Системната роля — таблиците на панела са под RLS без политика (само тя ги вижда). */
  system: PrismaClient;
  /** SETTINGS_KEK; null → панелът е само за четене (503 `settings_unavailable`). */
  keyring: SecretKeyring | null;
  provider: PlatformConfigProvider;
  /** Изпращач за тестовото писмо с дадения ключ/подател (Brevo; в тестовете — фалшив). */
  mailerFor: (cfg: EmailRuntimeConfig) => Mailer;
  /** „Провери връзката“ към Vertex (в тестовете — фалшива). */
  probeAi: (cfg: AiRuntimeConfig) => Promise<AiTestCode>;
  /** Антивирусът за логото; null → качването на лого е 503 `av_unavailable`. */
  scanner: Scanner | null;
}
