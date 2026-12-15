import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { randomToken } from '../../src/auth/crypto.js';
import { formatApiToken } from '../../src/domain/api-key.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  createTrip,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { api, createKey, customerOf, enableApi, insertKey, reauth } from './api-fixture.js';
import { mountedRoutePaths } from './route-walk.js';

/** Ключовете и четенето на курсовете през публичното API (SPEC инв. 104). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const PERIOD = '?from=2026-12-01&to=2026-12-31';

describe('публичното API: ключове и курсове (инв. 104)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let admin = '';
  let disp = '';
  let dispB = '';

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    dispB = await login(h, B.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  const keys = (cookie: string) => call(h, 'GET', '/api/v1/api-keys', { cookie });

  test('104: module off — management 409, the API 409 for every key; list and revoke still work', async () => {
    const l = await keys(admin);
    assert.equal(l.status, 200, JSON.stringify(l.json));
    assert.deepEqual(l.json.keys, []);
    const made = await call(h, 'POST', '/api/v1/api-keys', {
      cookie: admin,
      body: { name: 'ERP', scopes: ['trips:read'], ...(await reauth(h, A.users.ADMIN)) },
    });
    assert.equal(made.status, 409);
    assert.equal(made.json.error, 'MODULE_OFF');
    const k = await insertKey(h, A.id, ['trips:read']);
    const r = await api(h, 'GET', `/trips${PERIOD}`, k.token);
    assert.equal(r.status, 409);
    assert.equal(r.json.error, 'MODULE_OFF');
    const rev = await call(h, 'POST', `/api/v1/api-keys/${k.id}/revoke`, { cookie: admin });
    assert.equal(rev.status, 200, JSON.stringify(rev.json));
  });

  test('104: create — ADMIN+ with reauth, the token once; no secret in the list, the audit or the logs', async () => {
    await enableApi(h, A.id, A.users.OWNER.id);
    const body = { name: 'ERP', scopes: ['trips:read'] };
    const byDisp = await call(h, 'POST', '/api/v1/api-keys', {
      cookie: disp,
      body: { ...body, ...(await reauth(h, A.users.DISPATCHER)) },
    });
    assert.equal(byDisp.status, 403);
    const noAuth = await call(h, 'POST', '/api/v1/api-keys', { cookie: admin, body });
    assert.equal(noAuth.status, 401);
    assert.equal(noAuth.json.error, 'REAUTH_FAILED');
    const far = new Date(Date.now() + 3 * 365 * 86_400_000).toISOString();
    for (const bad of [
      { name: '', scopes: ['trips:read'] },
      { name: 'x', scopes: [] },
      { name: 'x', scopes: ['trips:write'] },
      { name: 'x', scopes: ['trips:read'], expiresAt: far },
      { name: 'x', scopes: ['trips:read'], expiresAt: '2020-01-01T00:00:00Z' },
      { name: 'x', scopes: ['trips:read'], admin: true },
    ]) {
      const r = await call(h, 'POST', '/api/v1/api-keys', {
        cookie: admin,
        body: { ...bad, ...(await reauth(h, A.users.ADMIN)) },
      });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }

    const made = await createKey(h, admin, A.users.ADMIN, ['trips:read'], { name: 'Gestionale' });
    assert.match(made.token, /^rotta_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$/);
    const secret = made.token.split('.')[1]!;
    const l = await keys(admin);
    const row = (l.json.keys as Record<string, unknown>[]).find((k) => k.id === made.id)!;
    assert.equal(row.name, 'Gestionale');
    assert.deepEqual(row.scopes, ['trips:read']);
    assert.equal(row.prefix, `rotta_${made.id.replaceAll('-', '').slice(0, 8)}`);
    assert.equal(row.revokedAt, null);
    assert.ok(!('secretHash' in row) && !('token' in row));
    assert.ok(!JSON.stringify(l.json).includes(secret));
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'apikey.create', entityId: made.id },
    });
    assert.equal(log.actorUserId, A.users.ADMIN.id);
    assert.ok(!JSON.stringify(log.meta).includes(secret));
    assert.ok(!h.logs.join('').includes(secret));
    // Списъкът е само за ADMIN+.
    assert.equal((await keys(disp)).status, 403);
  });

  test('104: one 401 INVALID_KEY for missing, malformed, unknown, wrong, revoked and expired keys', async () => {
    const good = await insertKey(h, A.id, ['trips:read']);
    const revoked = await insertKey(h, A.id, ['trips:read'], { revokedAt: new Date() });
    const expired = await insertKey(h, A.id, ['trips:read'], {
      expiresAt: new Date(Date.now() - 1000),
    });
    const id = good.token.slice(0, good.token.indexOf('.'));
    for (const token of [
      undefined,
      'abc',
      formatApiToken(randomUUID(), randomToken(32)),
      `${id}.${randomToken(32)}`,
      revoked.token,
      expired.token,
    ]) {
      const r = await api(h, 'GET', `/trips${PERIOD}`, token);
      assert.equal(r.status, 401, String(token));
      assert.deepEqual(r.json, { error: 'INVALID_KEY' });
      assert.match(r.headers.get('www-authenticate') ?? '', /^Bearer/);
    }
    // Бисквитката на офиса не е ключ.
    const cookieOnly = await call(h, 'GET', `/api/public/v1/trips${PERIOD}`, { cookie: disp });
    assert.equal(cookieOnly.status, 401);
    assert.equal((await api(h, 'GET', `/trips${PERIOD}`, good.token)).status, 200);
  });

  test('104: scope → 403 SCOPE; no CORS; no-store; lastUsedAt; the log has the key prefix only', async () => {
    const orders = await insertKey(h, A.id, ['orders:write']);
    const r = await api(h, 'GET', `/trips${PERIOD}`, orders.token);
    assert.equal(r.status, 403);
    assert.equal(r.json.error, 'SCOPE');
    const k = await insertKey(h, A.id, ['trips:read']);
    const ok = await call(h, 'GET', `/api/public/v1/trips${PERIOD}`, {
      bearer: k.token,
      origin: 'https://evil.example',
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('access-control-allow-origin'), null);
    assert.match(ok.headers.get('cache-control') ?? '', /no-store/);
    const used = await h.db.apiKey.findUniqueOrThrow({ where: { id: k.id } });
    assert.ok(used.lastUsedAt);
    await api(h, 'GET', `/trips${PERIOD}`, k.token);
    const again = await h.db.apiKey.findUniqueOrThrow({ where: { id: k.id } });
    assert.equal(again.lastUsedAt?.toISOString(), used.lastUsedAt?.toISOString());
    const log = h.logs.join('');
    assert.ok(log.includes(k.id.slice(0, 8)));
    assert.ok(!log.includes(k.token.split('.')[1]!));
  });

  test('104: trips — period, cursor, shape without driver, coordinates, prices and notes; RETURN out; foreign 404', async () => {
    const k = await insertKey(h, A.id, ['trips:read']);
    const customer = await customerOf(h, A.id, 'Committente Spa');
    const made = [];
    for (let i = 0; i < 3; i += 1) made.push(await createTrip(h, disp, A.drivers[0]!.id));
    const first = made[0]!;
    await h.db.trip.update({
      where: { id: first.tripId },
      data: {
        customerId: customer.id,
        vehicleId: A.vehicleId,
        priceCents: 90_000,
        notes: 'riservato',
      },
    });
    await h.db.stop.update({ where: { id: first.stopIds[0]! }, data: { lat: 44.5, lng: 11.3 } });
    await h.db.stop.create({
      data: {
        companyId: A.id,
        tripId: first.tripId,
        seq: 3,
        kind: 'RETURN',
        name: 'Sede',
        address: 'Via Sede 1',
      },
    });
    const foreign = await createTrip(h, dispB, B.drivers[0]!.id);

    const page1 = await api(h, 'GET', `/trips${PERIOD}&limit=2`, k.token);
    assert.equal(page1.status, 200, JSON.stringify(page1.json));
    const trips1 = page1.json.trips as Record<string, unknown>[];
    assert.equal(trips1.length, 2);
    assert.equal(typeof page1.json.nextCursor, 'string');
    const page2 = await api(
      h,
      'GET',
      `/trips${PERIOD}&limit=2&cursor=${encodeURIComponent(String(page1.json.nextCursor))}`,
      k.token,
    );
    const trips2 = page2.json.trips as Record<string, unknown>[];
    assert.equal(page2.json.nextCursor, null);
    const ids = [...trips1, ...trips2].map((t) => t.id);
    assert.deepEqual([...ids].sort(), made.map((m) => m.tripId).sort());
    assert.ok(!ids.includes(foreign.tripId));

    const one = await api(h, 'GET', `/trips/${first.tripId}`, k.token);
    assert.equal(one.status, 200);
    const trip = one.json.trip as Record<string, unknown>;
    assert.deepEqual(Object.keys(trip).sort(), [
      'customer',
      'date',
      'id',
      'reference',
      'status',
      'stops',
      'vehiclePlate',
    ]);
    assert.deepEqual(trip.customer, { id: customer.id, name: 'Committente Spa' });
    assert.equal(trip.vehiclePlate, 'FXALFA1');
    assert.equal(trip.date, '2026-12-02');
    const stops = trip.stops as Record<string, unknown>[];
    assert.deepEqual(
      stops.map((s) => s.kind),
      ['PICKUP', 'DELIVERY'],
    );
    assert.deepEqual(Object.keys(stops[0]!).sort(), [
      'address',
      'city',
      'completedAt',
      'country',
      'etaAt',
      'id',
      'kind',
      'name',
      'outcomeCode',
      'plannedAt',
      'pod',
      'postalCode',
      'seq',
      'status',
      'windowTo',
    ]);
    const text = JSON.stringify(one.json);
    for (const hidden of ['Autista1', 'riservato', '90000', '12000', '44.5', 'Sede']) {
      assert.ok(!text.includes(hidden), hidden);
    }

    assert.equal((await api(h, 'GET', `/trips/${foreign.tripId}`, k.token)).status, 404);
    for (const q of [
      '?from=2026-12-01&to=2027-01-02',
      '?from=2026-12-10&to=2026-12-01',
      `${PERIOD}&limit=0`,
      `${PERIOD}&limit=101`,
      `${PERIOD}&cursor=xyz`,
      '?from=2026-12-01',
      `${PERIOD}&driverId=x`,
    ]) {
      assert.equal((await api(h, 'GET', `/trips${q}`, k.token)).status, 400, q);
    }
  });

  test('104: KEY_LIMIT at 20 unrevoked keys; revoke 200 → again 409 REVOKED, foreign 404, the key stops', async () => {
    const live = await h.db.apiKey.count({ where: { companyId: A.id, revokedAt: null } });
    for (let i = live; i < 20; i += 1) await insertKey(h, A.id, ['trips:read']);
    const over = await call(h, 'POST', '/api/v1/api-keys', {
      cookie: admin,
      body: { name: 'troppi', scopes: ['trips:read'], ...(await reauth(h, A.users.ADMIN)) },
    });
    assert.equal(over.status, 409);
    assert.equal(over.json.error, 'KEY_LIMIT');

    const k = await insertKey(h, A.id, ['trips:read']);
    const rev = await call(h, 'POST', `/api/v1/api-keys/${k.id}/revoke`, { cookie: admin });
    assert.equal(rev.status, 200);
    const twice = await call(h, 'POST', `/api/v1/api-keys/${k.id}/revoke`, { cookie: admin });
    assert.equal(twice.status, 409);
    assert.equal(twice.json.error, 'REVOKED');
    const kb = await insertKey(h, B.id, ['trips:read']);
    const foreign = await call(h, 'POST', `/api/v1/api-keys/${kb.id}/revoke`, { cookie: admin });
    assert.equal(foreign.status, 404);
    assert.equal((await api(h, 'GET', `/trips${PERIOD}`, k.token)).status, 401);
    const log = await h.db.auditLog.findFirstOrThrow({
      where: { companyId: A.id, action: 'apikey.revoke', entityId: k.id },
    });
    assert.equal(log.actorUserId, A.users.ADMIN.id);
  });

  test('104: openapi.json without a key documents every route of the router', async () => {
    const r = await api(h, 'GET', '/openapi.json');
    assert.equal(r.status, 200);
    assert.equal(r.json.openapi, '3.1.0');
    const paths = r.json.paths as Record<string, Record<string, unknown>>;
    const documented = Object.entries(paths)
      .flatMap(([p, ops]) =>
        Object.keys(ops).map((m) => `${m.toUpperCase()} ${p.replace(/\{(\w+)\}/g, ':$1')}`),
      )
      .sort();
    assert.deepEqual(documented, mountedRoutePaths(h, '/api/public/v1'));
  });
});
