import { test } from 'node:test';
import assert from 'node:assert/strict';
import { afterFailedLogin, MAX_FAILED_LOGINS } from '../src/auth/lockout.js';

const now = new Date('2026-12-02T08:00:00Z');
const min = (m: number): Date => new Date(now.getTime() + m * 60_000);

test('5 грешни опита → 15 мин; всяко следващо заключване е двойно, до 24 ч', () => {
  assert.equal(MAX_FAILED_LOGINS, 5);
  assert.deepEqual(afterFailedLogin({ failedLogins: 3, lockouts: 0 }, now), {
    failedLogins: 4,
    lockouts: 0,
    lockedUntil: null,
  });
  assert.deepEqual(afterFailedLogin({ failedLogins: 4, lockouts: 0 }, now), {
    failedLogins: 0,
    lockouts: 1,
    lockedUntil: min(15),
  });
  assert.deepEqual(afterFailedLogin({ failedLogins: 4, lockouts: 1 }, now).lockedUntil, min(30));
  assert.deepEqual(afterFailedLogin({ failedLogins: 4, lockouts: 20 }, now).lockedUntil, min(1440));
});
