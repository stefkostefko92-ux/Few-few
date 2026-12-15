/**
 * Ролите във фирмата (SPEC.md, раздел 2). Платформеният админ не е тук: той е флаг на потребителя и до данни
 * на фирма стига само през SupportGrant (C1).
 */
export const ROLES = [
  'OWNER',
  'ADMIN',
  'MANAGER',
  'DISPATCHER',
  'DRIVER',
  'VIEWER',
  'PAYROLL',
] as const;
export type Role = (typeof ROLES)[number];

const RANK: Record<Role, number> = {
  OWNER: 6,
  ADMIN: 5,
  MANAGER: 4,
  DISPATCHER: 3,
  DRIVER: 2,
  VIEWER: 1,
  /** Консултантът по заплатите (SPEC инв. 91): ранг 0 — не минава нито една проверка `atLeast`. */
  PAYROLL: 0,
};

export const isRole = (v: unknown): v is Role =>
  typeof v === 'string' && (ROLES as readonly string[]).includes(v);

export function atLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min];
}

/** Шофьорът работи само от устройство — уебът е за офиса. */
export function canUseOffice(role: Role): boolean {
  return role !== 'DRIVER';
}

/**
 * Ролите, които искат втори фактор (SPEC инв. 4): входът минава през TOTP, а сесия без него не носи тези роли
 * (прегледът за сигурност 05.12.2026 — повишение или нова фирма след вход без TOTP).
 */
export const TOTP_ROLES: readonly Role[] = ['OWNER', 'ADMIN', 'PAYROLL'];

export const needsSecondFactor = (role: Role): boolean => TOTP_ROLES.includes(role);

/** OWNER дава всяка роля; ADMIN — само под своята; останалите — нищо (M1). */
export function canAssignRole(actor: Role, target: Role): boolean {
  if (actor === 'OWNER') return true;
  if (actor !== 'ADMIN') return false;
  return RANK[target] < RANK[actor];
}

export type MembershipChangeError = 'CANNOT_CHANGE_OWN_ROLE' | 'FORBIDDEN' | 'LAST_OWNER';

export interface MembershipChange {
  actorRole: Role;
  actorUserId: string;
  targetUserId: string;
  targetRole: Role;
  /** Новата роля; null значи махане от фирмата. */
  newRole: Role | null;
  ownerCount: number;
}

export function checkMembershipChange(c: MembershipChange): MembershipChangeError | null {
  if (c.actorUserId === c.targetUserId) {
    return c.newRole === null && c.targetRole === 'OWNER' && c.ownerCount <= 1
      ? 'LAST_OWNER'
      : 'CANNOT_CHANGE_OWN_ROLE';
  }
  if (!canAssignRole(c.actorRole, c.targetRole)) return 'FORBIDDEN';
  if (c.newRole !== null && !canAssignRole(c.actorRole, c.newRole)) return 'FORBIDDEN';
  const losesOwner = c.targetRole === 'OWNER' && c.newRole !== 'OWNER';
  if (losesOwner && c.ownerCount <= 1) return 'LAST_OWNER';
  return null;
}

/** Кой може изобщо да вижда позиции на живо — горната граница на профила (H4). */
export const LIVE_VIEW_ALLOWED: readonly Role[] = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'];

export function isValidLiveViewRoles(roles: readonly string[]): boolean {
  return roles.every((r) => (LIVE_VIEW_ALLOWED as readonly string[]).includes(r));
}
