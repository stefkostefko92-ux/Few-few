import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  createTrip,
  enableTracking,
  currentTotp,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { closeStaleSessions, purgeExpired } from '../../src/services/maintenance.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const iso = (msAgo: number): string => new Date(Date.now() - msAgo).toISOString();

describe('шофьор: устройство, синхронизация, GPS, файлове (критерии 5–8)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let dispA: string;
  let dispB: string;

  before(async () => {
    h = await startHarness({ maxImagePixels: 10_000 });
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    dispA = await login(h, A.users.DISPATCHER);
    dispB = await login(h, B.users.DISPATCHER);
  });
  after(async () => {
    await h?.close();
  });

  test('5: кодът важи веднъж, изтича и пада след 5 грешни опита', async () => {
    const c = await call(h, 'POST', `/api/v1/drivers/${A.drivers[0]!.id}/activation-code`, {
      cookie: dispA,
    });
    assert.equal(c.status, 201);
    const code = String(c.json.code);
    assert.match(code, /^[0-9a-f-]{36}\.[A-Za-z0-9_-]{22}$/, 'id.secret, 128 бита');
    const ok = await call(h, 'POST', '/api/driver/v1/activate', { body: { code }, origin: null });
    assert.equal(ok.status, 200);
    const again = await call(h, 'POST', '/api/driver/v1/activate', {
      body: { code },
      origin: null,
    });
    assert.equal(again.status, 401);

    const c2 = await call(h, 'POST', `/api/v1/drivers/${A.drivers[0]!.id}/activation-code`, {
      cookie: dispA,
    });
    const [id, secret] = String(c2.json.code).split('.') as [string, string];
    for (let i = 0; i < 5; i++) {
      await call(h, 'POST', '/api/driver/v1/activate', {
        body: { code: `${id}.${'A'.repeat(22)}` },
        origin: null,
      });
    }
    const late = await call(h, 'POST', '/api/driver/v1/activate', {
      body: { code: `${id}.${secret}` },
      origin: null,
    });
    assert.equal(late.status, 401, 'след 5 грешни опита кодът е мъртъв');

    const c3 = await call(h, 'POST', `/api/v1/drivers/${A.drivers[0]!.id}/activation-code`, {
      cookie: dispA,
    });
    await h.db.activationCode.updateMany({
      where: { id: String(c3.json.code).split('.')[0] },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    const expired = await call(h, 'POST', '/api/driver/v1/activate', {
      body: { code: c3.json.code },
      origin: null,
    });
    assert.equal(expired.status, 401);
  });

  test('5: refresh се сменя; повторна употреба отписва устройството', async () => {
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const r1 = await call(h, 'POST', '/api/driver/v1/token/refresh', {
      body: { refreshToken: d.refreshToken },
      origin: null,
    });
    assert.equal(r1.status, 200);
    assert.notEqual(r1.json.refreshToken, d.refreshToken);
    // Наследникът е ползван — значи старият токен е у някой друг (прозорецът от инв. 36 не важи).
    const r2 = await call(h, 'POST', '/api/driver/v1/token/refresh', {
      body: { refreshToken: r1.json.refreshToken },
      origin: null,
    });
    assert.equal(r2.status, 200);
    const reuse = await call(h, 'POST', '/api/driver/v1/token/refresh', {
      body: { refreshToken: d.refreshToken },
      origin: null,
    });
    assert.equal(reuse.status, 401);
    const after = await call(h, 'GET', '/api/driver/v1/trips', {
      bearer: String(r2.json.accessToken),
    });
    assert.equal(after.status, 401, 'устройството е отписано — и новият токен пада');
  });

  test('5: деактивиран шофьор → 401 още на следващата заявка (H2)', async () => {
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Temp', lastName: 'Driver' },
    });
    const d = await activateDevice(h, dispA, drv.id);
    assert.equal(
      (await call(h, 'GET', '/api/driver/v1/trips', { bearer: d.accessToken })).status,
      200,
    );
    const mgr = await login(h, A.users.MANAGER);
    const off = await call(h, 'POST', `/api/v1/drivers/${drv.id}/deactivate`, { cookie: mgr });
    assert.equal(off.status, 200);
    assert.equal(
      (await call(h, 'GET', '/api/driver/v1/trips', { bearer: d.accessToken })).status,
      401,
    );
  });

  test('6: идемпотентност, чужд курс, конфликт, еднакъв opId в две фирми (C3)', async () => {
    const d1 = await activateDevice(h, dispA, A.drivers[0]!.id);
    const d1b = await activateDevice(h, dispA, A.drivers[0]!.id);
    const d2 = await activateDevice(h, dispA, A.drivers[1]!.id);
    const dB = await activateDevice(h, dispB, B.drivers[0]!.id);
    const t1 = await createTrip(h, dispA, A.drivers[0]!.id);
    const tB = await createTrip(h, dispB, B.drivers[0]!.id);
    const opId = randomUUID();
    const op = (stopId: string) => ({
      opId,
      type: 'STOP_COMPLETE',
      stopId,
      completedAt: iso(1000),
      outcomeCode: 'OK',
    });

    const s1 = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d1.accessToken,
      body: { ops: [op(t1.stopIds[0]!)] },
    });
    assert.equal(s1.status, 200);
    const res1 = (s1.json.results as { status: string }[])[0];
    assert.equal(res1?.status, 'APPLIED');
    const again = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d1.accessToken,
      body: { ops: [op(t1.stopIds[0]!)] },
    });
    assert.deepEqual(again.json.results, s1.json.results, 'един и същ резултат');
    const stop = await h.db.stop.findUniqueOrThrow({ where: { id: t1.stopIds[0]! } });
    assert.equal(stop.version, 1, 'приложено веднъж');

    const foreign = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d2.accessToken,
      body: { ops: [{ ...op(t1.stopIds[1]!), opId: randomUUID() }] },
    });
    assert.equal((foreign.json.results as { status: string }[])[0]?.status, 'NOT_FOUND');

    const sameOpOtherCompany = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: dB.accessToken,
      body: { ops: [op(tB.stopIds[0]!)] },
    });
    assert.equal((sameOpOtherCompany.json.results as { status: string }[])[0]?.status, 'APPLIED');
    const stopB = await h.db.stop.findUniqueOrThrow({ where: { id: tB.stopIds[0]! } });
    assert.equal(stopB.status, 'DONE', 'операцията наистина е приложена във фирма B');
    assert.equal(stopB.completedByDeviceId, dB.deviceId);

    const first = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d1.accessToken,
      body: { ops: [{ ...op(t1.stopIds[1]!), opId: randomUUID(), collectedCents: 12_000 }] },
    });
    assert.equal((first.json.results as { status: string }[])[0]?.status, 'APPLIED');
    const second = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d1b.accessToken,
      body: { ops: [{ ...op(t1.stopIds[1]!), opId: randomUUID() }] },
    });
    const r2 = (second.json.results as { status: string; stop?: { status: string } }[])[0];
    assert.equal(r2?.status, 'CONFLICT');
    assert.equal(r2?.stop?.status, 'DONE', 'със сървърното състояние');

    const bad = await call(h, 'POST', '/api/driver/v1/sync', {
      bearer: d1.accessToken,
      body: { ops: [{ ...op(t1.stopIds[1]!), opId: randomUUID(), collectedCents: 12.5 }] },
    });
    assert.equal(bad.status, 400, 'дробни центове');
  });

  test('7: профилът — без правно основание няма проследяване; PUT само от OWNER с повторен вход', async () => {
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const t = await createTrip(h, dispA, A.drivers[0]!.id);
    const start = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    assert.equal(start.status, 409);
    assert.equal(start.json.error, 'TRACKING_NOT_AUTHORIZED');
    const pos = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId: randomUUID(), samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }] },
    });
    assert.equal(pos.status, 409);
    assert.equal(pos.json.error, 'TRACKING_NOT_AUTHORIZED');

    const owner = await login(h, A.users.OWNER);
    const admin = await login(h, A.users.ADMIN);
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#fff' } })
      .png()
      .toBuffer();
    const doc = await call(h, 'POST', '/api/v1/compliance-profile/document', {
      cookie: owner,
      raw: png,
      type: 'image/png',
    });
    assert.equal(doc.status, 201);
    const body = {
      active: true,
      legalBasis: 'INL_AUTHORIZATION',
      legalReference: 'INL-BO-2026-0042',
      legalDate: '2026-10-01',
      legalDocumentId: doc.json.id,
      samplingSeconds: 120,
      samplingJustification: 'Consegne urbane con finestre orarie di 15 minuti',
      retentionDays: 30,
      maxSessionHours: 14,
      liveViewRoles: ['MANAGER', 'DISPATCHER'],
      accessPurposes: ['OPERATIONS'],
    };
    assert.equal(
      (await call(h, 'PUT', '/api/v1/compliance-profile', { cookie: admin, body })).status,
      403,
    );
    const noReauth = await call(h, 'PUT', '/api/v1/compliance-profile', { cookie: owner, body });
    assert.equal(noReauth.status, 401);
    const reauth = { password: A.users.OWNER.password };
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const viewer = await call(h, 'PUT', '/api/v1/compliance-profile', {
      cookie: owner,
      body: {
        ...body,
        ...reauth,
        totpCode: currentTotp(A.users.OWNER),
        liveViewRoles: ['VIEWER'],
      },
    });
    assert.equal(viewer.status, 400, 'VIEWER не вижда позиции на живо');
    const noDoc = await call(h, 'PUT', '/api/v1/compliance-profile', {
      cookie: owner,
      body: {
        ...body,
        ...reauth,
        totpCode: currentTotp(A.users.OWNER),
        legalDocumentId: undefined,
      },
    });
    assert.equal(noDoc.status, 400);
    // Под 300 с — само с писмена обосновка (DPIA; Garante docweb 9023246).
    const noJustification = await call(h, 'PUT', '/api/v1/compliance-profile', {
      cookie: owner,
      body: {
        ...body,
        ...reauth,
        totpCode: currentTotp(A.users.OWNER),
        samplingJustification: undefined,
      },
    });
    assert.equal(noJustification.status, 400);
    assert.equal(noJustification.json.error, 'SAMPLING_JUSTIFICATION_REQUIRED');
    for (const bad of [
      { samplingSeconds: 119 },
      { samplingSeconds: 901 },
      { retentionDays: 0 },
      { retentionDays: 91 },
    ]) {
      const r = await call(h, 'PUT', '/api/v1/compliance-profile', {
        cookie: owner,
        body: { ...body, ...reauth, totpCode: currentTotp(A.users.OWNER), ...bad },
      });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const ok = await call(h, 'PUT', '/api/v1/compliance-profile', {
      cookie: owner,
      body: { ...body, ...reauth, totpCode: currentTotp(A.users.OWNER) },
    });
    assert.equal(ok.status, 200);
    const read = await call(h, 'GET', '/api/v1/compliance-profile', { cookie: owner });
    assert.equal(
      (read.json.profile as { legalDocumentId: string }).legalDocumentId,
      body.legalDocumentId,
      'офисът вижда кой документ е качен и не го качва наново',
    );
    const audit = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'compliance.update' },
    });
    assert.ok(audit);
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: d.accessToken });
    assert.equal(me.status, 200);
    assert.equal((me.json.profile as { active: boolean }).active, true);
    assert.equal((me.json.profile as { retentionDays: number }).retentionDays, 30);
  });

  test('7: сесията — само от устройството; почивка; честота; край; координати не в логовете', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120 });
    const d = await activateDevice(h, dispA, A.drivers[1]!.id);
    const t = await createTrip(h, dispA, A.drivers[1]!.id);
    const patched = await call(h, 'PATCH', `/api/v1/trips/${t.tripId}`, {
      cookie: dispA,
      body: { status: 'IN_PROGRESS' },
    });
    assert.equal(patched.status, 200, 'офисът наистина сложи IN_PROGRESS');
    const foreignTrip = await createTrip(h, dispA, A.drivers[0]!.id);
    const startForeign = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: foreignTrip.tripId },
    });
    assert.equal(startForeign.status, 404, 'чужд курс в същата фирма');
    const noSession = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId: randomUUID(), samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }] },
    });
    assert.equal(noSession.status, 409, 'офисът не отваря сесия');
    assert.equal(noSession.json.error, 'NO_SESSION');

    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    assert.equal(s.status, 200);
    const sessionId = String(s.json.sessionId);
    const p1 = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId,
        samples: [
          { recordedAt: iso(0), lat: 44.4948871, lng: 11.3426163, accuracyM: 14, speedKmh: 90 },
          { recordedAt: iso(-1000), lat: 44.495, lng: 11.343 },
          { recordedAt: iso(-10 * 60_000), lat: 44.5, lng: 11.35 },
        ],
      },
    });
    assert.equal(p1.status, 200);
    assert.equal(p1.json.accepted, 1);
    assert.deepEqual(
      (p1.json.rejected as { reason: string }[]).map((r) => r.reason),
      ['TOO_DENSE', 'OUT_OF_WINDOW'],
    );
    const row = await h.db.positionSample.findFirstOrThrow({ where: { tripId: t.tripId } });
    assert.equal(row.lat, 44.4949);
    assert.equal(row.accuracyM, 10);

    await call(h, 'POST', '/api/driver/v1/tracking/break', {
      bearer: d.accessToken,
      body: { sessionId },
    });
    const onBreak = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId, samples: [{ recordedAt: iso(-90_000), lat: 44.6, lng: 11.4 }] },
    });
    assert.deepEqual(
      (onBreak.json.rejected as { reason: string }[]).map((r) => r.reason),
      ['ON_BREAK'],
    );
    await call(h, 'POST', '/api/driver/v1/tracking/resume', {
      bearer: d.accessToken,
      body: { sessionId },
    });
    await call(h, 'POST', '/api/driver/v1/tracking/stop', {
      bearer: d.accessToken,
      body: { sessionId },
    });
    const afterStop = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId, samples: [{ recordedAt: iso(0), lat: 44.7, lng: 11.5 }] },
    });
    assert.equal(afterStop.status, 409);

    const invalid = await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: { sessionId, samples: [{ recordedAt: iso(0), lat: 912.345678, lng: 11.5 }] },
    });
    assert.equal(invalid.status, 400);
    const logs = h.logs.join('');
    for (const leak of ['912.345678', '44.4948871', '11.3426163']) {
      assert.ok(!logs.includes(leak), `в логовете: ${leak}`);
    }
  });

  test('7: позиции на живо и история — роли, одит, чужда фирма', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120 });
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Live', lastName: 'X' },
    });
    const d = await activateDevice(h, dispA, drv.id);
    const t = await createTrip(h, dispA, drv.id);
    const live0 = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId: String(live0.json.sessionId),
        samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }],
      },
    });
    const viewer = await login(h, A.users.VIEWER);
    assert.equal(
      (await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: viewer })).status,
      403,
    );
    const live = await call(h, 'GET', '/api/v1/live?purpose=OPERATIONS', { cookie: dispA });
    assert.equal(live.status, 200);
    assert.ok(JSON.stringify(live.json).includes(drv.id));
    const hist = await call(h, 'GET', `/api/v1/trips/${t.tripId}/positions?purpose=OPERATIONS`, {
      cookie: dispA,
    });
    assert.equal(hist.status, 200);
    assert.equal((hist.json.positions as unknown[]).length, 1);
    for (const action of ['positions.live', 'positions.history']) {
      const a = await h.db.auditLog.findFirst({
        where: { companyId: A.id, action, subjectDriverId: drv.id },
      });
      assert.ok(a, `одит ${action}`);
    }
    assert.equal(
      (
        await call(h, 'GET', `/api/v1/trips/${t.tripId}/positions?purpose=OPERATIONS`, {
          cookie: dispB,
        })
      ).status,
      404,
    );
  });

  test('7: сесията се затваря сама; изключен профил затваря сесиите; срокът не важи назад', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120, retentionDays: 30 });
    const drv = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Auto', lastName: 'Y' },
    });
    const d = await activateDevice(h, dispA, drv.id);
    const t = await createTrip(h, dispA, drv.id);
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId: String(s.json.sessionId),
        samples: [{ recordedAt: iso(0), lat: 44.5, lng: 11.3 }],
      },
    });
    const sample = await h.db.positionSample.findFirstOrThrow({ where: { tripId: t.tripId } });
    await enableTracking(h, A.id, { samplingSeconds: 120, retentionDays: 90 });
    const same = await h.db.positionSample.findUniqueOrThrow({ where: { id: sample.id } });
    assert.equal(same.purgeAt.getTime(), sample.purgeAt.getTime(), 'удълженият срок не важи назад');

    // Контрол: сесия на 13 ч (под тавана от 14) остава отворена.
    const young = await h.db.driver.create({
      data: { companyId: A.id, firstName: 'Young', lastName: 'Z' },
    });
    const dy = await activateDevice(h, dispA, young.id);
    const ty = await createTrip(h, dispA, young.id);
    const sy = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: dy.accessToken,
      body: { tripId: ty.tripId },
    });
    await h.db.trackingSession.update({
      where: { id: String(sy.json.sessionId) },
      data: { startedAt: new Date(Date.now() - 13 * 3_600_000) },
    });
    await h.db.trackingSession.update({
      where: { id: String(s.json.sessionId) },
      data: { startedAt: new Date(Date.now() - 15 * 3_600_000) },
    });
    await closeStaleSessions(h.db, new Date());
    const closed = await h.db.trackingSession.findUniqueOrThrow({
      where: { id: String(s.json.sessionId) },
    });
    assert.equal(closed.endReason, 'AUTO_TIMEOUT');
    const stillOpen = await h.db.trackingSession.findUniqueOrThrow({
      where: { id: String(sy.json.sessionId) },
    });
    assert.equal(stillOpen.endedAt, null, 'под тавана — остава отворена');

    const keep = await h.db.positionSample.create({
      data: {
        companyId: A.id,
        sessionId: sample.sessionId,
        tripId: sample.tripId,
        driverId: sample.driverId,
        recordedAt: new Date(),
        lat: 44.6,
        lng: 11.4,
        purgeAt: new Date(Date.now() + 86_400_000),
      },
    });
    await h.db.positionSample.update({
      where: { id: sample.id },
      data: { purgeAt: new Date(Date.now() - 1000) },
    });
    await purgeExpired(h.db, new Date());
    assert.equal(await h.db.positionSample.count({ where: { id: sample.id } }), 0);
    assert.equal(
      await h.db.positionSample.count({ where: { id: keep.id } }),
      1,
      'контрол: пробата в срок остава',
    );

    // Сесия на фирма B — не се пипа, когато A изключи профила си.
    await enableTracking(h, B.id, { samplingSeconds: 120 });
    const dBs = await activateDevice(h, dispB, B.drivers[1]!.id);
    const tBs = await createTrip(h, dispB, B.drivers[1]!.id);
    const sB = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: dBs.accessToken,
      body: { tripId: tBs.tripId },
    });
    assert.equal(sB.status, 200);

    const s2 = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    assert.equal(s2.status, 200);
    const owner = await login(h, A.users.OWNER);
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const off = await call(h, 'PUT', '/api/v1/compliance-profile', {
      cookie: owner,
      body: {
        active: false,
        samplingSeconds: 300,
        retentionDays: 30,
        maxSessionHours: 14,
        liveViewRoles: ['MANAGER'],
        accessPurposes: ['OPERATIONS'],
        password: A.users.OWNER.password,
        totpCode: currentTotp(A.users.OWNER),
      },
    });
    assert.equal(off.status, 200);
    const s2row = await h.db.trackingSession.findUniqueOrThrow({
      where: { id: String(s2.json.sessionId) },
    });
    assert.equal(s2row.endReason, 'PROFILE_DISABLED');
    assert.equal(
      await h.db.trackingSession.count({ where: { companyId: A.id, endedAt: null } }),
      0,
      'всички сесии на A са затворени',
    );
    const bRow = await h.db.trackingSession.findUniqueOrThrow({
      where: { id: String(sB.json.sessionId) },
    });
    assert.equal(bRow.endedAt, null, 'сесията на B не се пипа');
  });

  test('8: файлове — без EXIF, шифровани, AAD, лимити, вид по байтове, чужда фирма', async () => {
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const t = await createTrip(h, dispA, A.drivers[0]!.id);
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#a33' } })
      .withExif({
        IFD0: { Make: 'SpyCam' },
        IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '44/1 29/1 41/1' },
      })
      .jpeg()
      .toBuffer();
    const up = (stopId: string, raw: Buffer, type = 'image/jpeg', bearer = d.accessToken) =>
      call(h, 'POST', `/api/driver/v1/attachments?stopId=${stopId}&kind=PHOTO`, {
        bearer,
        raw,
        type,
      });
    const a1 = await up(t.stopIds[0]!, jpeg);
    assert.equal(a1.status, 201);
    const a2 = await up(t.stopIds[0]!, jpeg);
    const id1 = String(a1.json.id);
    const id2 = String(a2.json.id);
    const onDisk = await readFile(join(h.config.mediaDir, A.id, `${id1}.bin`));
    assert.ok(!onDisk.includes(Buffer.from('WEBP')), 'шифрован на диска');
    assert.ok(!onDisk.includes(Buffer.from('SpyCam')));

    const got = await call(h, 'GET', `/api/v1/attachments/${id1}`, { cookie: dispA });
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/webp');
    const meta = await sharp(got.body).metadata();
    assert.equal(meta.exif, undefined, 'без EXIF/GPS');

    assert.equal(
      (await call(h, 'GET', `/api/v1/attachments/${id1}`, { cookie: dispB })).status,
      404,
    );

    const f2 = join(h.config.mediaDir, A.id, `${id2}.bin`);
    await writeFile(f2, onDisk);
    const swapped = await call(h, 'GET', `/api/v1/attachments/${id2}`, { cookie: dispA });
    assert.equal(swapped.status, 500, 'чужд шифрован текст на мястото на файла — GCM отказва');
    assert.equal(swapped.json.error, 'FILE_INTEGRITY');
    const gif = Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(32)]);
    assert.equal(
      (await up(t.stopIds[0]!, gif, 'image/jpeg')).status,
      415,
      'GIF с подправена заглавка',
    );

    const big = await sharp({
      create: { width: 200, height: 200, channels: 3, background: '#000' },
    })
      .png()
      .toBuffer();
    assert.equal((await up(t.stopIds[0]!, big, 'image/png')).status, 413);
    assert.equal((await up(t.stopIds[0]!, Buffer.from('%PDF-1.7 fake'), 'image/jpeg')).status, 415);

    const other = await activateDevice(h, dispA, A.drivers[1]!.id);
    assert.equal((await up(t.stopIds[0]!, jpeg, 'image/jpeg', other.accessToken)).status, 404);

    const pod = await call(h, 'GET', `/api/v1/stops/${t.stopIds[0]}/pod.pdf`, { cookie: dispA });
    assert.equal(pod.status, 200);
    assert.equal(pod.headers.get('content-type'), 'application/pdf');
    assert.equal(pod.body.subarray(0, 4).toString(), '%PDF');
  });
});
