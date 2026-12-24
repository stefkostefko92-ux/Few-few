import { z } from 'zod';
import {
  accentOn,
  parseServiceAccount,
  RETENTION_BOUNDS,
  UPLOAD_HARD_MB,
  type RetentionField,
  type ServiceAccount,
  type UploadField,
} from './schema.js';

/**
 * Ефективните настройки на платформата: **панел > .env > подразбиране**, с източника на всяко
 * поле (docs/specs/platform-settings.md, AC-PS-03). Чиста функция — без база и без ключове;
 * изгледът за конзолата (`viewOf`) никога не носи тайна, само „зададена ли е“ и откъде.
 */

export type Source = 'panel' | 'env' | 'default';
export interface Field<T> {
  value: T;
  source: Source;
}

export type EmbeddingChoice = 'gemini-embedding-001' | 'off';

/** Стойностите от `.env` (вече проверени от config*.ts) — подразбирането под панела. */
export interface EnvDefaults {
  email: {
    apiKey: string;
    fromEmail: string;
    fromName: string;
    digestHour: number;
    delaySeconds: number;
  };
  ai: {
    projectId: string;
    region: string;
    model: string;
    embeddingModel: EmbeddingChoice;
    /** GOOGLE_APPLICATION_CREDENTIALS (ADC) — пътят, не съдържанието. */
    credentialsFile: string;
  };
  retention: {
    sessionDays: number;
    caseDays: number | null;
    directDays: number | null;
    groupDays: number | null;
    channelDays: number | null;
    notificationDays: number;
    presenceDays: number;
    metadataDays: number;
    proposalDays: number | null;
    auditDays: number;
  };
}

/** Записаното в панела: несекретните стойности (jsonb) + отворените тайни (само в паметта). */
export interface StoredSettings {
  values: unknown;
  secrets: Record<string, string>;
  version?: number;
}

export const DEFAULT_PRODUCT_NAME = 'ChatChat';
/** Акцентът на дизайн системата (посока A „Sala di controllo“) — 6.5:1 върху бяло. */
export const DEFAULT_ACCENT = '#0a6285';

/** Колоните на ретенцията в `.env` ↔ полетата на панела. */
export const RETENTION_ENV_KEY: Record<RetentionField, keyof EnvDefaults['retention']> = {
  retentionSessionDays: 'sessionDays',
  retentionCaseDays: 'caseDays',
  retentionDirectDays: 'directDays',
  retentionGroupDays: 'groupDays',
  retentionChannelDays: 'channelDays',
  retentionNotificationDays: 'notificationDays',
  retentionPresenceDays: 'presenceDays',
  retentionMetadataDays: 'metadataDays',
  retentionProposalDays: 'proposalDays',
  retentionAuditDays: 'auditDays',
};

export interface EffectiveSettings {
  version: number;
  email: {
    /** Реално включено: флагът + ключ + подател. */
    enabled: boolean;
    enabledFlag: Field<boolean>;
    apiKey: Field<string>;
    fromEmail: Field<string>;
    fromName: Field<string>;
  };
  ai: {
    /** Реално включено: флагът + проект. */
    enabled: boolean;
    enabledFlag: Field<boolean>;
    projectId: Field<string>;
    region: Field<string>;
    model: Field<string>;
    embeddingModel: Field<EmbeddingChoice>;
    serviceAccount: Field<ServiceAccount | null>;
    credentialsFile: string;
  };
  brand: {
    productName: Field<string>;
    accent: Field<string>;
    onAccent: '#000000' | '#ffffff';
    /** Версията на логото (за адреса `?v=`) или null — без лого. */
    logoVersion: number | null;
  };
  limits: {
    retention: Record<RetentionField, Field<number | null>>;
    uploadMb: Record<UploadField, Field<number>>;
    digestHour: Field<number>;
    emailDelayMinutes: Field<number>;
    /** Точното забавяне: от панела — минутите; от `.env` — секундите без закръгляне. */
    emailDelayMs: number;
  };
}

// Четенето на jsonb е снизходително: повредено/старо поле → пропуснато (пада към .env), никога срив.
const loose = <T extends z.ZodType>(t: T) => t.optional().catch(undefined);
const StoredValuesSchema = z
  .object({
    email: loose(
      z.object({
        enabled: loose(z.boolean()),
        fromEmail: loose(z.string()),
        fromName: loose(z.string()),
      }),
    ),
    ai: loose(
      z.object({
        enabled: loose(z.boolean()),
        projectId: loose(z.string()),
        region: loose(z.string()),
        model: loose(z.string()),
        embeddingModel: loose(z.enum(['gemini-embedding-001', 'off'])),
      }),
    ),
    brand: loose(
      z.object({
        productName: loose(z.string()),
        accent: loose(z.string()),
        logoVersion: loose(z.number().int()),
      }),
    ),
    limits: loose(z.record(z.string(), z.number().int())),
  })
  .catch({});

type StoredValues = z.infer<typeof StoredValuesSchema>;

export function parseStoredValues(raw: unknown): StoredValues {
  return StoredValuesSchema.parse(raw ?? {});
}

function pick<T>(panel: T | undefined, env: T, envSet: boolean, fallback: T): Field<T> {
  if (panel !== undefined) return { value: panel, source: 'panel' };
  if (envSet) return { value: env, source: 'env' };
  return { value: fallback, source: 'default' };
}

const fromEnv = <T>(value: T, isSet: boolean, fallback: T): Field<T> =>
  isSet ? { value, source: 'env' } : { value: fallback, source: 'default' };

export function resolveEffective(
  env: EnvDefaults,
  stored: StoredSettings | null,
): EffectiveSettings {
  const v = parseStoredValues(stored?.values);
  const secrets = stored?.secrets ?? {};

  // ── Имейл ──
  const apiKey: Field<string> = secrets.brevoApiKey
    ? { value: secrets.brevoApiKey, source: 'panel' }
    : fromEnv(env.email.apiKey, env.email.apiKey !== '', '');
  const fromEmail = pick(v.email?.fromEmail, env.email.fromEmail, env.email.fromEmail !== '', '');
  const fromName = pick(
    v.email?.fromName,
    env.email.fromName,
    env.email.fromName !== '',
    DEFAULT_PRODUCT_NAME,
  );
  const emailFlag = pick(v.email?.enabled, env.email.apiKey !== '', env.email.apiKey !== '', false);
  const emailOn =
    emailFlag.value && apiKey.value !== '' && z.email().safeParse(fromEmail.value).success;

  // ── AI ──
  const projectId = pick(v.ai?.projectId, env.ai.projectId, env.ai.projectId !== '', '');
  // Регионът, моделът и embeddings винаги имат стойност в `.env` (config.ts носи подразбирането).
  const region = pick(v.ai?.region, env.ai.region, true, env.ai.region);
  const model = pick(v.ai?.model, env.ai.model, true, env.ai.model);
  const embeddingModel = pick(
    v.ai?.embeddingModel,
    env.ai.embeddingModel,
    true,
    env.ai.embeddingModel,
  );
  const panelSa = secrets.gcpServiceAccount ? parseServiceAccount(secrets.gcpServiceAccount) : null;
  const serviceAccount: Field<ServiceAccount | null> = panelSa
    ? { value: panelSa, source: 'panel' }
    : { value: null, source: env.ai.credentialsFile !== '' ? 'env' : 'default' };
  const aiFlag = pick(v.ai?.enabled, env.ai.projectId !== '', env.ai.projectId !== '', false);

  // ── Марка ──
  const productName = pick(v.brand?.productName, DEFAULT_PRODUCT_NAME, false, DEFAULT_PRODUCT_NAME);
  const accent = pick(v.brand?.accent, DEFAULT_ACCENT, false, DEFAULT_ACCENT);

  // ── Срокове и тавани ──
  const limits = v.limits ?? {};
  const retention = {} as Record<RetentionField, Field<number | null>>;
  for (const field of Object.keys(RETENTION_BOUNDS) as RetentionField[]) {
    const panel = limits[field];
    const envValue = env.retention[RETENTION_ENV_KEY[field]];
    retention[field] =
      panel !== undefined
        ? { value: panel === 0 ? null : panel, source: 'panel' }
        : { value: envValue, source: 'env' };
  }
  const uploadMb = {} as Record<UploadField, Field<number>>;
  for (const field of Object.keys(UPLOAD_HARD_MB) as UploadField[]) {
    const panel = limits[field];
    uploadMb[field] =
      panel !== undefined
        ? { value: Math.min(panel, UPLOAD_HARD_MB[field]), source: 'panel' }
        : { value: UPLOAD_HARD_MB[field], source: 'default' };
  }
  const delayMinutes = Math.round(env.email.delaySeconds / 60);

  return {
    version: stored?.version ?? 0,
    email: { enabled: emailOn, enabledFlag: emailFlag, apiKey, fromEmail, fromName },
    ai: {
      enabled: aiFlag.value && projectId.value !== '',
      enabledFlag: aiFlag,
      projectId,
      region,
      model,
      embeddingModel,
      serviceAccount,
      credentialsFile: env.ai.credentialsFile,
    },
    brand: {
      productName,
      accent,
      onAccent: accentOn(accent.value),
      logoVersion: v.brand?.logoVersion ?? null,
    },
    limits: {
      retention,
      uploadMb,
      digestHour: pick(limits.digestHour, env.email.digestHour, true, env.email.digestHour),
      emailDelayMinutes: pick(limits.emailDelayMinutes, delayMinutes, true, delayMinutes),
      emailDelayMs:
        limits.emailDelayMinutes !== undefined
          ? limits.emailDelayMinutes * 60_000
          : env.email.delaySeconds * 1000,
    },
  };
}

// ── Изгледът за конзолата ────────────────────────────────────────────────────────────────────

export interface SecretView {
  set: boolean;
  source: Source;
}

const secretView = (f: Field<unknown>): SecretView => ({
  set: f.value !== '' && f.value !== null,
  source: f.source,
});

/** Без нито една тайна: ключовете — само `set` + източник; service account — само имейлът му. */
export function viewOf(eff: EffectiveSettings, available: boolean) {
  return {
    available,
    version: eff.version,
    email: {
      enabled: eff.email.enabled,
      enabledFlag: eff.email.enabledFlag,
      apiKey: secretView(eff.email.apiKey),
      fromEmail: eff.email.fromEmail,
      fromName: eff.email.fromName,
    },
    ai: {
      enabled: eff.ai.enabled,
      enabledFlag: eff.ai.enabledFlag,
      projectId: eff.ai.projectId,
      region: eff.ai.region,
      model: eff.ai.model,
      embeddingModel: eff.ai.embeddingModel,
      serviceAccount:
        eff.ai.serviceAccount.source === 'panel'
          ? { set: true, source: 'panel' as Source }
          : { set: eff.ai.serviceAccount.source === 'env', source: eff.ai.serviceAccount.source },
      serviceAccountEmail: eff.ai.serviceAccount.value?.clientEmail ?? null,
    },
    brand: {
      productName: eff.brand.productName,
      accent: eff.brand.accent,
      onAccent: eff.brand.onAccent,
      logo: eff.brand.logoVersion !== null,
    },
    limits: eff.limits,
  };
}

export type SettingsView = ReturnType<typeof viewOf>;
