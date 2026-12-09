import type { PrismaClient } from '@prisma/client';
import type { AppConfig } from '../config.js';
import { decryptSecret, encryptSecret } from '../auth/crypto.js';
import { HttpError } from '../http/errors.js';
import type { SmtpConfig } from '../mail/smtp.js';
import { FcmPush } from '../push/fcm.js';
import { NoopPush, type PushProvider } from '../push/provider.js';
import type { GeocoderConfig } from '../routing/geocode.js';
import { isInternalUrl } from '../routing/internal-url.js';
import {
  FirebaseValue,
  HAS_SECRET,
  parseServiceAccount,
  SECRET_SCHEMAS,
  SETTING_KEYS,
  SmtpValue,
  VALUE_SCHEMAS,
  type ServiceAccount,
  type SettingKey,
} from './schema.js';

/**
 * Настройките на платформата (SPEC инв. 63): от мастър панела, иначе от средата. Чете се с кеш от 15 s —
 * API-то и worker-ът са два процеса и така и двата виждат новата настройка без рестарт. Записът тук
 * изчиства кеша на процеса веднага.
 */

export interface RoutingSettings {
  osrmUrl: string | null;
  geocoder: GeocoderConfig | null;
}

export interface FirebaseSettings {
  account: ServiceAccount;
  /** Публичните данни на Android приложението; null — само от файла в средата, телефонът не ги знае. */
  app: FirebaseValue | null;
}

export interface Integrations {
  smtp: SmtpConfig | null;
  routing: RoutingSettings;
  firebase: FirebaseSettings | null;
}

export type Source = 'panel' | 'env' | 'none';

export interface SettingStatus {
  source: Source;
  value: Record<string, unknown> | null;
  secretSet: boolean;
  updatedAt: Date | null;
  updatedBy: string | null;
}

const TTL_MS = 15_000;

interface Row {
  key: string;
  value: unknown;
  secretEnc: string | null;
  updatedAt: Date;
  updatedById: string | null;
}

export class Settings {
  private cache: { at: number; value: Integrations } | null = null;
  private fileAccount: Promise<FirebaseSettings | null> | null = null;
  private push: { id: string; provider: PushProvider } | null = null;

  constructor(
    private readonly db: PrismaClient,
    private readonly config: AppConfig,
  ) {}

  invalidate(): void {
    this.cache = null;
  }

  async current(now = Date.now()): Promise<Integrations> {
    if (this.cache && now - this.cache.at < TTL_MS) return this.cache.value;
    const rows = await this.db.platformSetting.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const value: Integrations = {
      smtp: this.smtpOf(byKey.get('smtp')) ?? this.config.mail,
      routing: {
        osrmUrl: this.osrmOf(byKey.get('osrm')) ?? this.config.routing.osrmUrl,
        geocoder: this.geocoderOf(byKey.get('opencage')) ?? this.config.routing.geocoder,
      },
      firebase: this.firebaseOf(byKey.get('firebase')) ?? (await this.envFirebase()),
    };
    this.cache = { at: now, value };
    return value;
  }

  async routing(): Promise<RoutingSettings> {
    return (await this.current()).routing;
  }

  /** Push провайдърът на текущия service account — същият обект, докато акаунтът не се смени (кеш на токена). */
  async pushProvider(): Promise<PushProvider> {
    const fb = (await this.current()).firebase;
    if (!fb) return new NoopPush();
    const id = `${fb.account.client_email}\n${fb.account.private_key.length}\n${fb.account.project_id}`;
    if (this.push?.id !== id) {
      this.push = {
        id,
        provider: new FcmPush(fb.account, {
          tokenUrl: this.config.fcmTokenUrl,
          apiUrl: this.config.fcmApiUrl,
        }),
      };
    }
    return this.push.provider;
  }

  /** Състоянието за мастъра — без нито една тайна. */
  async status(): Promise<Record<SettingKey, SettingStatus>> {
    const rows = await this.db.platformSetting.findMany();
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const ids = rows.map((r) => r.updatedById).filter((x): x is string => Boolean(x));
    const users = new Map(
      (
        await this.db.user.findMany({
          where: { id: { in: ids } },
          select: { id: true, name: true },
        })
      ).map((u) => [u.id, u.name]),
    );
    const env = await this.envStatus();
    const out = {} as Record<SettingKey, SettingStatus>;
    for (const key of SETTING_KEYS) {
      const row = byKey.get(key);
      out[key] = row
        ? {
            source: 'panel',
            value: row.value as Record<string, unknown>,
            secretSet: Boolean(row.secretEnc),
            updatedAt: row.updatedAt,
            updatedBy: row.updatedById ? (users.get(row.updatedById) ?? null) : null,
          }
        : env[key];
    }
    return out;
  }

  /**
   * Запис от мастъра. Без нова тайна остава старата; без стара — SECRET_REQUIRED. Тайната се шифрова с
   * AAD = ключа на настройката.
   */
  async put(
    key: SettingKey,
    value: Record<string, unknown>,
    secret: string | undefined,
    actorUserId: string,
  ): Promise<void> {
    const before = await this.db.platformSetting.findUnique({ where: { key } });
    let secretEnc: string | null = null;
    if (HAS_SECRET[key]) {
      const plain = secret?.trim() ? SECRET_SCHEMAS[key].safeParse(secret) : null;
      if (plain && !plain.success) throw new HttpError(400, 'BAD_SECRET');
      if (plain?.success) {
        if (key === 'firebase') {
          const sa = parseServiceAccount(plain.data);
          if (!sa) throw new HttpError(400, 'BAD_SERVICE_ACCOUNT');
          if (sa.project_id !== (value as { projectId?: string }).projectId) {
            throw new HttpError(400, 'PROJECT_MISMATCH');
          }
        }
        secretEnc = encryptSecret(plain.data, this.config.settingsKey, `setting:${key}`);
      } else if (before?.secretEnc) {
        secretEnc = before.secretEnc;
        if (key === 'firebase') {
          const sa = parseServiceAccount(this.open(key, before.secretEnc) ?? '');
          if (sa && sa.project_id !== (value as { projectId?: string }).projectId) {
            throw new HttpError(400, 'PROJECT_MISMATCH');
          }
        }
      } else {
        throw new HttpError(400, 'SECRET_REQUIRED');
      }
    }
    await this.db.platformSetting.upsert({
      where: { key },
      create: { key, value: value as object, secretEnc, updatedById: actorUserId },
      update: { value: value as object, secretEnc, updatedById: actorUserId },
    });
    this.invalidate();
  }

  async remove(key: SettingKey): Promise<boolean> {
    const gone = await this.db.platformSetting.deleteMany({ where: { key } });
    this.invalidate();
    return gone.count > 0;
  }

  /** Тайната — само тук и само за употреба; повредена (сменен SETTINGS_KEY) → null, като без настройка. */
  private open(key: SettingKey, enc: string): string | null {
    try {
      return decryptSecret(enc, this.config.settingsKey, `setting:${key}`);
    } catch {
      return null;
    }
  }

  private smtpOf(row: Row | undefined): SmtpConfig | null {
    if (!row?.secretEnc) return null;
    const v = SmtpValue.safeParse(row.value);
    const pass = this.open('smtp', row.secretEnc);
    if (!v.success || !pass) return null;
    return {
      host: v.data.host,
      port: v.data.port,
      user: v.data.user,
      pass,
      from: { email: v.data.fromEmail, name: v.data.fromName },
    };
  }

  private geocoderOf(row: Row | undefined): GeocoderConfig | null {
    if (!row?.secretEnc) return null;
    const apiKey = this.open('opencage', row.secretEnc);
    return apiKey ? { url: this.config.opencageUrl, apiKey } : null;
  }

  private osrmOf(row: Row | undefined): string | null {
    const v = row ? VALUE_SCHEMAS.osrm.safeParse(row.value) : null;
    // Стар запис с публичен адрес не получава координати (SPEC инв. 83, fail closed).
    return v?.success && isInternalUrl(v.data.url) ? v.data.url : null;
  }

  private firebaseOf(row: Row | undefined): FirebaseSettings | null {
    if (!row?.secretEnc) return null;
    const app = FirebaseValue.safeParse(row.value);
    const account = parseServiceAccount(this.open('firebase', row.secretEnc) ?? '');
    if (!app.success || !account) return null;
    return { account, app: app.data };
  }

  /** Файлът от средата се чете веднъж; без него — няма push. */
  private envFirebase(): Promise<FirebaseSettings | null> {
    const file = this.config.pushProvider === 'fcm' ? this.config.fcmServiceAccountFile : null;
    if (!file) return Promise.resolve(null);
    this.fileAccount ??= import('node:fs/promises')
      .then((fs) => fs.readFile(file, 'utf8'))
      .then((raw) => {
        const parsed: unknown = JSON.parse(raw);
        const account = parseServiceAccount(
          JSON.stringify({ type: 'service_account', ...(parsed as object) }),
        );
        return account ? { account, app: null } : null;
      })
      .catch(() => null);
    return this.fileAccount;
  }

  private async envStatus(): Promise<Record<SettingKey, SettingStatus>> {
    const none: SettingStatus = {
      source: 'none',
      value: null,
      secretSet: false,
      updatedAt: null,
      updatedBy: null,
    };
    const env = (value: Record<string, unknown>, secretSet: boolean): SettingStatus => ({
      ...none,
      source: 'env',
      value,
      secretSet,
    });
    const m = this.config.mail;
    const fb = await this.envFirebase();
    return {
      smtp: m
        ? env(
            {
              host: m.host,
              port: m.port,
              user: m.user,
              fromEmail: m.from.email,
              fromName: m.from.name,
            },
            true,
          )
        : none,
      opencage: this.config.routing.geocoder ? env({}, true) : none,
      osrm: this.config.routing.osrmUrl ? env({ url: this.config.routing.osrmUrl }, false) : none,
      firebase: fb ? env({ projectId: fb.account.project_id }, true) : none,
    };
  }
}
