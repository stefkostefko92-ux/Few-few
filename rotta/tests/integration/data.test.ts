import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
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
  type Harness,
  type SeedCompany,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('данни: одит, износ, линк за клиента (критерии 9–11)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
  });
  after(async () => {
    await h?.close();
  });

  test('9: AuditLog не позволява UPDATE и DELETE (тригер в базата)', async () => {
    await h.db.auditLog.create({ data: { companyId: A.id, action: 'test', entity: 'x' } });
    await assert.rejects(h.db.$executeRawUnsafe(`UPDATE "AuditLog" SET "action" = 'forged'`));
    await assert.rejects(h.db.$executeRawUnsafe(`DELETE FROM "AuditLog"`));
  });

  test('10: износът — всичко от фирмата, нищо от друга, одит по шофьор, еднократен линк', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120 });
    const dispA = await login(h, A.users.DISPATCHER);
    const dispB = await login(h, B.users.DISPATCHER);
    const d = await activateDevice(h, dispA, A.drivers[0]!.id);
    const t = await createTrip(h, dispA, A.drivers[0]!.id);
    await createTrip(h, dispB, B.drivers[0]!.id);
    const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
      bearer: d.accessToken,
      body: { tripId: t.tripId },
    });
    await call(h, 'POST', '/api/driver/v1/positions', {
      bearer: d.accessToken,
      body: {
        sessionId: String(s.json.sessionId),
        samples: [{ recordedAt: new Date().toISOString(), lat: 44.5, lng: 11.3 }],
      },
    });
    // Chat and the pre-departure checklist are company data too (Data Act, the contract's art. 6.5).
    await h.db.message.create({
      data: {
        companyId: A.id,
        driverId: A.drivers[0]!.id,
        fromDriver: true,
        authorDeviceId: d.deviceId,
        body: 'Arrivo tra 10 minuti',
        purgeAt: new Date(Date.now() + 90 * 86_400_000),
      },
    });
    const tpl = await h.db.checklistTemplate.create({
      data: { companyId: A.id, items: { create: [{ seq: 1, text: 'Luci' }] } },
      include: { items: true },
    });
    await h.db.checklistRun.create({
      data: {
        companyId: A.id,
        tripId: t.tripId,
        driverId: A.drivers[0]!.id,
        deviceId: d.deviceId,
        templateId: tpl.id,
        submittedAt: new Date(),
        issues: 0,
        answers: { create: [{ itemId: tpl.items[0]!.id, ok: true }] },
      },
    });
    const photo = await sharp({
      create: { width: 16, height: 16, channels: 3, background: '#0a0' },
    })
      .jpeg()
      .toBuffer();
    const att = await call(
      h,
      'POST',
      `/api/driver/v1/attachments?stopId=${t.stopIds[0]}&kind=PHOTO`,
      {
        bearer: d.accessToken,
        raw: photo,
        type: 'image/jpeg',
      },
    );
    assert.equal(att.status, 201);

    const ownerA = await login(h, A.users.OWNER);
    const ownerB = await login(h, B.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: ownerA, body: {} });
    assert.equal(ex.status, 202);
    const exportId = String(ex.json.id);
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${exportId}`, { cookie: ownerA });
    assert.equal(st.json.status, 'READY');
    const token = String(st.json.downloadToken);
    assert.ok(token.length >= 22);
    const st2 = await call(h, 'GET', `/api/v1/exports/${exportId}`, { cookie: ownerA });
    assert.equal(st2.json.downloadToken, undefined, 'токенът се показва веднъж');

    const foreign = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: ownerB,
      body: { token },
    });
    assert.equal(foreign.status, 404);

    const dl = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: ownerA,
      body: { token },
    });
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'application/gzip');
    const files = readTarGz(dl.body);
    const data = files.find((f) => f.name === 'data.json');
    assert.ok(data);
    const text = data.data.toString('utf8');
    const parsed = JSON.parse(text) as Record<string, unknown[]>;
    assert.ok(text.includes(A.drivers[0]!.id));
    assert.ok(text.includes(t.tripId));
    assert.ok(text.includes(A.vehicleId), 'превозните средства');
    assert.ok(text.includes(A.users.OWNER.email), 'членовете');
    assert.equal(parsed.positions?.length, 1, 'позициите');
    assert.ok(text.includes('Arrivo tra 10 minuti'), 'чатът');
    assert.equal(parsed.checklistTemplates?.length, 1, 'проверките — шаблоните');
    assert.equal(parsed.checklistRuns?.length, 1, 'проверките — отговорите');
    assert.ok(!text.includes(B.id), 'нищо от друга фирма');
    assert.ok(!text.includes(B.drivers[0]!.id));
    assert.ok(!text.includes('beta.test'));
    assert.ok(!text.includes('passwordHash') && !text.includes('totpSecretEnc'), 'без тайни');
    assert.ok(!text.includes('tokenHash') && !text.includes('secretHash'), 'без хешове на токени');
    const photoFile = files.find((f) => f.name === `files/${String(att.json.id)}.webp`);
    assert.ok(photoFile, 'файловете са в архива');
    assert.equal((await sharp(photoFile.data).metadata()).format, 'webp', 'дешифрирани, четими');
    const again = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: ownerA,
      body: { token },
    });
    assert.equal(again.status, 404, 'линкът е еднократен');
    const audits = await h.db.auditLog.findMany({
      where: { companyId: A.id, action: 'positions.export' },
    });
    const subjects = new Set(audits.map((a) => a.subjectDriverId));
    for (const drv of A.drivers) assert.ok(subjects.has(drv.id), `одит за ${drv.id}`);
  });

  test('11: линкът за клиента — без координати, шофьор и номер; отменя се; изтича', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const { tripId, stopIds } = await createTrip(h, disp, A.drivers[0]!.id);
    const withVehicle = await call(h, 'PATCH', `/api/v1/trips/${tripId}`, {
      cookie: disp,
      body: { vehicleId: A.vehicleId },
    });
    assert.equal(withVehicle.status, 200, 'контрол: номерът наистина е на курса');
    const l = await call(h, 'POST', `/api/v1/trips/${tripId}/tracking-link`, { cookie: disp });
    assert.equal(l.status, 201);
    const fresh = await h.db.trackingLink.findUniqueOrThrow({ where: { id: String(l.json.id) } });
    assert.equal(fresh.expiresAt, null, 'преди доставката линкът не изтича');
    const token = String(l.json.token);
    const pub = await call(h, 'GET', `/t/${token}`, { origin: null });
    assert.equal(pub.status, 200);
    const text = JSON.stringify(pub.json);
    const vehicle = await h.db.vehicle.findUniqueOrThrow({ where: { id: A.vehicleId } });
    for (const leak of ['lat', 'lng', 'Autista1', vehicle.plate]) {
      assert.ok(!text.includes(leak), `изтича: ${leak}`);
    }
    assert.match(pub.headers.get('x-robots-tag') ?? '', /noindex/);

    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    for (const stopId of stopIds) {
      await call(h, 'POST', '/api/driver/v1/sync', {
        bearer: d.accessToken,
        body: {
          ops: [
            {
              opId: crypto.randomUUID(),
              type: 'STOP_COMPLETE',
              stopId,
              completedAt: new Date().toISOString(),
            },
          ],
        },
      });
    }
    const link = await h.db.trackingLink.findFirstOrThrow({ where: { tripId } });
    assert.ok(link.expiresAt, 'изтича след последната доставка');
    assert.ok(link.expiresAt.getTime() > Date.now() + 23 * 3_600_000);
    await h.db.trackingLink.update({
      where: { id: link.id },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    assert.equal((await call(h, 'GET', `/t/${token}`, { origin: null })).status, 404);

    const l2 = await call(h, 'POST', `/api/v1/trips/${tripId}/tracking-link`, { cookie: disp });
    assert.equal(
      (await call(h, 'GET', `/t/${String(l2.json.token)}`, { origin: null })).status,
      200,
      'контрол: линкът работи преди отмяната',
    );
    const rev = await call(h, 'DELETE', `/api/v1/tracking-links/${String(l2.json.id)}`, {
      cookie: disp,
    });
    assert.equal(rev.status, 200);
    assert.equal(
      (await call(h, 'GET', `/t/${String(l2.json.token)}`, { origin: null })).status,
      404,
    );
  });
});
