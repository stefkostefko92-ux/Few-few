import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { CONTRACT_VERSION } from '../../src/contract/document.js';
import { createLogger } from '../../src/logger.js';
import { pollTelematics } from '../../src/telematics/worker.js';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  currentTotp,
  enableTracking,
  type Harness,
  type SeedCompany,
} from './harness.js';

/**
 * Positions from the truck's telematics (SPEC inv. 109): module, account and clause first; the provider is asked
 * only while the driver has an open session without a break; only the linked vehicle is stored, as TELEMATICS;
 * a refused login stops the reading; switching the module off deletes the login.
 */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const MIN = 60_000;

interface FakeProvider {
  url: string;
  calls: { path: string; action: string | null; auth: string | null }[];
  reply: { status: number; body: string };
  close: () => Promise<void>;
}

async function fakeProvider(): Promise<FakeProvider> {
  const p: FakeProvider = {
    url: '',
    calls: [],
    reply: { status: 200, body: '[]' },
    close: async () => {},
  };
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://x');
    p.calls.push({
      path: url.pathname,
      action: url.searchParams.get('action'),
      auth: req.headers.authorization ?? null,
    });
    res.writeHead(p.reply.status, { 'content-type': 'application/json' });
    res.end(p.reply.body);
  });
  await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok));
  p.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  p.close = () => new Promise((ok) => server.close(() => ok()));
  return p;
}

describe('Telematica del veicolo (M42)', { skip }, () => {
  let h: Harness;
  let wf: FakeProvider;
  let A: SeedCompany;
  let B: SeedCompany;
  let owner = '';
  let admin = '';
  let disp = '';
  let bearer = '';
  let sessionId = '';
  let tripId = '';
  let clock = new Date(Date.now() - 120 * MIN);
  const tick = (m: number) => (clock = new Date(clock.getTime() + m * MIN));
  const logger = createLogger(process.stderr);
  const poll = () => pollTelematics({ db: h.db, config: h.config, logger }, clock);
  const objects = (rows: Record<string, unknown>[]) =>
    (wf.reply = { status: 200, body: JSON.stringify(rows) });
  const at = (u: string, lat: number, lng: number) => ({
    objectuid: u,
    latitude_mdeg: Math.round(lat * 1e6),
    longitude_mdeg: Math.round(lng * 1e6),
    pos_time: clock.toISOString(),
    status: 'A',
    drivername: 'Mario Rossi',
  });
  const onModule = (companyId: string, userId: string) =>
    h.db.moduleConsent.create({
      data: {
        companyId,
        module: 'TELEMATICS',
        contractVersion: CONTRACT_VERSION,
        enabledAt: new Date(),
        enabledById: userId,
      },
    });
  const reauth = async (c: SeedCompany) => {
    await h.db.user.update({ where: { id: c.users.OWNER.id }, data: { totpLastStep: null } });
    return { password: c.users.OWNER.password, totpCode: currentTotp(c.users.OWNER, clock) };
  };
  const putAccount = async (cookie: string, c: SeedCompany, over: Record<string, unknown> = {}) =>
    call(h, 'PUT', '/api/v1/telematics/account', {
      cookie,
      // Входът при доставчика е в `login` — `password` и `totpCode` отвън са повторният вход в Rotta.
      body: {
        provider: 'WEBFLEET',
        login: {
          account: 'acme',
          username: 'rotta-api',
          password: 'Sup3r-Segreta',
          apiKey: 'k-0000-1111',
        },
        ...(await reauth(c)),
        ...over,
      },
    });

  before(async () => {
    wf = await fakeProvider();
    h = await startHarness(
      { webfleetUrl: `${wf.url}/extern`, geotabUrl: `${wf.url}/apiv1` },
      { now: () => clock },
    );
    A = await seedCompany(h, 'tele-a');
    B = await seedCompany(h, 'tele-b');
    owner = await login(h, A.users.OWNER);
    admin = await login(h, A.users.ADMIN);
    disp = await login(h, A.users.DISPATCHER);
    await enableTracking(h, A.id, { samplingSeconds: 300 });
    const driverId = A.drivers[0]!.id;
    bearer = (await activateDevice(h, disp, driverId)).accessToken;
    ({ tripId } = await createTrip(h, disp, driverId, 2));
    await h.db.trip.update({ where: { id: tripId }, data: { vehicleId: A.vehicleId } });
  });
  after(async () => {
    await h?.close();
    await wf?.close();
  });

  test('109: the account needs the module, OWNER and a working login; nothing secret comes back', async () => {
    assert.equal((await putAccount(owner, A)).status, 409);
    await onModule(A.id, A.users.OWNER.id);
    assert.equal((await putAccount(admin, A)).status, 403);

    wf.reply = { status: 200, body: '1106, Authentication failed.' };
    const bad = await putAccount(owner, A);
    assert.equal(bad.status, 422);
    assert.equal(bad.json.error, 'TELEMATICS_AUTH_FAILED');

    objects([{ objectno: 'TR01', objectname: 'Scania', objectuid: 'u-1' }]);
    const ok = await putAccount(owner, A);
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    const raw = JSON.stringify(ok.json);
    assert.equal(raw.includes('Sup3r-Segreta') || raw.includes('k-0000-1111'), false);
    assert.equal((ok.json.account as { provider: string }).provider, 'WEBFLEET');
    const row = await h.db.telematicsAccount.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(JSON.stringify(row).includes('Sup3r-Segreta'), false);
    const logs = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: { startsWith: 'telematics' } },
    });
    assert.ok(logs.length >= 1);
    const text = JSON.stringify(logs, (_k, v: unknown) => (typeof v === 'bigint' ? String(v) : v));
    assert.equal(text.includes('Sup3r-Segreta') || text.includes('k-0000-1111'), false);
    // Входът към доставчика — Basic Auth, никога паролата в адреса.
    const last = wf.calls.at(-1);
    assert.ok(last?.auth?.startsWith('Basic '));
  });

  test('109: units come from the provider without positions, at most every 15 s; linking is per company', async () => {
    objects([{ objectno: 'TR01', objectname: 'Scania', objectuid: 'u-1' }]);
    tick(1);
    const u = await call(h, 'GET', '/api/v1/telematics/units', { cookie: admin });
    assert.equal(u.status, 200, JSON.stringify(u.json));
    assert.deepEqual(u.json.units, [{ unit: 'u-1', name: 'Scania', number: 'TR01', plate: null }]);
    assert.equal(wf.calls.at(-1)?.action, 'showObjectReportExtern');
    const busy = await call(h, 'GET', '/api/v1/telematics/units', { cookie: admin });
    assert.equal(busy.status, 429);

    const link = await call(h, 'PUT', `/api/v1/vehicles/${A.vehicleId}/telematics`, {
      cookie: admin,
      body: { unit: 'u-1' },
    });
    assert.equal(link.status, 200, JSON.stringify(link.json));
    const foreign = await call(h, 'PUT', `/api/v1/vehicles/${B.vehicleId}/telematics`, {
      cookie: admin,
      body: { unit: 'u-1' },
    });
    assert.equal(foreign.status, 404);
    const other = await h.db.vehicle.create({ data: { companyId: A.id, plate: 'ZZ999ZZ' } });
    const dup = await call(h, 'PUT', `/api/v1/vehicles/${other.id}/telematics`, {
      cookie: admin,
      body: { unit: 'u-1' },
    });
    assert.equal(dup.status, 409);
  });

  test('109: the flag needs the clause and the module', async () => {
    const put = async (c: SeedCompany, cookie: string, over: Record<string, unknown>) =>
      call(h, 'PUT', '/api/v1/compliance-profile', {
        cookie,
        body: {
          active: false,
          samplingSeconds: 300,
          retentionDays: 30,
          maxSessionHours: 14,
          liveViewRoles: [],
          ...(await reauth(c)),
          ...over,
        },
      });
    const noClause = await put(A, owner, { telematicsPositions: true });
    assert.equal(noClause.status, 400);
    assert.equal(noClause.json.error, 'TELEMATICS_CLAUSE_REQUIRED');
    const ownerB = await login(h, B.users.OWNER);
    const off = await put(B, ownerB, {
      telematicsPositions: true,
      telematicsClause: 'Accordo 2026, art. 3',
    });
    assert.equal(off.status, 409);
    assert.equal(off.json.error, 'MODULE_OFF');
  });

  test('109: nothing is asked without an open session; then only the linked truck, as TELEMATICS', async () => {
    await h.db.complianceProfile.update({
      where: { companyId: A.id },
      data: { telematicsPositions: true, telematicsClause: 'Accordo RSU 2026, art. 3' },
    });
    tick(5);
    const before = wf.calls.length;
    await poll();
    assert.equal(wf.calls.length, before, 'без отворена сесия — без заявка');

    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', { bearer, body: { tripId } });
    assert.equal(s.status, 200, JSON.stringify(s.json));
    sessionId = String(s.json.sessionId);
    tick(1);
    objects([at('u-1', 44.512345, 11.345678), at('u-9', 45.1, 9.1)]);
    await poll();
    assert.equal(wf.calls.length, before + 1);
    const rows = await h.db.positionSample.findMany({ where: { companyId: A.id } });
    assert.equal(rows.length, 1);
    assert.equal(rows[0]?.source, 'TELEMATICS');
    assert.equal(rows[0]?.lat, 44.5123);
    assert.equal(rows[0]?.lng, 11.3457);
    assert.equal(rows[0]?.sessionId, sessionId);

    // Веднага след това — не е ред на фирмата.
    await poll();
    assert.equal(wf.calls.length, before + 1);
  });

  test('109: during a break the provider is not asked', async () => {
    const b = await call(h, 'POST', '/api/driver/v1/tracking/break', {
      bearer,
      body: { sessionId },
    });
    assert.equal(b.status, 200, JSON.stringify(b.json));
    tick(6);
    const before = wf.calls.length;
    await poll();
    assert.equal(wf.calls.length, before);
    await call(h, 'POST', '/api/driver/v1/tracking/resume', { bearer, body: { sessionId } });
  });

  test('109: the driver sees the source; the history carries it', async () => {
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer });
    assert.equal(me.status, 200);
    assert.deepEqual((me.json.profile as { telematics: unknown }).telematics, {
      provider: 'WEBFLEET',
    });
    const hist = await call(h, 'GET', '/api/driver/v1/tracking/history', { bearer });
    const first = (hist.json.positions as { source: string }[])[0];
    assert.equal(first?.source, 'TELEMATICS');
  });

  test('109: a refused login stops the reading until a new login is saved', async () => {
    tick(6);
    wf.reply = { status: 200, body: '1106, Authentication failed.' };
    await poll();
    const acc = await h.db.telematicsAccount.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.ok(acc.pausedAt);
    assert.equal(acc.lastError, 'AUTH_FAILED');
    tick(10);
    const before = wf.calls.length;
    await poll();
    assert.equal(wf.calls.length, before, 'спрян акаунт — без заявка');
  });

  test('109: switching the module off deletes the login and lowers the flag; positions stay', async () => {
    const r = await call(h, 'POST', '/api/v1/modules/TELEMATICS/disable', {
      cookie: owner,
      body: await reauth(A),
    });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(await h.db.telematicsAccount.count({ where: { companyId: A.id } }), 0);
    const p = await h.db.complianceProfile.findUniqueOrThrow({ where: { companyId: A.id } });
    assert.equal(p.telematicsPositions, false);
    assert.equal(
      await h.db.positionSample.count({ where: { companyId: A.id, source: 'TELEMATICS' } }),
      1,
    );
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer });
    assert.equal((me.json.profile as { telematics: unknown }).telematics, null);
  });
});
