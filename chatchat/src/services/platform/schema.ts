import { z } from 'zod';
import { EU_REGION } from '../../config.js';
import { MAX_BYTES } from '../filetype.js';

/**
 * Проверките на мастър панела (docs/specs/platform-settings.md) — всеки раздел е строг обект
 * (непознато поле → отказ); `null` = „върни към .env/подразбирането“. Грешката носи код и имената
 * на полетата, никога стойност (може да е тайна).
 */

export const SECTIONS = ['email', 'ai', 'brand', 'limits'] as const;
export type Section = (typeof SECTIONS)[number];

export function isSection(v: string): v is Section {
  return (SECTIONS as readonly string[]).includes(v);
}

export type ValidationCode =
  | 'invalid_input'
  | 'invalid_secret'
  | 'brevo_smtp_key'
  | 'region_not_eu'
  | 'invalid_service_account'
  | 'accent_low_contrast'
  | 'limit_out_of_range';

export type Validation =
  | { ok: true; patch: Record<string, unknown> }
  | { ok: false; code: ValidationCode; fields: string[] };

// ── Brevo ────────────────────────────────────────────────────────────────────────────────────

/** API ключ на Brevo (`xkeysib-…`); SMTP ключът (`xsmtpsib-…`) не работи с HTTPS API-то. */
export function brevoKeyProblem(key: string): 'brevo_smtp_key' | 'invalid_secret' | null {
  if (/^xsmtpsib-/.test(key)) return 'brevo_smtp_key';
  return /^xkeysib-[A-Za-z0-9-]{20,200}$/.test(key) ? null : 'invalid_secret';
}

// ── Vertex ───────────────────────────────────────────────────────────────────────────────────

export interface ServiceAccount {
  clientEmail: string;
  privateKey: string;
  projectId: string | null;
}

const SERVICE_ACCOUNT_MAX = 16 * 1024;
/** PEM обвивка (заглавие и край); съдържанието проверява Google при „Провери връзката“. */
const PEM_ARMOR =
  /^-----BEGIN [A-Z ]{3,40}-----\n[A-Za-z0-9+/=\n]+\n-----END [A-Z ]{3,40}-----\n?$/;

const ServiceAccountSchema = z.object({
  type: z.literal('service_account'),
  client_email: z.email().max(254),
  private_key: z.string().max(8192).regex(PEM_ARMOR),
  project_id: z.string().max(64).optional(),
});

/** JSON ключът на service account → само полетата, които клиентът към Vertex ползва; иначе null. */
export function parseServiceAccount(text: string): ServiceAccount | null {
  if (Buffer.byteLength(text, 'utf8') > SERVICE_ACCOUNT_MAX) return null;
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  const parsed = ServiceAccountSchema.safeParse(raw);
  if (!parsed.success) return null;
  return {
    clientEmail: parsed.data.client_email,
    privateKey: parsed.data.private_key,
    projectId: parsed.data.project_id ?? null,
  };
}

// ── Цветът на марката ────────────────────────────────────────────────────────────────────────

const HEX = /^#[0-9a-fA-F]{6}$/;

function luminance(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/** Контрастът по WCAG 2.x между два цвята `#RRGGBB`. */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Текстът върху акцента — черен или бял, по-контрастният (винаги ≥ 4.5:1). */
export function accentOn(accent: string): '#000000' | '#ffffff' {
  return contrast(accent, '#000000') >= contrast(accent, '#ffffff') ? '#000000' : '#ffffff';
}

/** WCAG 1.4.11: бутони, фокус и връзки трябва да се виждат върху светлия фон (≥ 3:1). */
export const ACCENT_MIN_CONTRAST = 3;

// ── Сроковете и таваните ─────────────────────────────────────────────────────────────────────

const MB = 1024 * 1024;

/** Твърдите тавани на кода (и на nginx) — панелът може само да ги намали. */
export const UPLOAD_HARD_MB = {
  uploadPhotoMb: MAX_BYTES.PHOTO / MB,
  uploadLogMb: MAX_BYTES.LOG / MB,
  uploadDocumentMb: MAX_BYTES.DOCUMENT / MB,
} as const;

/** Границите са същите като в `.env` (config-retention.ts); `optional` → 0 = „не се трие“. */
export const RETENTION_BOUNDS = {
  retentionSessionDays: { min: 1, max: 3650, optional: false },
  retentionCaseDays: { min: 30, max: 3650, optional: true },
  retentionDirectDays: { min: 7, max: 3650, optional: true },
  retentionGroupDays: { min: 7, max: 3650, optional: true },
  retentionChannelDays: { min: 7, max: 3650, optional: true },
  retentionNotificationDays: { min: 1, max: 3650, optional: false },
  retentionPresenceDays: { min: 1, max: 90, optional: false },
  retentionMetadataDays: { min: 7, max: 3650, optional: false },
  retentionProposalDays: { min: 30, max: 3650, optional: true },
  retentionAuditDays: { min: 365, max: 36500, optional: false },
} as const;

export type RetentionField = keyof typeof RETENTION_BOUNDS;
export type UploadField = keyof typeof UPLOAD_HARD_MB;

function days(b: { min: number; max: number; optional: boolean }) {
  const range = z.number().int().min(b.min).max(b.max);
  return (b.optional ? z.union([z.literal(0), range]) : range).nullable().optional();
}

// ── Разделите ────────────────────────────────────────────────────────────────────────────────

const noControl = (s: string) => !/[\u0000-\u001f\u007f]/.test(s);

const EmailSection = z.strictObject({
  enabled: z.boolean().optional(),
  fromEmail: z.email().max(254).nullable().optional(),
  fromName: z.string().trim().min(1).max(80).refine(noControl).nullable().optional(),
  apiKey: z.string().max(300).nullable().optional(),
});

const AiSection = z.strictObject({
  enabled: z.boolean().optional(),
  projectId: z
    .string()
    .regex(/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/)
    .nullable()
    .optional(),
  region: z.string().max(40).nullable().optional(),
  model: z
    .string()
    .regex(/^claude-[a-z0-9.-]{1,60}$/)
    .nullable()
    .optional(),
  embeddingModel: z.enum(['gemini-embedding-001', 'off']).nullable().optional(),
  serviceAccount: z.string().nullable().optional(),
});

const BrandSection = z.strictObject({
  productName: z.string().trim().min(1).max(40).refine(noControl).nullable().optional(),
  accent: z.string().regex(HEX).nullable().optional(),
});

const uploadMb = (max: number) => z.number().int().min(1).max(max).nullable().optional();

const LimitsSection = z.strictObject({
  retentionSessionDays: days(RETENTION_BOUNDS.retentionSessionDays),
  retentionCaseDays: days(RETENTION_BOUNDS.retentionCaseDays),
  retentionDirectDays: days(RETENTION_BOUNDS.retentionDirectDays),
  retentionGroupDays: days(RETENTION_BOUNDS.retentionGroupDays),
  retentionChannelDays: days(RETENTION_BOUNDS.retentionChannelDays),
  retentionNotificationDays: days(RETENTION_BOUNDS.retentionNotificationDays),
  retentionPresenceDays: days(RETENTION_BOUNDS.retentionPresenceDays),
  retentionMetadataDays: days(RETENTION_BOUNDS.retentionMetadataDays),
  retentionProposalDays: days(RETENTION_BOUNDS.retentionProposalDays),
  retentionAuditDays: days(RETENTION_BOUNDS.retentionAuditDays),
  uploadPhotoMb: uploadMb(UPLOAD_HARD_MB.uploadPhotoMb),
  uploadLogMb: uploadMb(UPLOAD_HARD_MB.uploadLogMb),
  uploadDocumentMb: uploadMb(UPLOAD_HARD_MB.uploadDocumentMb),
  digestHour: z.number().int().min(0).max(23).nullable().optional(),
  emailDelayMinutes: z.number().int().min(0).max(1440).nullable().optional(),
});

const SCHEMAS = { email: EmailSection, ai: AiSection, brand: BrandSection, limits: LimitsSection };

const fail = (code: ValidationCode, fields: string[]): Validation => ({ ok: false, code, fields });

/** Проверката на един раздел: първо формата (zod), после правилата с отделен код. */
export function validateSection(section: Section, body: unknown): Validation {
  const parsed = SCHEMAS[section].safeParse(body ?? {});
  if (!parsed.success) {
    const fields = [
      ...new Set(
        parsed.error.issues.flatMap((i) =>
          i.code === 'unrecognized_keys' ? i.keys : [String(i.path[0] ?? '')],
        ),
      ),
    ].filter((f) => f !== '');
    if (section === 'limits' && fields.some((f) => f in UPLOAD_HARD_MB)) {
      return fail('limit_out_of_range', fields);
    }
    if (section === 'ai' && fields.length === 1 && fields[0] === 'region') {
      return fail('region_not_eu', fields);
    }
    return fail('invalid_input', fields);
  }
  const patch: Record<string, unknown> = { ...parsed.data };
  if (section === 'email' && typeof patch.apiKey === 'string') {
    const problem = brevoKeyProblem(patch.apiKey);
    if (problem) return fail(problem, ['apiKey']);
  }
  if (section === 'ai') {
    if (typeof patch.region === 'string' && !EU_REGION.test(patch.region)) {
      return fail('region_not_eu', ['region']);
    }
    if (typeof patch.serviceAccount === 'string' && !parseServiceAccount(patch.serviceAccount)) {
      return fail('invalid_service_account', ['serviceAccount']);
    }
  }
  if (section === 'brand' && typeof patch.accent === 'string') {
    const accent = patch.accent.toLowerCase();
    if (contrast(accent, '#ffffff') < ACCENT_MIN_CONTRAST) {
      return fail('accent_low_contrast', ['accent']);
    }
    patch.accent = accent;
  }
  return { ok: true, patch };
}

/** Полетата-тайни по раздел (само за запис; в базата — шифровани). */
export const SECRET_FIELDS: Record<Section, readonly string[]> = {
  email: ['apiKey'],
  ai: ['serviceAccount'],
  brand: [],
  limits: [],
};
