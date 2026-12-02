import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { MailConfig } from './mail/brevo.js';
import type { GeocoderConfig } from './routing/geocode.js';

const base64Key = z
  .string()
  .refine((v) => Buffer.from(v, 'base64').length === 32, 'трябва да е 32 байта в base64');

/** docker-compose подава `${X:-}` като празен низ — той значи „няма стойност“. */
const blank = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => (v === '' ? undefined : v), schema);

const EnvSchema = z
  .object({
    DATABASE_URL: z.string().startsWith('postgresql://'),
    OFFICE_JWT_SECRET: z.string().min(32),
    DEVICE_JWT_SECRET: z.string().min(32),
    TOTP_KEY: base64Key,
    MEDIA_KEY: base64Key,
    MEDIA_DIR: blank(z.string().min(1).default('./media')),
    APP_ORIGIN: z.url(),
    PUBLIC_URL: blank(z.url().optional()),
    COOKIE_SECURE: z.enum(['true', 'false']).default('true'),
    HTTP_PORT: blank(z.coerce.number().int().min(1).max(65535).default(4390)),
    TRUST_PROXY: z.enum(['true', 'false']).default('true'),
    /** Push е изключен по подразбиране (SPEC инв. 34); fcm — след решение на собственика. */
    PUSH_PROVIDER: blank(z.enum(['none', 'fcm']).default('none')),
    FCM_SERVICE_ACCOUNT_FILE: blank(z.string().min(1).optional()),
    /** Уебът за офиса; по подразбиране `web/` до компилирания сървър (`dist/web`). */
    WEB_DIR: blank(z.string().min(1).optional()),
    /** POD по имейл (SPEC инв. 56): без ключ и подател имейли не тръгват. */
    BREVO_API_KEY: blank(z.string().min(16).optional()),
    MAIL_FROM: blank(z.email().optional()),
    MAIL_FROM_NAME: blank(z.string().trim().min(1).max(80).default('Rotta')),
    /** Км и време (SPEC инв. 59): собственият OSRM и геокодирането; без тях — изключено. */
    OSRM_URL: blank(z.url().optional()),
    OPENCAGE_API_KEY: blank(z.string().min(16).optional()),
    OPENCAGE_URL: blank(z.url().default('https://api.opencagedata.com/geocode/v1/json')),
    /** Изданието на приложението за обновяване от самото него (SPEC инв. 61). */
    APP_RELEASE_DIR: blank(z.string().min(1).optional()),
  })
  .refine((e) => Boolean(e.BREVO_API_KEY) === Boolean(e.MAIL_FROM), {
    message: 'BREVO_API_KEY и MAIL_FROM вървят заедно',
    path: ['MAIL_FROM'],
  })
  .refine((e) => e.PUSH_PROVIDER !== 'fcm' || Boolean(e.FCM_SERVICE_ACCOUNT_FILE), {
    message: 'PUSH_PROVIDER=fcm иска FCM_SERVICE_ACCOUNT_FILE',
    path: ['FCM_SERVICE_ACCOUNT_FILE'],
  })
  .refine((e) => e.OFFICE_JWT_SECRET !== e.DEVICE_JWT_SECRET, {
    message: 'тайните на офиса и на устройствата трябва да са различни',
    path: ['DEVICE_JWT_SECRET'],
  });

export interface AppConfig {
  officeJwtSecret: string;
  deviceJwtSecret: string;
  /** Ключът (base64, 32 байта) на TOTP тайните в базата. */
  totpKey: string;
  /** Главният ключ (base64, 32 байта) на файловете; от него HKDF вади ключ по фирма. */
  mediaKey: string;
  mediaDir: string;
  appOrigin: string;
  /** Адресът за линковете към клиентите; по подразбиране APP_ORIGIN. */
  publicUrl: string;
  cookieSecure: boolean;
  httpPort: number;
  trustProxy: boolean;
  maxImageBytes: number;
  maxImagePixels: number;
  /** Заявки към входа и активирането от един IP за 15 мин. */
  authRateLimit: number;
  /** Готовият уеб за офиса (`dist/web`); null — само API (разработка без билд). */
  webDir: string | null;
  /** Refresh на токените от един IP за 15 мин — отделно от входа, за шофьори зад общ IP (SPEC инв. 46). */
  refreshRateLimit: number;
  pushProvider: 'none' | 'fcm';
  fcmServiceAccountFile: string | null;
  /** Brevo за POD по имейл; null — изключено. */
  mail: MailConfig | null;
  /** OSRM и OpenCage (SPEC инв. 59); null — изключено. */
  routing: { osrmUrl: string | null; geocoder: GeocoderConfig | null };
  /** Папката с release.json и APK-то; null — няма обновяване от приложението. */
  appReleaseDir: string | null;
}

/** Папката на уеба, само ако в нея има index.html (SPEC инв. 49). */
function webDirOf(explicit: string | undefined): string | null {
  const dir = explicit ? resolve(explicit) : join(dirname(fileURLToPath(import.meta.url)), 'web');
  return existsSync(join(dir, 'index.html')) ? dir : null;
}

/** Конфигурацията от средата; тайните идват само от сървъра (mode 600), никога от репото. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const e = EnvSchema.parse(env);
  return {
    officeJwtSecret: e.OFFICE_JWT_SECRET,
    deviceJwtSecret: e.DEVICE_JWT_SECRET,
    totpKey: e.TOTP_KEY,
    mediaKey: e.MEDIA_KEY,
    mediaDir: e.MEDIA_DIR,
    appOrigin: new URL(e.APP_ORIGIN).origin,
    publicUrl: new URL(e.PUBLIC_URL ?? e.APP_ORIGIN).origin,
    cookieSecure: e.COOKIE_SECURE === 'true',
    httpPort: e.HTTP_PORT,
    trustProxy: e.TRUST_PROXY === 'true',
    maxImageBytes: 15 * 1024 * 1024,
    maxImagePixels: 50_000_000,
    authRateLimit: 30,
    refreshRateLimit: 600,
    webDir: webDirOf(e.WEB_DIR),
    pushProvider: e.PUSH_PROVIDER,
    fcmServiceAccountFile: e.FCM_SERVICE_ACCOUNT_FILE ?? null,
    mail:
      e.BREVO_API_KEY && e.MAIL_FROM
        ? { apiKey: e.BREVO_API_KEY, from: { email: e.MAIL_FROM, name: e.MAIL_FROM_NAME } }
        : null,
    routing: {
      osrmUrl: e.OSRM_URL ?? null,
      geocoder: e.OPENCAGE_API_KEY ? { url: e.OPENCAGE_URL, apiKey: e.OPENCAGE_API_KEY } : null,
    },
    appReleaseDir: e.APP_RELEASE_DIR ? resolve(e.APP_RELEASE_DIR) : null,
  };
}
