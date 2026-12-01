import type { Role } from '@prisma/client';
import type { Audience } from '../retrieval/types.js';

/**
 * Матрицата на достъп (§12.4) като способности. Ролите не са стълба: инженерингът вижда
 * повече документи от поддръжката, но не управлява потребители; администраторът на клиента
 * управлява потребители, но не вижда вътрешна техническа документация (§12.4 „contenuti
 * tecnici solo se autorizzati dal ruolo“).
 */

export type Capability =
  | 'case:create'
  | 'case:readAll' // всички случаи на клиента (триаж); иначе — само свои/възложени
  | 'case:assign' // поемане на случай като оператор (FR-19)
  | 'chat:ask'
  | 'ticket:create'
  | 'feedback:create'
  | 'device:readAll' // всички табла на клиента; иначе — само на своята фирма
  | 'kb:manage' // качване, преглед, публикуване, отписване (§4.1); също бързите отговори (FR-20)
  | 'users:manage' // директория, роли, срокове, нулиране, права на субекта (FR-22/23/25)
  | 'audit:read'
  // KPI §16.1 — само агрегати по клиента, k-анонимни (без разбивка по човек).
  | 'kpi:read'
  // Работното пространство (§12.3). Операторът на платформата не е част от екипа на клиента —
  // няма разговори, присъствие и известия в него.
  | 'conversation:use' // участие в разговорите, в които е член; присъствие; известия
  | 'conversation:create' // нов DIRECT/GROUP — само персоналът; порталът само бива поканван
  | 'channel:create' // нов CHANNEL (PUBLIC/PRIVATE) — водещите екипи и администраторът
  // Изпълнени стъпки и човешко потвърждение (§11.2): техникът отбелязва и иска разрешение;
  // разрешава ДРУГ човек с роля по политиката на клиента (services/steps/policy.ts).
  | 'step:record'
  | 'step:approve'
  | 'policy:manage' // политиката за разрешенията (кой разрешава кой клас) — администраторът
  // Интеграцията с helpdesk (FR-09, §14.4): конекторът, тестът, дневникът на доставките.
  | 'integrations:manage'
  // Единният вход (OIDC / Entra ID, §12.4 „MFA federata e policy“): доставчик, домейни, режим.
  | 'sso:manage'
  /** Мастър панелът — платформените настройки (имейл, AI, марка, срокове); само PLATFORM_ADMIN. */
  | 'platform:settings'
  // Обратната връзка към знанието (FR-10, §11.3): персоналът предлага решен случай за знание;
  // опашката с предложенията е на отговорника за знанието (`kb:manage`), порталът не я вижда.
  | 'proposal:create';

/** Всички роли (за zod на входа: API, CLI, филтри). */
export const ROLES = [
  'PORTAL_TECHNICIAN',
  'INTERNAL_TECHNICIAN',
  'SUPPORT',
  'ENGINEERING',
  'KNOWLEDGE_OWNER',
  'TENANT_ADMIN',
  'PLATFORM_ADMIN',
] as const satisfies readonly Role[];

/** Видът на акаунта следва ролята: порталният техник е външен (фирма), всички други — вътрешни. */
export function kindForRole(role: Role): 'PORTAL' | 'INTERNAL' {
  return role === 'PORTAL_TECHNICIAN' ? 'PORTAL' : 'INTERNAL';
}

const TECH: readonly Capability[] = [
  'case:create',
  'chat:ask',
  'ticket:create',
  'feedback:create',
  'conversation:use',
  'step:record',
];
const STAFF_CHAT: readonly Capability[] = ['conversation:create', 'channel:create'];
/** Предложение „решен случай → знание“ — персоналът, който работи по случаите (§11.3). */
const STAFF_KB: readonly Capability[] = ['proposal:create'];

const CAPABILITIES: Record<Role, readonly Capability[]> = {
  PORTAL_TECHNICIAN: TECH,
  INTERNAL_TECHNICIAN: [...TECH, 'device:readAll', 'conversation:create'],
  SUPPORT: [
    ...TECH,
    'case:readAll',
    'case:assign',
    'device:readAll',
    'kpi:read',
    'step:approve',
    ...STAFF_CHAT,
    ...STAFF_KB,
  ],
  ENGINEERING: [
    ...TECH,
    'case:readAll',
    'case:assign',
    'device:readAll',
    'kpi:read',
    'step:approve',
    ...STAFF_CHAT,
    ...STAFF_KB,
  ],
  KNOWLEDGE_OWNER: [
    ...TECH,
    'case:readAll',
    'case:assign',
    'device:readAll',
    'kb:manage',
    'kpi:read',
    ...STAFF_CHAT,
    ...STAFF_KB,
  ],
  TENANT_ADMIN: [
    'case:readAll',
    'device:readAll',
    'users:manage',
    'audit:read',
    'kpi:read',
    'conversation:use',
    'policy:manage',
    'integrations:manage',
    'sso:manage',
    ...STAFF_CHAT,
  ],
  // Платформеният администратор управлява потребители САМО в своя клиент (по tenantId като всички):
  // клиентите на платформата се създават и спасяват от сървъра (cli/tenant.ts), не през уеб.
  PLATFORM_ADMIN: ['users:manage', 'audit:read', 'sso:manage', 'platform:settings'],
};

const AUDIENCES: Record<Role, readonly Audience[]> = {
  PORTAL_TECHNICIAN: ['PORTAL'],
  INTERNAL_TECHNICIAN: ['PORTAL', 'INTERNAL'],
  SUPPORT: ['PORTAL', 'INTERNAL'],
  ENGINEERING: ['PORTAL', 'INTERNAL', 'ENGINEERING'],
  KNOWLEDGE_OWNER: ['PORTAL', 'INTERNAL', 'ENGINEERING'],
  TENANT_ADMIN: ['PORTAL'],
  PLATFORM_ADMIN: [],
};

/**
 * Персоналът ТРЯБВА да има втори фактор (TOTP): без него до способностите си не стига. Техниците
 * (портални и вътрешни) — по желание; включен ли е, се иска при всеки вход.
 */
const MFA_REQUIRED: ReadonlySet<Role> = new Set<Role>([
  'SUPPORT',
  'ENGINEERING',
  'KNOWLEDGE_OWNER',
  'TENANT_ADMIN',
  'PLATFORM_ADMIN',
]);

export function mfaRequired(role: Role): boolean {
  return MFA_REQUIRED.has(role);
}

/**
 * Ранг за управлението на потребители: администраторът не дава роля над своята и не пипа акаунт
 * с по-висок ранг. Останалите роли са равни (0) — техническите права не са йерархия.
 */
export function roleRank(role: Role): number {
  return role === 'PLATFORM_ADMIN' ? 2 : role === 'TENANT_ADMIN' ? 1 : 0;
}

/** Способностите на ролята — UI ги ползва за навигацията (сървърът пак проверява всяко действие). */
export function capabilitiesFor(role: Role): readonly Capability[] {
  return CAPABILITIES[role];
}

export function can(role: Role, capability: Capability): boolean {
  return CAPABILITIES[role].includes(capability);
}

export function audiencesFor(role: Role): readonly Audience[] {
  return AUDIENCES[role];
}

/**
 * Аудиториите за търсене в конкретен случай: на питащия, но в портален случай — само PORTAL,
 * който и да пита (AC-18).
 */
export function caseAudiences(role: Role, portalCase: boolean): readonly Audience[] {
  const own = audiencesFor(role);
  return portalCase ? own.filter((a) => a === 'PORTAL') : own;
}

/** Читателят вижда AI отговор само ако има ВСИЧКИ аудитории, с които е търсено за него. */
export function coversAudiences(
  reader: readonly Audience[],
  message: readonly Audience[],
): boolean {
  return message.every((a) => reader.includes(a));
}

/** Код вместо съдържанието на AI отговор, търсен с по-широки аудитории от тези на читателя. */
export const AUDIENCE_WITHHELD = 'gate.audienceWithheld';
