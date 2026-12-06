import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { SmtpConfig } from './mail/smtp.js';
import { VIES_URL } from './billing/vies.js';
import { INVOICETRONIC_URL } from './sdi/invoicetronic.js';
import { GEOTAB_URL } from './telematics/geotab.js';
import { WEBFLEET_URL } from './telematics/webfleet.js';
import type { GeocoderConfig } from './routing/geocode.js';
import { isInternalUrl } from './routing/internal-url.js';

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
    /** Ключът на тайните от мастър панела (SPEC инв. 63) — SMTP, OpenCage, Firebase. */
    SETTINGS_KEY: base64Key,
    MEDIA_DIR: blank(z.string().min(1).default('./media')),
    APP_ORIGIN: z.url(),
    PUBLIC_URL: blank(z.url().optional()),
    COOKIE_SECURE: z.enum(['true', 'false']).default('true'),
    HTTP_PORT: blank(z.coerce.number().int().min(1).max(65535).default(4390)),
    // Затворено по подразбиране: без nginx отпред X-Forwarded-For е на клиента и заобикаля броенето по IP.
    // Compose го включва изрично (nginx на същата машина, портът е само на 127.0.0.1).
    TRUST_PROXY: z.enum(['true', 'false']).default('false'),
    /** Push е изключен по подразбиране (SPEC инв. 34); fcm — след решение на собственика. */
    PUSH_PROVIDER: blank(z.enum(['none', 'fcm']).default('none')),
    FCM_SERVICE_ACCOUNT_FILE: blank(z.string().min(1).optional()),
    /** Уебът за офиса; по подразбиране `web/` до компилирания сървър (`dist/web`). */
    WEB_DIR: blank(z.string().min(1).optional()),
    /**
     * Резервата за пощата (SPEC инв. 56, 63): SMTP на Brevo, докато мастър панелът няма своя настройка. Порт 2525
     * минава и там, където хостингът блокира 587.
     */
    SMTP_HOST: blank(z.string().min(3).default('smtp-relay.brevo.com')),
    SMTP_PORT: blank(
      z.coerce
        .number()
        .pipe(z.union([z.literal(2525), z.literal(587), z.literal(465)]))
        .default(2525),
    ),
    SMTP_USER: blank(z.string().min(1).optional()),
    SMTP_PASS: blank(z.string().min(8).optional()),
    MAIL_FROM: blank(z.email().optional()),
    MAIL_FROM_NAME: blank(z.string().trim().min(1).max(80).default('Rotta')),
    /** Км и време (SPEC инв. 59): собственият OSRM и геокодирането; без тях — изключено. */
    OSRM_URL: blank(
      z.url().refine(isInternalUrl, 'OSRM_URL — само вътрешен адрес (SPEC инв. 83)').optional(),
    ),
    OPENCAGE_API_KEY: blank(z.string().min(16).optional()),
    OPENCAGE_URL: blank(z.url().default('https://api.opencagedata.com/geocode/v1/json')),
    /** Изданието на приложението за обновяване от самото него (SPEC инв. 61). */
    APP_RELEASE_DIR: blank(z.string().min(1).optional()),
    /** Поръчки от документи (SPEC инв. 108): извличания на фирма за денонощие по Рим — пази разхода. */
    AI_ORDERS_DAILY_LIMIT: blank(z.coerce.number().int().min(1).max(10_000).default(100)),
    /** Същото за всички фирми заедно — пази разхода на платформата. */
    AI_PLATFORM_DAILY_LIMIT: blank(z.coerce.number().int().min(1).max(1_000_000).default(2000)),
  })
  .refine((e) => [e.SMTP_USER, e.SMTP_PASS, e.MAIL_FROM].filter(Boolean).length % 3 === 0, {
    message: 'SMTP_USER, SMTP_PASS и MAIL_FROM вървят заедно',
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
  /** Ключът (base64, 32 байта) на тайните от мастър панела. */
  settingsKey: string;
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
  /** Офертите, поръчките и проверките на плащане — на минута и на фирма (VIES и Revolut са общи, SPEC инв. 66). */
  billingRateLimit: { quote: number; checkout: number; check: number };
  /** Готовият уеб за офиса (`dist/web`); null — само API (разработка без билд). */
  webDir: string | null;
  /** Refresh на токените от един IP за 15 мин — отделно от входа, за шофьори зад общ IP (SPEC инв. 46). */
  refreshRateLimit: number;
  pushProvider: 'none' | 'fcm';
  fcmServiceAccountFile: string | null;
  /** SMTP от средата — резерва, докато мастър панелът няма своя настройка; null — няма. */
  mail: SmtpConfig | null;
  /** OSRM и OpenCage от средата (SPEC инв. 59) — резерва за мастър панела; null — изключено. */
  routing: { osrmUrl: string | null; geocoder: GeocoderConfig | null };
  /** Адресът на OpenCage и за ключа от мастър панела. */
  opencageUrl: string;
  /** Google OAuth и FCM HTTP v1 — константи; тестовете ги сменят с фалшиви. */
  fcmTokenUrl: string;
  fcmApiUrl: string;
  /** Revolut Merchant API по среда и VIES (SPEC инв. 66) — константи; тестовете ги сменят с фалшиви. */
  revolutBase: { SANDBOX: string; PRODUCTION: string };
  viesUrl: string;
  /**
   * Invoicetronic (SPEC инв. 106) — константа, не настройка от средата: ключът на фирмата отива само тук;
   * тестовете я сменят с фалшив сървър.
   */
  invoicetronicUrl: string;
  /** Телематиката (SPEC инв. 109) — константи: данните за вход на фирмата отиват само тук; тестовете ги сменят. */
  webfleetUrl: string;
  geotabUrl: string;
  /** Колко чака заявка към Revolut; поръчката няма Idempotency-Key, затова след таймаут се търси по reference. */
  revolutTimeoutMs: number;
  /** Папката с release.json и APK-то; null — няма обновяване от приложението. */
  appReleaseDir: string | null;
  /** Таванът на APK, качен от мастър панела (SPEC инв. 64). */
  maxApkBytes: number;
  /** applicationId на приложението за клиентите (`android/app/build.gradle.kts`); демото и debug — не. */
  appPackage: string;
  /** Извличания на поръчки от документи на фирма за денонощие (SPEC инв. 108). */
  aiOrdersDailyLimit: number;
  /** Извличанията на всички фирми заедно за денонощие (SPEC инв. 108). */
  aiPlatformDailyLimit: number;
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
    settingsKey: e.SETTINGS_KEY,
    mediaDir: e.MEDIA_DIR,
    appOrigin: new URL(e.APP_ORIGIN).origin,
    publicUrl: new URL(e.PUBLIC_URL ?? e.APP_ORIGIN).origin,
    cookieSecure: e.COOKIE_SECURE === 'true',
    httpPort: e.HTTP_PORT,
    trustProxy: e.TRUST_PROXY === 'true',
    maxImageBytes: 15 * 1024 * 1024,
    maxImagePixels: 50_000_000,
    authRateLimit: 30,
    billingRateLimit: { quote: 20, checkout: 10, check: 30 },
    refreshRateLimit: 600,
    webDir: webDirOf(e.WEB_DIR),
    pushProvider: e.PUSH_PROVIDER,
    fcmServiceAccountFile: e.FCM_SERVICE_ACCOUNT_FILE ?? null,
    mail:
      e.SMTP_USER && e.SMTP_PASS && e.MAIL_FROM
        ? {
            host: e.SMTP_HOST,
            port: e.SMTP_PORT,
            user: e.SMTP_USER,
            pass: e.SMTP_PASS,
            from: { email: e.MAIL_FROM, name: e.MAIL_FROM_NAME },
          }
        : null,
    routing: {
      osrmUrl: e.OSRM_URL ?? null,
      geocoder: e.OPENCAGE_API_KEY ? { url: e.OPENCAGE_URL, apiKey: e.OPENCAGE_API_KEY } : null,
    },
    appReleaseDir: e.APP_RELEASE_DIR ? resolve(e.APP_RELEASE_DIR) : null,
    maxApkBytes: 150 * 1024 * 1024,
    appPackage: 'eu.carbonstealth.rotta',
    opencageUrl: e.OPENCAGE_URL,
    fcmTokenUrl: 'https://oauth2.googleapis.com/token',
    fcmApiUrl: 'https://fcm.googleapis.com/v1',
    revolutBase: {
      SANDBOX: 'https://sandbox-merchant.revolut.com',
      PRODUCTION: 'https://merchant.revolut.com',
    },
    viesUrl: VIES_URL,
    invoicetronicUrl: INVOICETRONIC_URL,
    webfleetUrl: WEBFLEET_URL,
    geotabUrl: GEOTAB_URL,
    revolutTimeoutMs: 15_000,
    aiOrdersDailyLimit: e.AI_ORDERS_DAILY_LIMIT,
    aiPlatformDailyLimit: e.AI_PLATFORM_DAILY_LIMIT,
  };
}
