/** Заключване на акаунта (SPEC инв. 5): 5 грешни опита → 15 мин, всяко следващо двойно, до 24 ч. */

export const MAX_FAILED_LOGINS = 5;
const BASE_MINUTES = 15;
const MAX_MINUTES = 24 * 60;

export interface LockoutState {
  failedLogins: number;
  lockouts: number;
}

export interface LockoutUpdate extends LockoutState {
  lockedUntil: Date | null;
}

export function afterFailedLogin(s: LockoutState, now: Date): LockoutUpdate {
  const failed = s.failedLogins + 1;
  if (failed < MAX_FAILED_LOGINS) {
    return { failedLogins: failed, lockouts: s.lockouts, lockedUntil: null };
  }
  const minutes = Math.min(BASE_MINUTES * 2 ** Math.min(s.lockouts, 16), MAX_MINUTES);
  return {
    failedLogins: 0,
    lockouts: s.lockouts + 1,
    lockedUntil: new Date(now.getTime() + minutes * 60_000),
  };
}
