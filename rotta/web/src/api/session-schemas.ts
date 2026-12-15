import { z } from 'zod';

/** Входът и сесията в /api/v1: ролята, езикът, темата и /me (сървър src/http/routes/auth.ts и me.ts). */

const id = z.string();

export const ROLES = [
  'OWNER',
  'ADMIN',
  'MANAGER',
  'DISPATCHER',
  'DRIVER',
  'VIEWER',
  'PAYROLL',
] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;

export const Locale = z.enum(['it', 'en', 'bg']);
export type Locale = z.infer<typeof Locale>;
export const Theme = z.enum(['light', 'dark', 'system']);
export type Theme = z.infer<typeof Theme>;

/** Защо офисът чете позиции — затвореният списък (SPEC инв. 83); OWNER избира позволените в правилата. */
export const ACCESS_PURPOSES = ['OPERATIONS', 'SAFETY', 'ASSET', 'CUSTOMER_CLAIM'] as const;
export const AccessPurpose = z.enum(ACCESS_PURPOSES);
export type AccessPurpose = z.infer<typeof AccessPurpose>;

export const Company = z.object({
  id,
  name: z.string(),
  /** Абонаментът (SPEC инв. 65) — само за активната фирма в /me. */
  subscription: z
    .object({
      kind: z.enum(['unlimited', 'trial', 'active', 'expired']),
      until: z.string().nullable(),
      maxDrivers: z.number().nullable(),
      drivers: z.number(),
    })
    .optional(),
  /** „Letta“ (SPEC инв. 86): знаците в курса се показват само при включена настройка. */
  readReceipts: z.boolean().optional(),
});
/** Покана за членство в друга фирма (SPEC инв. 97) — приема я само самият човек. */
export const Invitation = z.object({
  id,
  role: Role,
  expiresAt: z.string(),
  company: z.object({ id, name: z.string() }),
});
export type Invitation = z.infer<typeof Invitation>;

export const Me = z.object({
  user: z.object({ id, name: z.string(), email: z.string() }),
  company: Company.nullable(),
  companies: z.array(Company),
  role: Role.nullable(),
  platformAdmin: z.boolean(),
  support: z.object({ includePositions: z.boolean(), includeFiles: z.boolean() }).nullable(),
  /**
   * GPS на фирмата (SPEC инв. 80, 83): включен ли е, вижда ли този вход позициите и пътя, с какви цели. Липсващо
   * поле от стар сървър → затворено (без път, без цели).
   */
  tracking: z
    .object({
      active: z.boolean(),
      live: z.boolean(),
      route: z.boolean().default(false),
      reconstruction: z.boolean().default(false),
      purposes: z.array(AccessPurpose).default([]),
      disciplinaryUse: z.boolean().default(false),
    })
    .nullable()
    .optional(),
  /** Presenze (SPEC инв. 91): включен ли е модулът; стар сървър без полето → изключен. */
  // Отсъствията (инв. 92) — табът „Assenze“ и знакът „Assente“ в „Piano“; командировките (инв. 93) — в месеца.
  payroll: z
    .object({
      enabled: z.boolean(),
      absences: z.boolean().default(false),
      trasferte: z.boolean().default(false),
    })
    .nullable()
    .optional(),
  /** alertSound — звукът при сигнал от шофьор (SPEC инв. 81); стар сървър без полето → със звук. */
  prefs: z.object({ locale: Locale, theme: Theme, alertSound: z.boolean().optional() }),
  /** Стар сървър без полето → няма покани. */
  invitations: z.array(Invitation).default([]),
});
export type Me = z.infer<typeof Me>;

export const LoginAnswer = z.discriminatedUnion('status', [
  z.object({ status: z.literal('OK') }),
  z.object({ status: z.literal('TOTP_REQUIRED'), challenge: z.string() }),
  z.object({ status: z.literal('TOTP_SETUP'), challenge: z.string(), otpauthUri: z.string() }),
]);
export type LoginAnswer = z.infer<typeof LoginAnswer>;
export const Ok = z.object({ ok: z.literal(true) }).or(z.object({ status: z.literal('OK') }));
