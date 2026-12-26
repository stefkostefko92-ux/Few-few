import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { currentTotp, enableTracking, activateDevice, login, call } from './harness.js';
import type { Harness, SeedCompany } from './harness.js';
import { skip, startRouteWorld, trackOf, type FakeOsrm } from './route-view-fixture.js';

/**
 * Пътят на курса (SPEC инв. 83): изключеният път при жива карта, правилата на пътя в `tracking/me` на шофьора и
 * профилът (клауза, цели, реконструкция, дисциплинарна дата) с одита му. Целта, реконструкцията и OSRM са в
 * `route-view.test.ts`.
 */

describe('пътят на курса (инв. 83): изключване, шофьор и профил', { skip }, () => {
  let h: Harness;
  let osrm: FakeOsrm;
  let A: SeedCompany;
  let B: SeedCompany;
  let disp: string;
  let tripId: string;
  let driverId: string;

  before(async () => {
    ({ h, osrm, A, B, disp, tripId, driverId } = await startRouteWorld());
  });
  after(async () => {
    await h?.close();
    await osrm?.close();
  });

  const track = (purpose?: string, cookie = disp) => trackOf(h, tripId, purpose, cookie);

  test('83: пътят е изключен → 403 ROUTE_VIEW_OFF, картата на живо остава', async () => {
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { routeView: false, routeReconstruction: false, routeClause: null },
    });
    const r = await track('OPERATIONS');
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'ROUTE_VIEW_OFF');
    // Отворена сесия — /live чете позиция и пише одита с целта.
    const device = await h.db.device.findFirstOrThrow({ where: { driverId } });
    const open = await h.db.trackingSession.create({
      data: { companyId: A.id, driverId, deviceId: device.id, tripId },
    });
    const live = await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: disp });
    assert.equal(live.status, 200);
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'positions.live', entityId: open.id },
      orderBy: { id: 'desc' },
    });
    assert.equal((audit?.meta as { purpose: string } | undefined)?.purpose, 'OPERATIONS');
    await h.db.trackingSession.update({ where: { id: open.id }, data: { endedAt: new Date() } });
    await enableTracking(h, A.id, {
      accessPurposes: ['OPERATIONS', 'CUSTOMER_CLAIM'],
      routeReconstruction: true,
    });
  });

  test('83: шофьорът вижда правилата на пътя в tracking/me', async () => {
    const dev = await activateDevice(h, disp, A.drivers[1]!.id);
    const r = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.equal(r.status, 200);
    const p = r.json.profile as Record<string, unknown>;
    assert.equal(p.routeView, true);
    assert.equal(p.routeReconstruction, true);
    assert.deepEqual(p.accessPurposes, ['OPERATIONS', 'CUSTOMER_CLAIM']);
    assert.equal(p.disciplinaryUse, false);
  });

  test('83: профилът — клауза, цели, реконструкция само с пътя; одитът ги пази', async () => {
    const owner = await login(h, B.users.OWNER);
    const base = {
      active: false,
      samplingSeconds: 300,
      retentionDays: 30,
      maxSessionHours: 14,
      liveViewRoles: [],
      accessPurposes: [],
      password: B.users.OWNER.password,
      totpCode: '000000',
    };
    const put = (over: Record<string, unknown>) =>
      call(h, 'PUT', '/api/v1/compliance-profile', { cookie: owner, body: { ...base, ...over } });
    const cases: [Record<string, unknown>, string][] = [
      [{ routeView: true, accessPurposes: ['OPERATIONS'] }, 'ROUTE_CLAUSE_REQUIRED'],
      [{ routeView: true, routeClause: 'Art. 3' }, 'PURPOSES_REQUIRED'],
      [{ liveViewRoles: ['DISPATCHER'] }, 'PURPOSES_REQUIRED'],
      [{ routeReconstruction: true, accessPurposes: ['OPERATIONS'] }, 'RECONSTRUCTION_NEEDS_ROUTE'],
    ];
    for (const [over, error] of cases) {
      const r = await put(over);
      assert.equal(r.status, 400, JSON.stringify(over));
      assert.equal(r.json.error, error, JSON.stringify(over));
    }
    assert.equal(
      (await put({ accessPurposes: ['SAFETY', 'SAFETY'] })).status,
      400,
      'без повторения',
    );

    await h.db.user.update({ where: { id: B.users.OWNER.id }, data: { totpLastStep: null } });
    const ok = await put({
      liveViewRoles: ['DISPATCHER'],
      accessPurposes: ['SAFETY', 'ASSET'],
      routeView: true,
      routeClause: 'Accordo RSU 12/2026, art. 4',
      routeReconstruction: true,
      disciplinaryUse: true,
      totpCode: currentTotp(B.users.OWNER),
    });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const read = await call(h, 'GET', '/api/v1/compliance-profile', { cookie: owner });
    const p = read.json.profile as Record<string, unknown>;
    assert.equal(p.routeView, true);
    assert.equal(p.routeClause, 'Accordo RSU 12/2026, art. 4');
    assert.equal(p.routeReconstruction, true);
    assert.deepEqual(p.accessPurposes, ['SAFETY', 'ASSET']);
    assert.equal(p.disciplinaryUse, true);
    const since = p.disciplinarySince as string;
    assert.ok(Date.now() - Date.parse(since) < 60_000, 'обявена сега');

    // Повторен запис не мести датата; изключването я маха.
    const again = async (over: Record<string, unknown>) => {
      await h.db.user.update({ where: { id: B.users.OWNER.id }, data: { totpLastStep: null } });
      const r = await put({
        liveViewRoles: ['DISPATCHER'],
        accessPurposes: ['SAFETY', 'ASSET'],
        routeView: true,
        routeClause: 'Accordo RSU 12/2026, art. 4',
        routeReconstruction: true,
        totpCode: currentTotp(B.users.OWNER),
        ...over,
      });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      const got = await call(h, 'GET', '/api/v1/compliance-profile', { cookie: owner });
      return (got.json.profile as Record<string, unknown>).disciplinarySince;
    };
    assert.equal(await again({ disciplinaryUse: true }), since);
    assert.equal(await again({ disciplinaryUse: false }), null);
    await assert.rejects(
      h.db.complianceProfile.update({
        where: { companyId: B.id },
        data: { disciplinaryUse: true },
      }),
      'CHECK: обявена без дата',
    );
    assert.equal((await again({ disciplinaryUse: true })) !== null, true);
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: B.id, action: 'compliance.update' },
      orderBy: { id: 'desc' },
    });
    const after = (audit?.meta as { after: Record<string, unknown> }).after;
    assert.equal(after.routeView, true);
    assert.deepEqual(after.accessPurposes, ['SAFETY', 'ASSET']);

    await assert.rejects(
      h.db.complianceProfile.update({
        where: { companyId: B.id },
        data: { routeView: false },
      }),
      'CHECK: реконструкция без път',
    );
  });
});
