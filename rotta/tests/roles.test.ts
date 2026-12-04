import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROLES,
  atLeast,
  canAssignRole,
  checkMembershipChange,
  canUseOffice,
  isValidLiveViewRoles,
  type Role,
} from '../src/domain/roles.js';

test('стълбата: OWNER > ADMIN > MANAGER > DISPATCHER > DRIVER > VIEWER', () => {
  // PAYROLL (инв. 91) е извън стълбата: ранг 0, само изрично позволените маршрути.
  assert.deepEqual(ROLES, [
    'OWNER',
    'ADMIN',
    'MANAGER',
    'DISPATCHER',
    'DRIVER',
    'VIEWER',
    'PAYROLL',
  ]);
  assert.ok(atLeast('OWNER', 'ADMIN'));
  assert.ok(atLeast('DISPATCHER', 'DISPATCHER'));
  assert.ok(!atLeast('VIEWER', 'DISPATCHER'));
  assert.ok(!atLeast('DRIVER', 'DISPATCHER'));
});

test('платформеният админ не е роля в стълбата (C1)', () => {
  assert.ok(!(ROLES as readonly string[]).includes('PLATFORM_ADMIN'));
});

test('DRIVER няма вход в уеба; всички останали роли имат', () => {
  assert.equal(canUseOffice('DRIVER'), false);
  for (const r of ROLES.filter((r) => r !== 'DRIVER')) assert.equal(canUseOffice(r), true);
});

test('матрица „кой дава коя роля“ (M1)', () => {
  const expected: Record<Role, Role[]> = {
    OWNER: ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'DRIVER', 'VIEWER', 'PAYROLL'],
    ADMIN: ['MANAGER', 'DISPATCHER', 'DRIVER', 'VIEWER', 'PAYROLL'],
    MANAGER: [],
    DISPATCHER: [],
    DRIVER: [],
    VIEWER: [],
    PAYROLL: [],
  };
  for (const actor of ROLES) {
    for (const target of ROLES) {
      assert.equal(
        canAssignRole(actor, target),
        expected[actor].includes(target),
        `${actor} → ${target}`,
      );
    }
  }
});

test('91: PAYROLL е под VIEWER — не минава нито една проверка по ранг', () => {
  for (const r of ROLES) assert.equal(atLeast('PAYROLL', r), r === 'PAYROLL', r);
});

test('своята роля не се сменя; последният OWNER не се маха (M1)', () => {
  assert.equal(
    checkMembershipChange({
      actorRole: 'OWNER',
      actorUserId: 'u1',
      targetUserId: 'u1',
      targetRole: 'OWNER',
      newRole: 'ADMIN',
      ownerCount: 2,
    }),
    'CANNOT_CHANGE_OWN_ROLE',
  );
  assert.equal(
    checkMembershipChange({
      actorRole: 'OWNER',
      actorUserId: 'u1',
      targetUserId: 'u2',
      targetRole: 'OWNER',
      newRole: null,
      ownerCount: 1,
    }),
    'LAST_OWNER',
  );
  assert.equal(
    checkMembershipChange({
      actorRole: 'OWNER',
      actorUserId: 'u1',
      targetUserId: 'u2',
      targetRole: 'OWNER',
      newRole: 'ADMIN',
      ownerCount: 2,
    }),
    null,
  );
});

test('ADMIN не пипа OWNER или друг ADMIN', () => {
  for (const targetRole of ['OWNER', 'ADMIN'] as const) {
    assert.equal(
      checkMembershipChange({
        actorRole: 'ADMIN',
        actorUserId: 'a',
        targetUserId: 'b',
        targetRole,
        newRole: 'VIEWER',
        ownerCount: 1,
      }),
      'FORBIDDEN',
    );
  }
  assert.equal(
    checkMembershipChange({
      actorRole: 'ADMIN',
      actorUserId: 'a',
      targetUserId: 'b',
      targetRole: 'DISPATCHER',
      newRole: 'ADMIN',
      ownerCount: 1,
    }),
    'FORBIDDEN',
  );
});

test('liveViewRoles: само OWNER, ADMIN, MANAGER, DISPATCHER (H4)', () => {
  assert.ok(isValidLiveViewRoles(['MANAGER', 'DISPATCHER']));
  assert.ok(isValidLiveViewRoles([]));
  assert.ok(!isValidLiveViewRoles(['MANAGER', 'VIEWER']));
  assert.ok(!isValidLiveViewRoles(['DRIVER']));
});
