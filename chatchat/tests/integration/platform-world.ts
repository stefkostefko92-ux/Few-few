import { randomBytes } from 'node:crypto';
import type { Mailer, OutgoingMail, SendResult } from '../../src/services/email/mailer.js';
import { SecretKeyring } from '../../src/services/integrations/secrets.js';
import type { EnvDefaults } from '../../src/services/platform/effective.js';
import type { PlatformDeps } from '../../src/services/platform/deps.js';
import { PlatformConfigProvider } from '../../src/services/platform/provider.js';
import type {
  AiRuntimeConfig,
  AiTestCode,
  EmailRuntimeConfig,
} from '../../src/services/platform/runtime-types.js';
import { FakeScanner } from './files.js';
import { systemDb } from './helpers.js';

/**
 * Мастър панелът в тестовете: доставчикът на настройките върху системната роля, фалшив Brevo
 * (записва с какъв ключ/подател е сглобен и какво праща) и фалшива проверка на Vertex.
 */

export const PLATFORM_ENV: EnvDefaults = {
  email: { apiKey: '', fromEmail: '', fromName: 'ChatChat', digestHour: 7, delaySeconds: 300 },
  ai: {
    projectId: '',
    region: 'eu',
    model: 'claude-opus-5',
    embeddingModel: 'off',
    credentialsFile: '',
  },
  retention: {
    sessionDays: 30,
    caseDays: null,
    directDays: null,
    groupDays: null,
    channelDays: null,
    notificationDays: 90,
    presenceDays: 7,
    metadataDays: 90,
    proposalDays: null,
    auditDays: 3650,
  },
};

export const BREVO_KEY = `xkeysib-${'a1'.repeat(32)}-${'Zq'.repeat(8)}`;
export const BREVO_KEY_2 = `xkeysib-${'b2'.repeat(32)}-${'Yw'.repeat(8)}`;
export const SMTP_KEY = `xsmtpsib-${'c3'.repeat(32)}-${'Xe'.repeat(8)}`;
export const SERVICE_ACCOUNT = JSON.stringify({
  type: 'service_account',
  project_id: 'chatchat-eu-test',
  client_email: 'vertex@chatchat-eu-test.iam.gserviceaccount.com',
  private_key:
    '-----BEGIN FAKE TEST KEY-----\nZmFrZS10ZXN0LWtleS1ub3QtYS1zZWNyZXQ=\n-----END FAKE TEST KEY-----\n',
});

export class RecordingMailers {
  configs: EmailRuntimeConfig[] = [];
  sent: OutgoingMail[] = [];
  next: SendResult[] = [];

  readonly factory = (cfg: EmailRuntimeConfig): Mailer => {
    this.configs.push(cfg);
    return {
      send: async (mail: OutgoingMail): Promise<SendResult> => {
        const result = this.next.shift() ?? { ok: true };
        if (result.ok) this.sent.push(mail);
        return result;
      },
    };
  };

  reset(): void {
    this.configs = [];
    this.sent = [];
    this.next = [];
  }
}

export class RecordingAi {
  builds: AiRuntimeConfig[] = [];
  probes: AiRuntimeConfig[] = [];
  probeResult: AiTestCode = 'ok';

  readonly probe = async (cfg: AiRuntimeConfig): Promise<AiTestCode> => {
    this.probes.push(cfg);
    return this.probeResult;
  };

  reset(): void {
    this.builds = [];
    this.probes = [];
    this.probeResult = 'ok';
  }
}

export interface PlatformRig {
  deps: PlatformDeps;
  provider: PlatformConfigProvider;
  mailers: RecordingMailers;
  ai: RecordingAi;
  scanner: FakeScanner;
  keyring: SecretKeyring | null;
}

export function platformRig(opts: { keyring?: SecretKeyring | null } = {}): PlatformRig {
  const keyring = opts.keyring === undefined ? new SecretKeyring(randomBytes(32)) : opts.keyring;
  const provider = new PlatformConfigProvider({ system: systemDb, keyring, env: PLATFORM_ENV });
  const mailers = new RecordingMailers();
  const ai = new RecordingAi();
  const scanner = new FakeScanner();
  return {
    provider,
    mailers,
    ai,
    scanner,
    keyring,
    deps: {
      system: systemDb,
      keyring,
      provider,
      mailerFor: mailers.factory,
      probeAi: ai.probe,
      scanner,
    },
  };
}

/** Второ „копие“ на процеса (друга инстанция/worker): собствен доставчик върху същата база. */
export function secondProcess(rig: PlatformRig): PlatformConfigProvider {
  return new PlatformConfigProvider({ system: systemDb, keyring: rig.keyring, env: PLATFORM_ENV });
}

export async function resetPlatform(): Promise<void> {
  await systemDb.$executeRawUnsafe('DELETE FROM "PlatformAsset"');
  await systemDb.$executeRawUnsafe('DELETE FROM "PlatformSettings"');
}
