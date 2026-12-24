import type { PrismaClient } from '@prisma/client';
import { SecretError, type SecretKeyring } from '../integrations/secrets.js';
import {
  parseStoredValues,
  resolveEffective,
  type EffectiveSettings,
  type EnvDefaults,
} from './effective.js';
import { SECRET_FIELDS, type Section } from './schema.js';
import { openPlatformSecrets, sealPlatformSecrets } from './seal.js';

/**
 * Единственият доставчик на платформените настройки (docs/specs/platform-settings.md): изпращачът
 * на писма, AI, ретенцията, таваните и марката четат от `get()`, никога директно `.env` след старта.
 * Процесът, който записва, вижда промяната веднага; другите (инстанции, worker, CLI) — при
 * следващата евтина проверка на `version` (`watch`, по подразбиране 15 s, AC-PS-14).
 *
 * Таблиците са под RLS без политика — пише и чете само системната роля, след проверката на
 * правата в рутера. Без SETTINGS_KEK записаното в базата не се ползва: важи `.env`, панелът е само
 * за четене (AC-PS-04).
 */

const ROW_ID = 'platform';
export const LOGO_KEY = 'logo';

/** Полето-тайна в API ↔ ключът в шифрования запис. */
const SECRET_KEY: Record<string, string> = {
  apiKey: 'brevoApiKey',
  serviceAccount: 'gcpServiceAccount',
};

export interface ChangeSummary {
  fields: string[];
  secretsChanged: string[];
  secretsCleared: string[];
  /** Тайните не се отвориха (изгубен/сменен SETTINGS_KEK) и този запис ги изчисти. */
  secretsUnreadable: boolean;
}

/** Одитът се пише в СЪЩАТА транзакция като промяната — няма промяна без следа. */
export type AuditInTx = (tx: Tx, summary: ChangeSummary) => Promise<void>;

/** Отказ след сливането с текущото (напр. включване без ключ) — 422 с код и полета. */
export class PlatformRejection extends Error {
  constructor(
    readonly code: string,
    readonly fields: string[],
  ) {
    super(`настройката е отказана: ${code}`);
    this.name = 'PlatformRejection';
  }
}

export class SettingsUnavailableError extends Error {
  constructor() {
    super('SETTINGS_KEK липсва — панелът е само за четене');
    this.name = 'SettingsUnavailableError';
  }
}

export interface LogoAsset {
  mime: string;
  bytes: Buffer;
  sha256: string;
  width: number;
  height: number;
}

type Logger = { warn: (o: object, m: string) => void };

interface Row {
  values: unknown;
  secrets: string | null;
  version: number;
}

type Values = Record<string, Record<string, unknown>>;
type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export class PlatformConfigProvider {
  private current: EffectiveSettings;
  private timer: NodeJS.Timeout | null = null;
  private logoCache: { version: number; asset: LogoAsset | null } | null = null;

  constructor(
    private readonly opts: {
      system: PrismaClient;
      keyring: SecretKeyring | null;
      env: EnvDefaults;
      logger?: Logger;
    },
  ) {
    this.current = resolveEffective(opts.env, null);
  }

  /** Може ли панелът да записва (има SETTINGS_KEK). */
  get available(): boolean {
    return this.opts.keyring !== null;
  }

  get version(): number {
    return this.current.version;
  }

  get(): EffectiveSettings {
    return this.current;
  }

  /** Чете реда наново. Повредени/нечетими тайни → без тях (важи `.env`), с предупреждение. */
  async refresh(): Promise<void> {
    if (!this.opts.keyring) {
      this.current = resolveEffective(this.opts.env, null);
      return;
    }
    const row = await this.opts.system.platformSettings.findUnique({ where: { id: ROW_ID } });
    this.apply(row);
  }

  /** Евтината проверка на версията — презарежда само при промяна. */
  async checkVersion(): Promise<boolean> {
    if (!this.opts.keyring) return false;
    const row = await this.opts.system.platformSettings.findUnique({
      where: { id: ROW_ID },
      select: { version: true },
    });
    if ((row?.version ?? 0) === this.current.version) return false;
    await this.refresh();
    return true;
  }

  /** Периодичната проверка за другите процеси (worker, други инстанции). */
  watch(seconds: number): void {
    if (this.timer || seconds <= 0 || !this.opts.keyring) return;
    this.timer = setInterval(() => {
      this.checkVersion().catch((err: unknown) =>
        this.opts.logger?.warn(
          { errName: err instanceof Error ? err.name : 'unknown' },
          'проверката на платформените настройки',
        ),
      );
    }, seconds * 1000);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * `monotonic` — след собствен запис: два паралелни записа в един процес може да завършат в
   * обратен ред; по-старата версия не връща паметта назад (четенето от базата е авторитетно).
   */
  private apply(row: Row | null, monotonic = false): void {
    if (monotonic && row && row.version < this.current.version) return;
    let secrets: Record<string, string> = {};
    if (row?.secrets && this.opts.keyring) {
      try {
        secrets = openPlatformSecrets(this.opts.keyring, row.secrets);
      } catch (err) {
        // Без съдържание: само причината (непознат ключ след ротация / повреден запис).
        this.opts.logger?.warn(
          { reason: err instanceof SecretError ? err.reason : 'unknown' },
          'тайните на мастър панела не се отварят — важи .env',
        );
      }
    }
    this.current = resolveEffective(
      this.opts.env,
      row ? { values: row.values, secrets, version: row.version } : null,
    );
  }

  /**
   * Записва проверен раздел (`validateSection` вече е минал): несекретното — в `values`,
   * тайните — шифровани; `null` трие полето (връща към `.env`). Редът се заключва (две конзоли
   * едновременно не губят промяна), версията расте. `guard` вижда ефективното СЛЕД сливането.
   */
  async update(
    section: Section,
    patch: Record<string, unknown>,
    actorId: string,
    guard?: (next: EffectiveSettings) => PlatformRejection | null,
    audit?: AuditInTx,
  ): Promise<ChangeSummary> {
    const keyring = this.opts.keyring;
    if (!keyring) throw new SettingsUnavailableError();
    const summary: ChangeSummary = {
      fields: [],
      secretsChanged: [],
      secretsCleared: [],
      secretsUnreadable: false,
    };
    const row = await this.opts.system.$transaction(async (tx) => {
      const locked = await lockRow(tx);
      const values = parseStoredValues(locked.values) as Values;
      const opened = this.openOrDrop(keyring, locked.secrets);
      const secrets = opened ?? {};
      summary.secretsUnreadable = opened === null;
      const part: Record<string, unknown> = { ...(values[section] ?? {}) };
      for (const [field, value] of Object.entries(patch)) {
        if (value === undefined) continue;
        if (SECRET_FIELDS[section].includes(field)) {
          const key = SECRET_KEY[field] as string;
          if (value === null) {
            if (key in secrets) summary.secretsCleared.push(field);
            delete secrets[key];
          } else {
            secrets[key] = String(value);
            summary.secretsChanged.push(field);
          }
          continue;
        }
        summary.fields.push(field);
        if (value === null) delete part[field];
        else part[field] = value;
      }
      values[section] = part;
      const sealed = Object.keys(secrets).length > 0 ? sealPlatformSecrets(keyring, secrets) : null;
      const next = resolveEffective(this.opts.env, { values, secrets, version: locked.version });
      const rejection = guard?.(next) ?? null;
      if (rejection) throw rejection;
      const written = await tx.platformSettings.update({
        where: { id: ROW_ID },
        data: {
          values: values as object,
          secrets: sealed,
          version: { increment: 1 },
          updatedById: actorId,
        },
      });
      await audit?.(tx, summary);
      return written;
    });
    this.apply(row, true);
    return summary;
  }

  /**
   * При запис: нечетимите тайни (изгубен/сменен SETTINGS_KEK) отпадат — иначе панелът не би могъл да
   * се оправи. Ключът на Brevo и service account-ът се въвеждат наново (DEPLOY.md).
   */
  private openOrDrop(keyring: SecretKeyring, sealed: string | null): Record<string, string> | null {
    if (!sealed) return {};
    try {
      return openPlatformSecrets(keyring, sealed);
    } catch (err) {
      this.opts.logger?.warn(
        { reason: err instanceof SecretError ? err.reason : 'unknown' },
        'тайните на мастър панела не се отварят — записът продължава без тях',
      );
      return null;
    }
  }

  /** Логото: записва (или маха при null) и вдига версията — адресът `?v=` се сменя. */
  async setLogo(asset: LogoAsset | null, actorId: string, audit?: AuditInTx): Promise<void> {
    if (!this.opts.keyring) throw new SettingsUnavailableError();
    const row = await this.opts.system.$transaction(async (tx) => {
      const locked = await lockRow(tx);
      const values = parseStoredValues(locked.values) as Values;
      const brand: Record<string, unknown> = { ...(values.brand ?? {}) };
      if (asset) {
        // Prisma иска Uint8Array върху собствен ArrayBuffer (не върху общия пул на Buffer).
        const data = { ...asset, bytes: new Uint8Array(asset.bytes) };
        await tx.platformAsset.upsert({
          where: { key: LOGO_KEY },
          create: { key: LOGO_KEY, ...data },
          update: data,
        });
        brand.logoVersion = locked.version + 1;
      } else {
        await tx.platformAsset.deleteMany({ where: { key: LOGO_KEY } });
        delete brand.logoVersion;
      }
      values.brand = brand;
      const written = await tx.platformSettings.update({
        where: { id: ROW_ID },
        data: { values: values as object, version: { increment: 1 }, updatedById: actorId },
      });
      await audit?.(tx, {
        fields: ['logo'],
        secretsChanged: [],
        secretsCleared: [],
        secretsUnreadable: false,
      });
      return written;
    });
    this.apply(row, true);
  }

  /** Логото за публичния адрес — от паметта, докато версията не се смени. */
  async logo(): Promise<LogoAsset | null> {
    const version = this.current.brand.logoVersion;
    if (version === null) return null;
    if (this.logoCache?.version === version) return this.logoCache.asset;
    const row = await this.opts.system.platformAsset.findUnique({ where: { key: LOGO_KEY } });
    const asset = row
      ? {
          mime: row.mime,
          bytes: Buffer.from(row.bytes),
          sha256: row.sha256,
          width: row.width,
          height: row.height,
        }
      : null;
    this.logoCache = { version, asset };
    return asset;
  }
}

/** Редът винаги съществува след това; `FOR UPDATE` сериализира записите. */
async function lockRow(tx: Tx): Promise<Row> {
  await tx.$executeRaw`
    INSERT INTO "PlatformSettings" ("id", "values", "version", "updatedAt")
    VALUES (${ROW_ID}, '{}'::jsonb, 1, now())
    ON CONFLICT ("id") DO NOTHING`;
  const rows = await tx.$queryRaw<Row[]>`
    SELECT "values", "secrets", "version" FROM "PlatformSettings" WHERE "id" = ${ROW_ID} FOR UPDATE`;
  const row = rows[0];
  if (!row) throw new Error('PlatformSettings: редът липсва след вмъкването');
  return row;
}
