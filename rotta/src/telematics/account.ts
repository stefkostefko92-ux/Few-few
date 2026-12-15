import type { TelematicsAccount } from '@prisma/client';
import { z } from 'zod';
import type { AppConfig } from '../config.js';
import { decryptSecret, encryptSecret } from '../auth/crypto.js';
import type { TelePosition, TeleUnit } from '../domain/telematics.js';
import type { Tx } from '../http/deps.js';
import { geotabPositions, geotabUnits, type GeotabSession } from './geotab.js';
import type { FetchDeps, Result } from './http.js';
import { webfleetPositions, webfleetUnits } from './webfleet.js';

/**
 * Акаунтът на фирмата при доставчика (SPEC инв. 109): данните за вход и сесията на Geotab — шифровани със
 * settingsKey, AAD = „<companyId>:telematics“ (записът не става за друга фирма). Разшифроват се само тук, само за
 * заявката; навън излизат само доставчикът, акаунтът или базата и потребителят.
 */

const aad = (companyId: string) => `${companyId}:telematics`;

const field = (max: number) => z.string().trim().min(1).max(max);
/** Паролата — без trim: интервалите са част от нея. */
const secret = z.string().min(1).max(256);

export const WebfleetLoginSchema = z.strictObject({
  // Basic Auth: потребителят не може да съдържа „:“ (RFC 7617).
  account: field(100),
  username: field(200).refine((v) => !v.includes(':'), 'colon'),
  password: secret,
  apiKey: field(200),
});
export const GeotabLoginSchema = z.strictObject({
  database: field(100),
  username: field(200),
  password: secret,
});

const Stored = z.discriminatedUnion('provider', [
  WebfleetLoginSchema.extend({ provider: z.literal('WEBFLEET') }),
  GeotabLoginSchema.extend({ provider: z.literal('GEOTAB') }),
]);
export type TelematicsLogin = z.infer<typeof Stored>;

const StoredSession = z.strictObject({
  server: z.string().url().max(300),
  sessionId: z.string().min(1).max(200),
});

export const sealLogin = (login: TelematicsLogin, settingsKey: string, companyId: string): string =>
  encryptSecret(JSON.stringify(login), settingsKey, aad(companyId));

export const sealSession = (s: GeotabSession, settingsKey: string, companyId: string): string =>
  encryptSecret(JSON.stringify(s), settingsKey, aad(companyId));

function openJson<T>(
  schema: z.ZodType<T>,
  enc: string,
  settingsKey: string,
  companyId: string,
): T | null {
  try {
    const parsed = schema.safeParse(JSON.parse(decryptSecret(enc, settingsKey, aad(companyId))));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Данните за вход; null — не се разшифроват (сменен ключ на сървъра, повреден запис) или са от друг доставчик. */
export function openLogin(account: TelematicsAccount, settingsKey: string): TelematicsLogin | null {
  const login = openJson(Stored, account.secretEnc, settingsKey, account.companyId);
  return login && login.provider === account.provider ? login : null;
}

export function openSession(account: TelematicsAccount, settingsKey: string): GeotabSession | null {
  if (!account.sessionEnc) return null;
  return openJson(StoredSession, account.sessionEnc, settingsKey, account.companyId);
}

/** Какво се показва: никога паролата, ключът или сесията. */
export function accountView(a: TelematicsAccount) {
  return {
    provider: a.provider,
    label: a.label,
    username: a.username,
    setAt: a.setAt.toISOString(),
    lastPollAt: a.lastPollAt?.toISOString() ?? null,
    lastOkAt: a.lastOkAt?.toISOString() ?? null,
    lastError: a.lastError,
    pausedAt: a.pausedAt?.toISOString() ?? null,
  };
}

/** Акаунтът или базата — името, което се показва и одитира. */
export const labelOf = (login: TelematicsLogin): string =>
  login.provider === 'WEBFLEET' ? login.account : login.database;

export interface ReadDeps extends FetchDeps {
  config: Pick<AppConfig, 'webfleetUrl' | 'geotabUrl'>;
}

/** Уредите (номер, име, регистрационен номер) — без позиции. */
export async function readUnits(
  d: ReadDeps,
  login: TelematicsLogin,
  session: GeotabSession | null,
): Promise<Result<{ units: TeleUnit[]; session: GeotabSession | null }>> {
  if (login.provider === 'WEBFLEET') {
    const r = await webfleetUnits(d.config.webfleetUrl, login, d);
    return r.ok ? { ok: true, value: { units: r.value, session: null } } : r;
  }
  return geotabUnits(d.config.geotabUrl, login, session, d);
}

/** Последните позиции на всички уреди на акаунта — филтърът по отворена сесия е у работника. */
export async function readPositions(
  d: ReadDeps,
  login: TelematicsLogin,
  session: GeotabSession | null,
): Promise<Result<{ positions: TelePosition[]; session: GeotabSession | null }>> {
  if (login.provider === 'WEBFLEET') {
    const r = await webfleetPositions(d.config.webfleetUrl, login, d);
    return r.ok ? { ok: true, value: { positions: r.value, session: null } } : r;
  }
  return geotabPositions(d.config.geotabUrl, login, session, d);
}

/**
 * Изключеният модул (инв. 109): акаунтът (входът и сесията) се трие, флагът в профила пада. Приетите позиции
 * остават до срока си.
 */
export async function dropTelematics(tx: Tx, companyId: string): Promise<void> {
  await tx.telematicsAccount.deleteMany({ where: { companyId } });
  await tx.complianceProfile.updateMany({
    where: { companyId },
    data: { telematicsPositions: false },
  });
}
