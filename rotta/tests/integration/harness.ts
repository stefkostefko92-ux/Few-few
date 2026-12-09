import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { Writable } from 'node:stream';
import { PrismaClient } from '@prisma/client';
import { createApp } from '../../src/http/app.js';
import { createLogger } from '../../src/logger.js';
import type { AppConfig } from '../../src/config.js';
import type { AppDeps } from '../../src/http/deps.js';
import { hashPassword } from '../../src/auth/password.js';
import { encryptSecret } from '../../src/auth/crypto.js';
import { generateTotpSecret, totpCodeAt } from '../../src/auth/totp.js';
import type { Role } from '../../src/domain/roles.js';

/**
 * Интеграционните тестове вървят срещу истински PostgreSQL с приложени миграции. Само база, чието име
 * завършва на _test — таблиците се трият.
 */
export const DB_URL = process.env.TEST_DATABASE_URL ?? '';
export const enabled = /_test$/.test(new URL(DB_URL || 'postgresql://x/none').pathname);

export const ORIGIN = 'https://rotta.test';
const fake = (label: string): string => ['t', label, 'z'.repeat(40)].join('-');

export interface Harness {
  db: PrismaClient;
  base: string;
  config: AppConfig;
  logs: string[];
  /** Часовникът на сървъра (ако тестът подава свой) — TOTP кодът се смята по него. */
  now?: () => Date;
  close: () => Promise<void>;
}

export async function startHarness(
  over: Partial<AppConfig> = {},
  extra: Pick<AppDeps, 'mailerFactory' | 'push' | 'now' | 'orderModel'> = {},
): Promise<Harness> {
  const db = new PrismaClient({ datasourceUrl: DB_URL });
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(
    `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`,
  );
  const config: AppConfig = {
    officeJwtSecret: fake('office'),
    deviceJwtSecret: fake('device'),
    totpKey: Buffer.alloc(32, 3).toString('base64'),
    mediaKey: Buffer.alloc(32, 4).toString('base64'),
    settingsKey: Buffer.alloc(32, 5).toString('base64'),
    mediaDir: await mkdtemp(join(tmpdir(), 'rotta-media-')),
    appOrigin: ORIGIN,
    publicUrl: ORIGIN,
    cookieSecure: false,
    httpPort: 0,
    trustProxy: false,
    maxImageBytes: 15 * 1024 * 1024,
    maxImagePixels: 50_000_000,
    authRateLimit: 10_000,
    billingRateLimit: { quote: 10_000, checkout: 10_000, check: 10_000 },
    refreshRateLimit: 10_000,
    webDir: null,
    pushProvider: 'none',
    fcmServiceAccountFile: null,
    mail: null,
    routing: { osrmUrl: null, geocoder: null },
    appReleaseDir: null,
    maxApkBytes: 150 * 1024 * 1024,
    appPackage: 'eu.carbonstealth.rotta',
    opencageUrl: 'http://127.0.0.1:9/geocode/v1/json',
    fcmTokenUrl: 'http://127.0.0.1:9/token',
    fcmApiUrl: 'http://127.0.0.1:9/v1',
    revolutBase: { SANDBOX: 'http://127.0.0.1:9', PRODUCTION: 'http://127.0.0.1:9' },
    viesUrl: 'http://127.0.0.1:9',
    invoicetronicUrl: 'http://127.0.0.1:9/v1',
    webfleetUrl: 'http://127.0.0.1:9/extern',
    geotabUrl: 'http://127.0.0.1:9/apiv1',
    revolutTimeoutMs: 15_000,
    aiOrdersDailyLimit: 100,
    aiPlatformDailyLimit: 2000,
    ...over,
  };
  const logs: string[] = [];
  const stream = new Writable({
    write(chunk, _e, cb) {
      logs.push(String(chunk));
      cb();
    },
  });
  const app = createApp({ config, db, logger: createLogger(stream), ...extra });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address() as AddressInfo;
  return {
    db,
    base: `http://127.0.0.1:${port}`,
    config,
    logs,
    ...(extra.now ? { now: extra.now } : {}),
    close: async () => {
      await new Promise<void>((r) => server.close(() => r()));
      await db.$disconnect();
    },
  };
}

export interface SeedUser {
  id: string;
  email: string;
  password: string;
  totpSecret: string | null;
  membershipId: string | null;
}

export interface SeedCompany {
  id: string;
  users: Record<Exclude<Role, 'DRIVER' | 'PAYROLL'>, SeedUser>;
  driverUser: SeedUser;
  drivers: { id: string }[];
  vehicleId: string;
}

const NEEDS_TOTP: Role[] = ['OWNER', 'ADMIN'];

export async function createUser(
  h: Harness,
  email: string,
  opts: { totp?: boolean; platformAdmin?: boolean } = {},
): Promise<SeedUser> {
  const password = `pw-${email}-long`;
  const totpSecret = opts.totp ? generateTotpSecret() : null;
  const user = await h.db.user.create({
    data: {
      email,
      name: email.split('@')[0] ?? email,
      passwordHash: await hashPassword(password),
      totpSecretEnc: totpSecret ? encryptSecret(totpSecret, h.config.totpKey) : null,
      totpConfirmedAt: totpSecret ? new Date() : null,
      platformAdmin: opts.platformAdmin ?? false,
    },
  });
  return { id: user.id, email, password, totpSecret, membershipId: null };
}

export async function seedCompany(h: Harness, tag: string): Promise<SeedCompany> {
  const company = await h.db.company.create({ data: { name: `Trasporti ${tag}` } });
  const roles = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'] as const;
  const users = {} as Record<(typeof roles)[number], SeedUser>;
  for (const role of roles) {
    const u = await createUser(h, `${role.toLowerCase()}@${tag}.test`, {
      totp: NEEDS_TOTP.includes(role),
    });
    const m = await h.db.membership.create({ data: { userId: u.id, companyId: company.id, role } });
    users[role] = { ...u, membershipId: m.id };
  }
  const du = await createUser(h, `driver@${tag}.test`);
  const dm = await h.db.membership.create({
    data: { userId: du.id, companyId: company.id, role: 'DRIVER' },
  });
  const drivers = [];
  for (const n of [1, 2]) {
    drivers.push(
      await h.db.driver.create({
        data: { companyId: company.id, firstName: `Autista${n}`, lastName: tag },
      }),
    );
  }
  const vehicle = await h.db.vehicle.create({
    data: { companyId: company.id, plate: `FX${tag.toUpperCase()}1` },
  });
  return {
    id: company.id,
    users,
    driverUser: { ...du, membershipId: dm.id },
    drivers,
    vehicleId: vehicle.id,
  };
}

export interface Resp {
  status: number;
  json: Record<string, unknown>;
  headers: Headers;
  body: Buffer;
}

export async function call(
  h: Harness,
  method: string,
  path: string,
  opts: {
    cookie?: string;
    bearer?: string;
    body?: unknown;
    raw?: Buffer;
    type?: string;
    origin?: string | null;
  } = {},
): Promise<Resp> {
  const headers: Record<string, string> = {};
  if (opts.origin !== null) headers.origin = opts.origin ?? ORIGIN;
  if (opts.cookie) headers.cookie = opts.cookie;
  if (opts.bearer) headers.authorization = `Bearer ${opts.bearer}`;
  let body: Uint8Array | string | undefined;
  const bodyless = method === 'GET' || method === 'HEAD';
  if (bodyless) {
    // GET/HEAD нямат тяло — fetch би хвърлил и тестът би паднал по грешна причина.
  } else if (opts.raw) {
    headers['content-type'] = opts.type ?? 'application/octet-stream';
    body = new Uint8Array(opts.raw);
  } else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(h.base + path, { method, headers, body });
  const buf = Buffer.from(await res.arrayBuffer());
  let json: Record<string, unknown> = {};
  if ((res.headers.get('content-type') ?? '').includes('application/json')) {
    json = JSON.parse(buf.toString('utf8')) as Record<string, unknown>;
  }
  return { status: res.status, json, headers: res.headers, body: buf };
}

const cookieOf = (r: Resp): string => {
  const set = r.headers.get('set-cookie') ?? '';
  const m = /rotta_session=([^;]+)/.exec(set);
  if (!m) throw new Error(`няма бисквитка: ${r.status} ${JSON.stringify(r.json)}`);
  return `rotta_session=${m[1]}`;
};

/** Вход с парола и при нужда TOTP. Стъпката се нулира — всеки тест влиза наново в същите 30 s. */
export async function login(h: Harness, u: SeedUser, companyId?: string): Promise<string> {
  await h.db.user.update({ where: { id: u.id }, data: { totpLastStep: null } });
  const r = await call(h, 'POST', '/api/v1/auth/login', {
    body: { email: u.email, password: u.password, ...(companyId ? { companyId } : {}) },
  });
  if (r.json.status === 'OK') return cookieOf(r);
  if (r.json.status !== 'TOTP_REQUIRED' || !u.totpSecret) {
    throw new Error(`входът не мина: ${r.status} ${JSON.stringify(r.json)}`);
  }
  const code = totpCodeAt(u.totpSecret, Math.floor((h.now?.() ?? new Date()).getTime() / 30_000));
  const t = await call(h, 'POST', '/api/v1/auth/totp', {
    body: { challenge: r.json.challenge, code },
  });
  return cookieOf(t);
}

export const currentTotp = (u: SeedUser, at: Date = new Date()): string =>
  totpCodeAt(u.totpSecret ?? '', Math.floor(at.getTime() / 30_000));

export interface DeviceTokens {
  accessToken: string;
  refreshToken: string;
  deviceId: string;
}

export async function activateDevice(
  h: Harness,
  dispatcherCookie: string,
  driverId: string,
): Promise<DeviceTokens> {
  const c = await call(h, 'POST', `/api/v1/drivers/${driverId}/activation-code`, {
    cookie: dispatcherCookie,
  });
  if (c.status !== 201) throw new Error(`код: ${c.status} ${JSON.stringify(c.json)}`);
  const a = await call(h, 'POST', '/api/driver/v1/activate', {
    body: { code: c.json.code, label: 'Galaxy S24' },
    origin: null,
  });
  if (a.status !== 200) throw new Error(`активиране: ${a.status} ${JSON.stringify(a.json)}`);
  return a.json as unknown as DeviceTokens;
}

/** Активен GPS профил направо в базата — самият PUT се проверява в tracking.test.ts. */
/**
 * Кой вижда позициите и защо (SPEC инв. 18, 83). Новият профил е без роли и без път (privacy by default), затова
 * тестовете, които четат позиции, ги дават изрично: MANAGER и DISPATCHER, цел OPERATIONS, пътят по пробите.
 */
export interface PositionAccess {
  liveViewRoles?: ('OWNER' | 'ADMIN' | 'MANAGER' | 'DISPATCHER')[];
  accessPurposes?: ('OPERATIONS' | 'SAFETY' | 'ASSET' | 'CUSTOMER_CLAIM')[];
  routeView?: boolean;
  routeReconstruction?: boolean;
  disciplinaryUse?: boolean;
}

function accessData(over: PositionAccess) {
  const routeView = over.routeView ?? true;
  return {
    liveViewRoles: over.liveViewRoles ?? ['MANAGER', 'DISPATCHER'],
    accessPurposes: over.accessPurposes ?? ['OPERATIONS'],
    routeView,
    routeClause: routeView ? 'Accordo RSU 2026, art. 3' : null,
    routeReconstruction: over.routeReconstruction ?? false,
    disciplinaryUse: over.disciplinaryUse ?? false,
    disciplinarySince: over.disciplinaryUse ? new Date('2026-01-01T00:00:00Z') : null,
  };
}

export async function enableTracking(
  h: Harness,
  companyId: string,
  over: { samplingSeconds?: number; retentionDays?: number } & PositionAccess = {},
): Promise<void> {
  const data = {
    active: true,
    legalBasis: 'INL_AUTHORIZATION' as const,
    legalReference: 'INL-BO-2026-0001',
    legalDate: new Date('2026-10-01'),
    samplingSeconds: over.samplingSeconds ?? 300,
    samplingJustification:
      (over.samplingSeconds ?? 300) < 300 ? 'Test: consegne con finestre strette' : null,
    retentionDays: over.retentionDays ?? 30,
    ...accessData(over),
  };
  await h.db.complianceProfile.upsert({
    where: { companyId },
    create: { companyId, ...data },
    update: data,
  });
}

/** „Letta“ включена за фирмата (SPEC инв. 86), без повторен вход — само за тестовете. */
export async function enableReadReceipts(h: Harness, companyId: string): Promise<void> {
  await h.db.company.update({
    where: { id: companyId },
    data: { readReceiptsSince: new Date(), readReceiptsNoticeDate: new Date('2026-12-01') },
  });
}

/** Само правото да се четат позиции, без да се включва проследяването (профилът остава какъвто е). */
export async function allowPositions(
  h: Harness,
  companyId: string,
  over: PositionAccess = {},
): Promise<void> {
  const data = accessData(over);
  await h.db.complianceProfile.upsert({
    where: { companyId },
    create: { companyId, ...data },
    update: data,
  });
}

export async function createTrip(
  h: Harness,
  cookie: string,
  driverId: string,
  stops = 2,
): Promise<{ tripId: string; stopIds: string[] }> {
  const r = await call(h, 'POST', '/api/v1/trips', {
    cookie,
    body: {
      date: '2026-12-02',
      driverId,
      stops: Array.from({ length: stops }, (_, i) => ({
        kind: i === 0 ? 'PICKUP' : 'DELIVERY',
        name: `Cliente ${i + 1}`,
        address: `Via Roma ${i + 1}`,
        city: 'Bologna',
        expectedCents: i === stops - 1 ? 12_000 : undefined,
      })),
    },
  });
  if (r.status !== 201) throw new Error(`курс: ${r.status} ${JSON.stringify(r.json)}`);
  const trip = r.json.trip as { id: string; stops: { id: string }[] };
  return { tripId: trip.id, stopIds: trip.stops.map((s) => s.id) };
}
