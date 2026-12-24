import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  activateDevice,
  createTrip,
  currentTotp,
  allowPositions,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('офис: вход, роли, наематели (критерии 1–4, 9, 12)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let platform: SeedUser;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    platform = await createUser(h, 'support@carbonstealth.test', {
      totp: true,
      platformAdmin: true,
    });
  });
  after(async () => {
    await h?.close();
  });

  test('12: /health връща 503, когато базата не отговаря', async () => {
    const { PrismaClient } = await import('@prisma/client');
    const { createApp } = await import('../../src/http/app.js');
    const { createLogger } = await import('../../src/logger.js');
    const { Writable } = await import('node:stream');
    const dead = new PrismaClient({ datasourceUrl: 'postgresql://x:y@127.0.0.1:1/none' });
    const app = createApp({
      config: h.config,
      db: dead,
      logger: createLogger(new Writable({ write: (_c, _e, cb) => cb() })),
    });
    const server = await new Promise<import('node:http').Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as import('node:net').AddressInfo).port;
    const res = await fetch(`http://127.0.0.1:${port}/health`);
    assert.equal(res.status, 503);
    assert.deepEqual(await res.json(), { ok: false, app: 'rotta' });
    await new Promise<void>((r) => server.close(() => r()));
  });

  test('4: бисквитката — HttpOnly, SameSite=Strict, 12 ч, път /', async () => {
    await h.db.user.update({ where: { id: A.users.VIEWER.id }, data: { totpLastStep: null } });
    const r = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.users.VIEWER.email, password: A.users.VIEWER.password },
    });
    const set = r.headers.get('set-cookie') ?? '';
    assert.match(set, /HttpOnly/i);
    assert.match(set, /SameSite=Strict/i);
    assert.match(set, /Max-Age=43200/i);
    assert.match(set, /Path=\//);
  });

  test('4: OWNER без записан TOTP получава настройка, не сесия', async () => {
    const u = await createUser(h, 'newowner@alfa.test');
    await h.db.membership.create({ data: { userId: u.id, companyId: B.id, role: 'OWNER' } });
    const r = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: u.email, password: u.password },
    });
    assert.equal(r.json.status, 'TOTP_SETUP');
    assert.match(String(r.json.otpauthUri), /^otpauth:\/\/totp\//);
    assert.equal(r.headers.get('set-cookie'), null);
  });

  test('12: /health и заглавките на сигурността', async () => {
    const r = await call(h, 'GET', '/health');
    assert.equal(r.status, 200);
    assert.deepEqual(r.json, { ok: true, app: 'rotta' });
    assert.ok(r.headers.get('content-security-policy'));
    assert.ok(r.headers.get('strict-transport-security'));
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('x-robots-tag') ?? '', /noindex/);
    const s = await call(h, 'GET', '/.well-known/security.txt');
    assert.equal(s.status, 200);
    assert.match(s.body.toString(), /Contact:/);
  });

  test('4: обща грешка за непознат имейл и грешна парола', async () => {
    const a = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: 'nobody@x.test', password: 'whatever-long-1' },
    });
    const b = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.users.VIEWER.email, password: 'wrong-password-1' },
    });
    assert.equal(a.status, 401);
    assert.deepEqual(a.json, b.json);
    assert.equal(b.status, 401);
  });

  test('4: 5 грешни опита заключват — и верната парола не минава', async () => {
    const u = await createUser(h, 'lock@alfa.test');
    await h.db.membership.create({ data: { userId: u.id, companyId: A.id, role: 'VIEWER' } });
    for (let i = 0; i < 5; i++) {
      await call(h, 'POST', '/api/v1/auth/login', {
        body: { email: u.email, password: 'wrong-password-1' },
      });
    }
    const r = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: u.email, password: u.password },
    });
    assert.equal(r.status, 401);
    assert.equal(r.json.error, 'INVALID_CREDENTIALS');
  });

  test('4: OWNER без TOTP няма сесия; кодът не минава два пъти', async () => {
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const r = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.users.OWNER.email, password: A.users.OWNER.password },
    });
    assert.equal(r.json.status, 'TOTP_REQUIRED');
    assert.equal(r.headers.get('set-cookie'), null, 'без бисквитка преди втория фактор');
    const code = currentTotp(A.users.OWNER);
    const ok = await call(h, 'POST', '/api/v1/auth/totp', {
      body: { challenge: r.json.challenge, code },
    });
    assert.equal(ok.status, 200);
    const again = await call(h, 'POST', '/api/v1/auth/totp', {
      body: { challenge: r.json.challenge, code },
    });
    assert.equal(again.status, 401, 'повторен код');
  });

  test('4: DRIVER няма вход в уеба', async () => {
    const r = await call(h, 'POST', '/api/v1/auth/login', {
      body: { email: A.driverUser.email, password: A.driverUser.password },
    });
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'NO_OFFICE_ACCESS');
  });

  test('4: изход и смяна на паролата обезсилват старите сесии', async () => {
    const u = await createUser(h, 'pw@alfa.test');
    await h.db.membership.create({ data: { userId: u.id, companyId: A.id, role: 'DISPATCHER' } });
    const c1 = await login(h, u);
    assert.equal((await call(h, 'GET', '/api/v1/me', { cookie: c1 })).status, 200);
    const ch = await call(h, 'POST', '/api/v1/auth/password', {
      cookie: c1,
      body: { currentPassword: u.password, newPassword: 'a-brand-new-password' },
    });
    assert.equal(ch.status, 200);
    assert.equal((await call(h, 'GET', '/api/v1/me', { cookie: c1 })).status, 401);
    const c2 = await login(h, { ...u, password: 'a-brand-new-password' });
    await call(h, 'POST', '/api/v1/auth/logout', { cookie: c2 });
    assert.equal((await call(h, 'GET', '/api/v1/me', { cookie: c2 })).status, 401);
  });

  test('4: токен на устройство в бисквитката → 401 (H1); POST без нашия Origin → 403', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const dev = await activateDevice(h, disp, A.drivers[0]!.id);
    const r = await call(h, 'GET', '/api/v1/me', { cookie: `rotta_session=${dev.accessToken}` });
    assert.equal(r.status, 401);
    const noOrigin = await call(h, 'POST', '/api/v1/trips', {
      cookie: disp,
      origin: null,
      body: { date: '2026-12-02' },
    });
    assert.equal(noOrigin.status, 403);
  });

  test('3: матрица маршрут × роля', async () => {
    // Позициите виждат ролите от профила (инв. 18, 83) — тук MANAGER и DISPATCHER, както в профила.
    await allowPositions(h, A.id);
    const cookies: Record<string, string> = {};
    for (const role of ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'] as const) {
      cookies[role] = await login(h, A.users[role]);
    }
    const all = ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER', 'VIEWER'];
    const matrix: [string, string, unknown, string[]][] = [
      ['GET', '/api/v1/trips', undefined, all],
      [
        'POST',
        '/api/v1/trips',
        { date: '2026-12-02' },
        ['OWNER', 'ADMIN', 'MANAGER', 'DISPATCHER'],
      ],
      ['GET', '/api/v1/drivers', undefined, all],
      ['POST', '/api/v1/drivers', { firstName: 'N', lastName: 'M' }, ['OWNER', 'ADMIN', 'MANAGER']],
      ['GET', '/api/v1/members', undefined, ['OWNER', 'ADMIN']],
      ['GET', '/api/v1/audit', undefined, ['OWNER', 'ADMIN']],
      ['GET', '/api/v1/live?purpose=OPERATIONS', undefined, ['MANAGER', 'DISPATCHER']],
      ['POST', '/api/v1/exports', {}, ['OWNER']],
      ['GET', '/api/v1/compliance-profile', undefined, ['OWNER', 'ADMIN', 'MANAGER']],
    ];
    for (const [method, path, body, allowed] of matrix) {
      for (const role of all) {
        const r = await call(h, method, path, { cookie: cookies[role], body });
        if (allowed.includes(role)) {
          assert.ok(r.status >= 200 && r.status < 300, `${role} ${method} ${path}: ${r.status}`);
        } else {
          assert.equal(r.status, 403, `${role} ${method} ${path} трябва да е 403`);
        }
      }
    }
  });

  test('3: даване на роли — правилата (M1)', async () => {
    const owner = await login(h, A.users.OWNER);
    const admin = await login(h, A.users.ADMIN);
    const mgr = A.users.MANAGER.membershipId!;
    const r1 = await call(h, 'PATCH', `/api/v1/members/${mgr}`, {
      cookie: admin,
      body: { role: 'OWNER' },
    });
    assert.equal(r1.status, 403, 'ADMIN не прави OWNER');
    const r2 = await call(h, 'PATCH', `/api/v1/members/${A.users.OWNER.membershipId}`, {
      cookie: owner,
      body: { role: 'ADMIN' },
    });
    assert.equal(r2.status, 409);
    assert.equal(r2.json.error, 'CANNOT_CHANGE_OWN_ROLE');
    const r3 = await call(h, 'DELETE', `/api/v1/members/${A.users.OWNER.membershipId}`, {
      cookie: owner,
    });
    assert.equal(r3.status, 409);
    assert.equal(r3.json.error, 'LAST_OWNER');
  });

  test('3: понижен → 403 още на следващата заявка; изваден → 404 (C2)', async () => {
    const owner = await login(h, A.users.OWNER);
    const u = await createUser(h, 'demote@alfa.test', { totp: true });
    const m = await h.db.membership.create({
      data: { userId: u.id, companyId: A.id, role: 'ADMIN' },
    });
    const c = await login(h, u);
    assert.equal((await call(h, 'GET', '/api/v1/members', { cookie: c })).status, 200);
    const d = await call(h, 'PATCH', `/api/v1/members/${m.id}`, {
      cookie: owner,
      body: { role: 'VIEWER' },
    });
    assert.equal(d.status, 200);
    assert.equal((await call(h, 'GET', '/api/v1/members', { cookie: c })).status, 403);
    const del = await call(h, 'DELETE', `/api/v1/members/${m.id}`, { cookie: owner });
    assert.equal(del.status, 200);
    assert.equal((await call(h, 'GET', '/api/v1/trips', { cookie: c })).status, 404);
  });

  test('1: чужд курс → 404; companyId от входа не се приема', async () => {
    await allowPositions(h, A.id);
    const dispA = await login(h, A.users.DISPATCHER);
    const dispB = await login(h, B.users.DISPATCHER);
    const { tripId, stopIds } = await createTrip(h, dispA, A.drivers[0]!.id);
    const routes = [
      ['GET', `/api/v1/trips/${tripId}`],
      ['PATCH', `/api/v1/trips/${tripId}`],
      ['GET', `/api/v1/trips/${tripId}/positions?purpose=OPERATIONS`],
      ['PATCH', `/api/v1/stops/${stopIds[0]}`],
      ['GET', `/api/v1/stops/${stopIds[0]}/pod.pdf`],
      ['POST', `/api/v1/trips/${tripId}/tracking-link`],
      ['POST', `/api/v1/drivers/${A.drivers[0]!.id}/activation-code`],
    ] as const;
    const bodyFor = (m: string) => (m === 'PATCH' ? { notes: 'x' } : {});
    for (const [m, p] of routes) {
      const r = await call(h, m, p, { cookie: dispB, body: bodyFor(m) });
      assert.equal(r.status, 404, `${m} ${p}`);
      // Положителен контрол: същият маршрут работи за собствената фирма — 404 не е от липсващ маршрут.
      const own = await call(h, m, p, { cookie: dispA, body: bodyFor(m) });
      assert.ok(
        own.status >= 200 && own.status < 300,
        `собствената фирма: ${m} ${p} → ${own.status}`,
      );
    }
    const listA = await call(h, 'GET', '/api/v1/trips?date=2026-12-02', { cookie: dispA });
    assert.ok(JSON.stringify(listA.json).includes(tripId), 'контрол: курсът е в списъка на A');
    const list = await call(h, 'GET', '/api/v1/trips?date=2026-12-02', { cookie: dispB });
    assert.ok(!JSON.stringify(list.json).includes(tripId));
    const withCompany = await call(h, 'POST', '/api/v1/trips', {
      cookie: dispB,
      body: { date: '2026-12-02', companyId: A.id },
    });
    assert.equal(withCompany.status, 400);
    const foreignDriver = await call(h, 'POST', '/api/v1/trips', {
      cookie: dispB,
      body: { date: '2026-12-02', driverId: A.drivers[0]!.id },
    });
    assert.equal(foreignDriver.status, 404);
  });

  test('2: платформен админ без разрешение → 404; с разрешение — само четене, без позиции', async () => {
    const p = await login(h, platform);
    assert.equal((await call(h, 'GET', '/api/v1/trips', { cookie: p })).status, 404);
    const sw = await call(h, 'POST', '/api/v1/auth/company', {
      cookie: p,
      body: { companyId: A.id },
    });
    assert.equal(sw.status, 404, 'без SupportGrant');
    const disp = await login(h, A.users.DISPATCHER);
    const notOwner = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: disp,
      body: { granteeEmail: platform.email, hours: 2 },
    });
    assert.equal(notOwner.status, 403);
    const owner = await login(h, A.users.OWNER);
    const tooLong = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: owner,
      body: { granteeEmail: platform.email, hours: 73 },
    });
    assert.equal(tooLong.status, 400);
    const g = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: owner,
      body: { granteeEmail: platform.email, hours: 2 },
    });
    assert.equal(g.status, 201);
    const sw2 = await call(h, 'POST', '/api/v1/auth/company', {
      cookie: p,
      body: { companyId: A.id },
    });
    assert.equal(sw2.status, 200);
    const pc = `rotta_session=${/rotta_session=([^;]+)/.exec(sw2.headers.get('set-cookie') ?? '')?.[1]}`;
    assert.equal((await call(h, 'GET', '/api/v1/trips', { cookie: pc })).status, 200);
    const { tripId } = await createTrip(h, disp, A.drivers[0]!.id);
    assert.equal(
      (await call(h, 'GET', `/api/v1/trips/${tripId}/positions?purpose=OPERATIONS`, { cookie: pc }))
        .status,
      404,
      'позициите не влизат по подразбиране',
    );
    assert.equal(
      (await call(h, 'POST', '/api/v1/trips', { cookie: pc, body: { date: '2026-12-02' } })).status,
      403,
      'само четене',
    );
    await h.db.supportGrant.updateMany({
      where: { companyId: A.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    assert.equal((await call(h, 'GET', '/api/v1/trips', { cookie: pc })).status, 404, 'изтекло');
  });

  test('9: наложеният платеж — цели центове под тавана; офисът не пише „събрано“', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[0]!.id);
    for (const bad of [12.5, -1, 5_000_001]) {
      const r = await call(h, 'POST', `/api/v1/trips/${tripId}/stops`, {
        cookie: disp,
        body: { kind: 'DELIVERY', name: 'X', address: 'Via X 1', expectedCents: bad },
      });
      assert.equal(r.status, 400, String(bad));
    }
    const r = await call(h, 'PATCH', `/api/v1/stops/${stopIds[1]}`, {
      cookie: disp,
      body: { collectedCents: 100 },
    });
    assert.equal(r.status, 400);
    const ok = await call(h, 'PATCH', `/api/v1/stops/${stopIds[1]}`, {
      cookie: disp,
      body: { expectedCents: 15_050 },
    });
    assert.equal(ok.status, 200);
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'stop.update', entityId: stopIds[1] },
      orderBy: { id: 'desc' },
    });
    assert.ok(audit, 'всяка промяна е в одита');
    assert.deepEqual((audit.meta as { before: unknown; after: unknown }).after, {
      expectedCents: 15_050,
    });
  });
});
