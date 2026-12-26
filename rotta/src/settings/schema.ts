import { z } from 'zod';
import { SMTP_PORTS } from '../mail/smtp.js';

/**
 * Какво се настройва от мастър панела (SPEC инв. 63): нешифрованата част и тайната на всяка настройка.
 * Тайната никога не се връща — само дали я има.
 */

export const SETTING_KEYS = ['smtp', 'opencage', 'osrm', 'firebase', 'vertex'] as const;
export type SettingKey = (typeof SETTING_KEYS)[number];
export const isSettingKey = (v: unknown): v is SettingKey =>
  typeof v === 'string' && (SETTING_KEYS as readonly string[]).includes(v);

const host = z
  .string()
  .trim()
  .min(3)
  .max(253)
  .regex(/^[a-z0-9.-]+$/i);

export const SmtpValue = z.strictObject({
  host: host.default('smtp-relay.brevo.com'),
  port: z.union([z.literal(SMTP_PORTS[0]), z.literal(SMTP_PORTS[1]), z.literal(SMTP_PORTS[2])]),
  user: z.string().trim().min(1).max(254),
  fromEmail: z.email().max(254),
  fromName: z.string().trim().min(1).max(80),
});
export type SmtpValue = z.infer<typeof SmtpValue>;

export const OpenCageValue = z.strictObject({});
export const OsrmValue = z.strictObject({
  url: z.url({ protocol: /^https?$/ }).max(300),
});
export const FirebaseValue = z.strictObject({
  appId: z.string().regex(/^1:\d{6,20}:android:[0-9a-f]{8,40}$/),
  apiKey: z.string().regex(/^AIza[0-9A-Za-z_-]{30,40}$/),
  projectId: z.string().regex(/^[a-z][a-z0-9-]{4,29}$/),
  senderId: z.string().regex(/^\d{6,20}$/),
});
export type FirebaseValue = z.infer<typeof FirebaseValue>;
/** Vertex AI за поръчките от документи (SPEC инв. 108): само проектът — регионът е `eu`, не настройка. */
export const VertexValue = z.strictObject({
  projectId: z.string().regex(/^[a-z][a-z0-9-]{4,29}$/),
});

export const VALUE_SCHEMAS = {
  smtp: SmtpValue,
  opencage: OpenCageValue,
  osrm: OsrmValue,
  firebase: FirebaseValue,
  vertex: VertexValue,
} as const;

/** Коя настройка има тайна: OSRM е само адрес във вътрешната мрежа. */
export const HAS_SECRET: Record<SettingKey, boolean> = {
  smtp: true,
  opencage: true,
  osrm: false,
  firebase: true,
  vertex: true,
};

/** Тайната по вид: SMTP ключ, ключ на OpenCage, service account JSON на Firebase и на Vertex AI. */
export const SECRET_SCHEMAS: Record<SettingKey, z.ZodType<string>> = {
  smtp: z.string().trim().min(8).max(500),
  opencage: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{16,200}$/),
  osrm: z.string().max(0),
  firebase: z.string().max(20_000),
  vertex: z.string().max(20_000),
};

/** Service account на Google — какво трябва, за да вземем access token за FCM и за Vertex AI. */
export const ServiceAccount = z.object({
  type: z.literal('service_account'),
  project_id: z.string().min(1),
  client_email: z.email(),
  private_key: z.string().includes('PRIVATE KEY'),
});
export type ServiceAccount = z.infer<typeof ServiceAccount>;

export function parseServiceAccount(raw: string): ServiceAccount | null {
  try {
    const r = ServiceAccount.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

/** Повторният вход към всяка промяна. */
export const Reauth = z.strictObject({
  password: z.string().max(256).optional(),
  totpCode: z.string().max(10).optional(),
});
