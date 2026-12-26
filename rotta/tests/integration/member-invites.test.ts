import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Членство само със съгласие (SPEC инв. 44, прегледът за сигурност на 05.12.2026): ADMIN на фирма B не
 * закача чужд акаунт. Съществуващият акаунт получава покана и сам я приема или отказва. Отговорът не издава
 * дали имейлът има акаунт или е на шофьор, а името от друга фирма не стига до B.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const PASSWORD = 'Password-lunga-2026';

interface Invitation {
  id: string;
  company: { id: string; name: string };
  role: string;
}
interface PendingInvite {
  id: string;
  email: string;
  name: string;
  role: string;
}

describe('покани за членове със съгласие', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let adminB = '';

  const invite = (email: string, role = 'MANAGER', cookie = adminB) =>
    call(h, 'POST', '/api/v1/members', {
      cookie,
      body: { email, name: 'Nome scelto da B', role, password: PASSWORD },
    });
  const invitationsOf = async (cookie: string) =>
    (await call(h, 'GET', '/api/v1/me', { cookie })).json.invitations as Invitation[];
  const pendingInB = async () =>
    (await call(h, 'GET', '/api/v1/members', { cookie: adminB })).json.invites as PendingInvite[];
  const answer = (id: string, verb: 'accept' | 'decline', cookie: string) =>
    call(h, 'POST', `/api/v1/me/invitations/${id}/${verb}`, { cookie });
  const membershipIn = (userId: string, companyId: string) =>
    h.db.membership.findUnique({ where: { userId_companyId: { userId, companyId } } });

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    adminB = await login(h, B.users.ADMIN);
    await h.db.user.update({ where: { id: A.users.MANAGER.id }, data: { name: 'Mario Alfa' } });
    // Акаунтът на шофьора е свързан с шофьор (инв. 44).
    await h.db.driver.update({
      where: { id: A.drivers[1]!.id },
      data: { userId: A.driverUser.id },
    });
  });
  after(async () => {
    await h?.close();
  });

  test('44: нов, съществуващ и на шофьор — един и същ отговор; паролата е задължителна', async () => {
    const fresh = await invite('nuovo@beta.test');
    const existing = await invite(A.users.MANAGER.email);
    const driver = await invite(A.driverUser.email);
    for (const r of [fresh, existing, driver]) {
      assert.equal(r.status, 201, JSON.stringify(r.json));
      assert.deepEqual(Object.keys(r.json), ['id']);
    }
    const noPassword = await call(h, 'POST', '/api/v1/members', {
      cookie: adminB,
      body: { email: 'senza@beta.test', name: 'X', role: 'MANAGER' },
    });
    assert.equal(noPassword.status, 400);

    const created = await h.db.user.findUniqueOrThrow({ where: { email: 'nuovo@beta.test' } });
    assert.equal(
      (await membershipIn(created.id, B.id))?.role,
      'MANAGER',
      'нов акаунт — член веднага',
    );
    assert.equal(await membershipIn(A.users.MANAGER.id, B.id), null, 'съществуващ — само покана');
    assert.equal(await membershipIn(A.driverUser.id, B.id), null, 'на шофьор — само покана');

    const list = await call(h, 'GET', '/api/v1/members', { cookie: adminB });
    assert.ok(!JSON.stringify(list.json).includes('Mario Alfa'), 'името от A не стига до B');
    assert.deepEqual(
      (list.json.invites as PendingInvite[]).map((i) => [i.email, i.name]).sort(),
      [
        [A.driverUser.email, 'Nome scelto da B'],
        [A.users.MANAGER.email, 'Nome scelto da B'],
      ].sort(),
    );
    assert.equal(
      (await invite(A.users.MANAGER.email, 'DISPATCHER')).status,
      201,
      'повторна покана',
    );
    const again = (await pendingInB()).filter((i) => i.email === A.users.MANAGER.email);
    assert.deepEqual(
      again.map((i) => i.role),
      ['DISPATCHER'],
      'една покана, с последната роля',
    );
    const own = await invite(B.users.MANAGER.email);
    assert.equal(own.status, 409, 'вече член на B — ADMIN на B го вижда и без това');
    assert.equal((await invite(A.users.VIEWER.email, 'OWNER')).status, 403, 'ADMIN не кани OWNER');
    const audits = await h.db.auditLog.findMany({
      where: { companyId: B.id, action: 'member.invite' },
    });
    assert.equal(audits.length, 3);
  });

  test('44: приемането дава членство; чужда или изтекла покана → 404', async () => {
    const mgrA = await login(h, A.users.MANAGER);
    const [inv] = await invitationsOf(mgrA);
    assert.ok(inv);
    assert.deepEqual([inv.company.name, inv.role], ['Trasporti beta', 'DISPATCHER']);
    const other = await login(h, A.users.DISPATCHER);
    assert.equal((await answer(inv.id, 'accept', other)).status, 404, 'чужда покана');

    const ok = await answer(inv.id, 'accept', mgrA);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((await membershipIn(A.users.MANAGER.id, B.id))?.role, 'DISPATCHER');
    assert.equal(await h.db.memberInvite.count({ where: { id: inv.id } }), 0);
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: B.id, action: 'member.invite.accept' } }),
      1,
    );
    assert.equal((await answer(inv.id, 'accept', mgrA)).status, 404, 'втори път няма покана');
    const sw = await call(h, 'POST', '/api/v1/auth/company', {
      cookie: mgrA,
      body: { companyId: B.id },
    });
    assert.equal(sw.status, 200, 'новата фирма се избира веднага');

    await invite(A.users.VIEWER.email, 'VIEWER');
    const viewer = await login(h, A.users.VIEWER);
    const [late] = await invitationsOf(viewer);
    assert.ok(late);
    await h.db.memberInvite.update({
      where: { id: late.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    assert.deepEqual(await invitationsOf(viewer), [], 'изтекла не се показва');
    assert.equal((await answer(late.id, 'accept', viewer)).status, 404);
  });

  test('44: отказ от поканения, отмяна от ADMIN; чужда фирма не отменя', async () => {
    await invite(A.users.DISPATCHER.email, 'DISPATCHER');
    const disp = await login(h, A.users.DISPATCHER);
    const [inv] = await invitationsOf(disp);
    assert.ok(inv);
    assert.equal((await answer(inv.id, 'decline', disp)).status, 200);
    assert.equal(await membershipIn(A.users.DISPATCHER.id, B.id), null);
    assert.equal(await h.db.memberInvite.count({ where: { id: inv.id } }), 0);
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: B.id, action: 'member.invite.decline' } }),
      1,
    );

    await invite(A.users.OWNER.email, 'VIEWER');
    const pending = (await pendingInB()).find((i) => i.email === A.users.OWNER.email);
    assert.ok(pending);
    const cancel = (cookie: string) =>
      call(h, 'DELETE', `/api/v1/members/invites/${pending.id}`, { cookie });
    assert.equal((await cancel(await login(h, A.users.ADMIN))).status, 404, 'чужда фирма');
    assert.equal((await cancel(await login(h, B.users.MANAGER))).status, 403);
    assert.equal((await cancel(adminB)).status, 200);
    assert.deepEqual(await invitationsOf(await login(h, A.users.OWNER)), []);
    assert.equal(
      await h.db.auditLog.count({ where: { companyId: B.id, action: 'member.invite.cancel' } }),
      1,
    );
  });

  test('44: акаунтът на шофьор не влиза в офиса и с покана', async () => {
    const r = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.driverUser.email, password: A.driverUser.password },
    });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'NO_OFFICE_ACCESS');
  });

  test('44: акаунт без фирма влиза с поканата само за да отговори', async () => {
    const u = await createUser(h, 'libero@gamma.test');
    const first = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: u.email, password: u.password },
    });
    assert.equal(first.json.error, 'NO_OFFICE_ACCESS', 'без покана — без вход');
    await invite(u.email, 'DISPATCHER');
    const cookie = await login(h, u);
    const me = await call(h, 'GET', '/api/v1/me', { cookie });
    assert.equal(me.json.company, null);
    assert.equal((me.json.invitations as Invitation[]).length, 1);
    assert.equal((await call(h, 'GET', '/api/v1/trips', { cookie })).status, 404, 'без фирма');
    const [inv] = me.json.invitations as Invitation[];
    assert.equal((await answer(inv!.id, 'accept', cookie)).status, 200);
    const sw = await call(h, 'POST', '/api/v1/auth/company', { cookie, body: { companyId: B.id } });
    assert.equal(sw.status, 200);
  });

  test('91: консултантът по заплатите отговаря на покана', async () => {
    const u = await createUser(h, 'paghe@studio.test', { totp: true });
    await h.db.membership.create({ data: { userId: u.id, companyId: A.id, role: 'PAYROLL' } });
    await invite(u.email, 'VIEWER');
    const cookie = await login(h, u);
    const [inv] = await invitationsOf(cookie);
    assert.ok(inv);
    assert.equal((await answer(inv.id, 'accept', cookie)).status, 200);
    assert.equal((await membershipIn(u.id, B.id))?.role, 'VIEWER');
  });

  test('44: вече член на същата фирма → 409 ALREADY_MEMBER, без втора покана и без нова роля', async () => {
    const before = await membershipIn(B.users.MANAGER.id, B.id);
    const r = await invite(B.users.MANAGER.email, 'VIEWER');
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'ALREADY_MEMBER');
    assert.equal((await pendingInB()).filter((i) => i.email === B.users.MANAGER.email).length, 0);
    assert.equal((await membershipIn(B.users.MANAGER.id, B.id))?.role, before?.role);
  });
});
