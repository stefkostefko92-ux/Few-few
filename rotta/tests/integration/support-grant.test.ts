import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  createTrip,
  activateDevice,
  enableTracking,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/** Разрешението за поддръжка (SPEC инв. 2): границата от 72 ч и позициите само по изричен избор на OWNER. */
describe('разрешение за поддръжка: 72 ч и позициите', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let platform: SeedUser;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'gamma');
    platform = await createUser(h, 'help@carbonstealth.test', { totp: true, platformAdmin: true });
    await enableTracking(h, A.id, { samplingSeconds: 300 });
  });
  after(async () => {
    await h?.close();
  });

  test('2: точно 72 ч се приема, срокът е 72 ч от сега; 0 и дробни часове → 400', async () => {
    const owner = await login(h, A.users.OWNER);
    for (const bad of [0, 1.5, 73]) {
      const r = await call(h, 'POST', '/api/v1/support-grants', {
        cookie: owner,
        body: { granteeEmail: platform.email, hours: bad },
      });
      assert.equal(r.status, 400, String(bad));
    }
    const t0 = Date.now();
    const g = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: owner,
      body: { granteeEmail: platform.email, hours: 72 },
    });
    assert.equal(g.status, 201);
    const row = await h.db.supportGrant.findFirstOrThrow({
      where: { companyId: A.id },
      orderBy: { createdAt: 'desc' },
    });
    const ms = row.expiresAt.getTime() - t0;
    assert.ok(ms > 72 * 3_600_000 - 60_000 && ms <= 72 * 3_600_000 + 60_000, `срок ${ms}`);
    assert.equal(row.includePositions, false, 'позициите са изключени по подразбиране');
  });

  test('2: с includePositions поддръжката чете пътя на курса и четенето е в одита (без него — office.test.ts)', async () => {
    const owner = await login(h, A.users.OWNER);
    const disp = await login(h, A.users.DISPATCHER);
    const { tripId } = await createTrip(h, disp, A.drivers[0]!.id);
    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId },
    });
    assert.equal(s.status, 200);
    const sent = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId: String(s.json.sessionId),
        samples: [{ recordedAt: new Date().toISOString(), lat: 45.46, lng: 9.19 }],
      },
    });
    assert.ok(sent.status < 300, `позиция ${sent.status}`);
    await h.db.supportGrant.updateMany({
      where: { companyId: A.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const g = await call(h, 'POST', '/api/v1/support-grants', {
      cookie: owner,
      body: { granteeEmail: platform.email, hours: 1, includePositions: true },
    });
    assert.equal(g.status, 201);
    const p = await login(h, platform);
    const sw = await call(h, 'POST', '/api/v1/auth/company', {
      cookie: p,
      body: { companyId: A.id },
    });
    assert.equal(sw.status, 200);
    const pc = `rotta_session=${/rotta_session=([^;]+)/.exec(sw.headers.get('set-cookie') ?? '')?.[1]}`;
    const path = `/api/v1/trips/${tripId}/positions?purpose=OPERATIONS`;
    const read = await call(h, 'GET', path, { cookie: pc });
    assert.equal(read.status, 200);
    assert.equal((read.json.positions as unknown[]).length, 1);
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'positions.history', subjectDriverId: A.drivers[0]!.id },
      orderBy: { id: 'desc' },
    });
    assert.ok(audit, 'четенето от поддръжката е в одита');
  });
});
