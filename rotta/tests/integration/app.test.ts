import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  enableTracking,
  type Harness,
  type SeedCompany,
} from './harness.js';

/** Договорът, от който зависи Android приложението (SPEC инв. 9, 15, 36–38; android/SPEC инв. 3–4, 17). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const iso = (offsetMs: number) => new Date(Date.now() + offsetMs).toISOString();

describe('договорът на приложението (етап 2)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let dispA: string;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    dispA = await login(h, A.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  const refresh = (token: string) =>
    call(h, 'POST', '/api/driver/v1/token/refresh', {
      body: { refreshToken: token },
      origin: null,
    });

  test('36: изгубен отговор — повторът в 60 с дава нов токен, а неполученият наследник умира', async () => {
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const lost = await refresh(d.refreshToken);
    assert.equal(lost.status, 200);
    const retry = await refresh(d.refreshToken);
    assert.equal(retry.status, 200, 'същото устройство, в прозореца — не е кражба');
    assert.notEqual(retry.json.refreshToken, lost.json.refreshToken);
    const trips = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: String(retry.json.accessToken),
    });
    assert.equal(trips.status, 200, 'устройството остава активно');
    const live = await h.db.refreshToken.count({ where: { deviceId: d.deviceId, usedAt: null } });
    assert.equal(live, 1, 'валиден е само последният refresh токен');
    const next = await refresh(String(retry.json.refreshToken));
    assert.equal(next.status, 200, 'веригата продължава');
  });

  test('36: повтор след прозореца или с вече ползван наследник — кражба, устройството се отписва', async () => {
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const r1 = await refresh(d.refreshToken);
    assert.equal(r1.status, 200);
    await h.db.refreshToken.updateMany({
      where: { deviceId: d.deviceId, usedAt: { not: null } },
      data: { usedAt: new Date(Date.now() - 61_000) },
    });
    const late = await refresh(d.refreshToken);
    assert.equal(late.status, 401);
    const after = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: String(r1.json.accessToken),
    });
    assert.equal(after.status, 401, 'отписано');

    const e = await activateDevice(h, dispA, A.drivers[0]!.id);
    const e1 = await refresh(e.refreshToken);
    const e2 = await refresh(String(e1.json.refreshToken));
    assert.equal(e2.status, 200);
    const replay = await refresh(e.refreshToken);
    assert.equal(replay.status, 401, 'наследникът вече е ползван — няма прозорец');
    const gone = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: String(e2.json.accessToken),
    });
    assert.equal(gone.status, 401);
  });

  test('37: изход от телефона отписва само това устройство', async () => {
    const d1 = await activateDevice(h, dispA, A.drivers[1]!.id);
    const d2 = await activateDevice(h, dispA, A.drivers[1]!.id);
    const out = await call(h, 'POST', '/api/driver/v1/logout', { bearer: d1.accessToken });
    assert.equal(out.status, 200);
    const again = await call(h, 'GET', '/api/driver/v1/trips', { bearer: d1.accessToken });
    assert.equal(again.status, 401);
    assert.equal((await refresh(d1.refreshToken)).status, 401);
    const other = await call(h, 'GET', '/api/driver/v1/trips', { bearer: d2.accessToken });
    assert.equal(other.status, 200, 'другото устройство на шофьора остава');
    const a = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'device.logout', entityId: d1.deviceId },
    });
    assert.ok(a, 'одит');
  });

  test('38: курсовете носят името и телефона на клиента, но не и чужди полета', async () => {
    const c = await call(h, 'POST', '/api/v1/customers', {
      cookie: dispA,
      body: { name: 'Magazzini Reno', phone: '+39 051 000000', email: 'acquisti@example.it' },
    });
    assert.equal(c.status, 201);
    const customerId = String((c.json.customer as { id: string }).id);
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Cliente', lastName: 'Test' },
    });
    const d = await activateDevice(h, dispA, drv.id);
    const r = await call(h, 'POST', '/api/v1/trips', {
      cookie: dispA,
      body: {
        date: '2026-12-02',
        driverId: drv.id,
        stops: [
          { kind: 'DELIVERY', name: 'Magazzini Reno', address: 'Via I. Barozzi 8', customerId },
        ],
      },
    });
    assert.equal(r.status, 201);
    const trips = await call(h, 'GET', '/api/driver/v1/trips', { bearer: d.accessToken });
    const stop = (trips.json.trips as { stops: Record<string, unknown>[] }[])[0]!.stops[0]!;
    assert.deepEqual(stop.customer, { name: 'Magazzini Reno', phone: '+39 051 000000' });
    assert.ok(
      !JSON.stringify(trips.json).includes('acquisti@example.it'),
      'имейлът не отива на телефона',
    );
  });

  test('17: позициите и командите носят sessionId — закъсняло от стар курс не пипа новия', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120 });
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const t1 = await createTrip(h, dispA, A.drivers[0]!.id);
    const t2 = await createTrip(h, dispA, A.drivers[0]!.id);
    const s1 = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t1.tripId },
    });
    const old = String(s1.json.sessionId);
    const s2 = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t2.tripId },
    });
    const current = String(s2.json.sessionId);
    assert.notEqual(old, current);

    const late = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId: old, samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }] },
    });
    assert.equal(late.status, 409);
    assert.equal(late.json.error, 'NO_SESSION');
    assert.equal(await h.db.positionSample.count({ where: { tripId: t2.tripId } }), 0);

    const staleStop = await call(h, 'POST', '/api/driver/v1/tracking/stop', {
      bearer: d.accessToken,
      body: { sessionId: old },
    });
    assert.equal(staleStop.status, 409, 'старият stop не затваря новата сесия');
    const open = await h.db.trackingSession.findUniqueOrThrow({ where: { id: current } });
    assert.equal(open.endedAt, null);

    const ok = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId: current, samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }] },
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.json.accepted, 1);

    const missing = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }] },
    });
    assert.equal(missing.status, 400, 'без sessionId не се приема');
    const brk = await call(h, 'POST', '/api/driver/v1/tracking/break', {
      bearer: d.accessToken,
      body: { sessionId: randomUUID() },
    });
    assert.equal(brk.status, 409);
    const stop = await call(h, 'POST', '/api/driver/v1/tracking/stop', {
      bearer: d.accessToken,
      body: { sessionId: current },
    });
    assert.equal(stop.status, 200);
  });
  test('14: пауза и продължаване връщат сървърното време — телефонът не праща точки преди него', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120 });
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Pausa', lastName: 'T' },
    });
    const d = await activateDevice(h, dispA, drv.id);
    const t = await createTrip(h, dispA, drv.id);
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    const sessionId = String(s.json.sessionId);
    const brk = await call(h, 'POST', '/api/driver/v1/tracking/break', {
      bearer: d.accessToken,
      body: { sessionId },
    });
    assert.equal(brk.status, 200);
    assert.ok(!Number.isNaN(Date.parse(String(brk.json.at))), 'break.at');
    const res = await call(h, 'POST', '/api/driver/v1/tracking/resume', {
      bearer: d.accessToken,
      body: { sessionId },
    });
    const resumedAt = Date.parse(String(res.json.at));
    assert.ok(!Number.isNaN(resumedAt), 'resume.at');
    const inside = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId,
        samples: [{ recordedAt: new Date(resumedAt).toISOString(), lat: 44.5, lng: 11.3 }],
      },
    });
    assert.deepEqual(
      (inside.json.rejected as { reason: string }[]).map((r) => r.reason),
      ['ON_BREAK'],
      'точно в момента на продължаването — още пауза',
    );
    const after = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId,
        samples: [{ recordedAt: new Date(resumedAt + 1).toISOString(), lat: 44.5, lng: 11.3 }],
      },
    });
    assert.equal(after.json.accepted, 1, 'милисекунда след него — приета');
  });
});
