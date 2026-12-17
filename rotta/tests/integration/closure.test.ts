import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { access, readdir } from 'node:fs/promises';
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
import { runPendingJobs } from '../../src/jobs/runner.js';
import { purgeExpired } from '../../src/services/maintenance.js';
import type { PushProvider } from '../../src/push/provider.js';

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const exists = (p: string) =>
  access(p).then(
    () => true,
    () => false,
  );

describe('край на договора, история на шофьора, push (SPEC инв. 31–35)', { skip }, () => {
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

  test('33: шофьорът вижда собствената си история на позициите — само своята', async () => {
    await enableTracking(h, A.id, { samplingSeconds: 120 });
    const disp = await login(h, A.users.DISPATCHER);
    const d1 = await activateDevice(h, disp, A.drivers[0]!.id);
    const d2 = await activateDevice(h, disp, A.drivers[1]!.id);
    for (const [dev, drv] of [
      [d1, A.drivers[0]!.id],
      [d2, A.drivers[1]!.id],
    ] as const) {
      const t = await createTrip(h, disp, drv);
      const s = await call(h, 'POST', '/api/driver/v1/tracking/start', {
        bearer: dev.accessToken,
        body: { tripId: t.tripId },
      });
      const sessionId = String(s.json.sessionId);
      await call(h, 'POST', '/api/driver/v1/positions', {
        bearer: dev.accessToken,
        body: {
          sessionId,
          samples: [{ recordedAt: new Date().toISOString(), lat: 44.5, lng: 11.3 }],
        },
      });
      await call(h, 'POST', '/api/driver/v1/tracking/stop', {
        bearer: dev.accessToken,
        body: { sessionId },
      });
    }
    const mine = await call(h, 'GET', '/api/driver/v1/tracking/history', {
      bearer: d1.accessToken,
    });
    assert.equal(mine.status, 200);
    const rows = mine.json.positions as { lat: number }[];
    assert.equal(rows.length, 1, 'само неговите проби');
    const all = await h.db.positionSample.count({ where: { companyId: A.id } });
    assert.equal(all, 2, 'контрол: във фирмата има и чужди проби');
  });

  test('34: push без съдържание — само „синхронизирай“; токенът се записва', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    const r = await call(h, 'POST', '/api/driver/v1/push-token', {
      bearer: d.accessToken,
      body: { token: 'fcm-token-for-test-0123456789' },
    });
    assert.equal(r.status, 200);
    const sent: { token: string; body: unknown }[] = [];
    const push: PushProvider = {
      enabled: true,
      send: async (token, body) => {
        sent.push({ token, body });
      },
    };
    await createTrip(h, disp, A.drivers[0]!.id);
    await runPendingJobs({ db: h.db, config: h.config, push });
    assert.ok(
      sent.some((s) => s.token === 'fcm-token-for-test-0123456789'),
      'устройството е събудено',
    );
    const text = JSON.stringify(sent);
    for (const leak of ['Cliente', 'Via Roma', 'Bologna', 'Autista', A.id]) {
      assert.ok(!text.includes(leak), `в push: ${leak}`);
    }
  });

  test('9: четири грешни кода и после верният активира; паралелен refresh — един жив токен', async () => {
    const disp = await login(h, A.users.DISPATCHER);
    const c = await call(h, 'POST', `/api/v1/drivers/${A.drivers[1]!.id}/activation-code`, {
      cookie: disp,
    });
    const [id, secret] = String(c.json.code).split('.') as [string, string];
    for (let i = 0; i < 4; i++) {
      await call(h, 'POST', '/api/driver/v1/activate', {
        body: { code: `${id}.${'B'.repeat(22)}` },
        origin: null,
      });
    }
    const ok = await call(h, 'POST', '/api/driver/v1/activate', {
      body: { code: `${id}.${secret}` },
      origin: null,
    });
    assert.equal(ok.status, 200);
    const refresh = String(ok.json.refreshToken);
    const both = await Promise.all(
      [1, 2].map(() =>
        call(h, 'POST', '/api/driver/v1/token/refresh', {
          body: { refreshToken: refresh },
          origin: null,
        }),
      ),
    );
    // Вторият е повтор в прозореца от инв. 36: и двата отговарят, но жив остава само един refresh токен.
    assert.ok(
      both.every((r) => r.status === 200),
      'устройството не се отписва само',
    );
    const deviceId = String(ok.json.deviceId);
    assert.equal(await h.db.refreshToken.count({ where: { deviceId, usedAt: null } }), 1);
  });

  test('27: ADMIN не сваля износа и не изгаря токена', async () => {
    const owner = await login(h, A.users.OWNER);
    const admin = await login(h, A.users.ADMIN);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${String(ex.json.id)}`, { cookie: owner });
    const token = String(st.json.downloadToken);
    const byAdmin = await call(h, 'POST', `/api/v1/exports/${String(ex.json.id)}/download`, {
      cookie: admin,
      body: { token },
    });
    assert.equal(byAdmin.status, 403);
    const byOwner = await call(h, 'POST', `/api/v1/exports/${String(ex.json.id)}/download`, {
      cookie: owner,
      body: { token },
    });
    assert.equal(byOwner.status, 200, 'токенът е цял след опита на ADMIN');
  });

  test('31–32: край на договора — изтриване след 60 дни, включително одита, с протокол', async () => {
    const owner = await login(h, A.users.OWNER);
    const disp = await login(h, A.users.DISPATCHER);
    const d = await activateDevice(h, disp, A.drivers[0]!.id);
    const t = await createTrip(h, disp, A.drivers[0]!.id);
    const photo = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123' } })
      .jpeg()
      .toBuffer();
    await call(h, 'POST', `/api/driver/v1/attachments?stopId=${t.stopIds[0]}&kind=PHOTO`, {
      bearer: d.accessToken,
      raw: photo,
      type: 'image/jpeg',
    });
    const company = await h.db.company.findUniqueOrThrow({ where: { id: A.id } });
    await h.db.auditLog.create({ data: { companyId: B.id, action: 'control', entity: 'Test' } });

    const disp403 = await call(h, 'POST', '/api/v1/company/closure', {
      cookie: disp,
      body: { password: 'x', totpCode: '000000', confirmName: company.name },
    });
    assert.equal(disp403.status, 403, 'само OWNER');
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const wrongName = await call(h, 'POST', '/api/v1/company/closure', {
      cookie: owner,
      body: {
        password: A.users.OWNER.password,
        totpCode: currentTotp(A.users.OWNER),
        confirmName: 'Altra Srl',
      },
    });
    assert.equal(wrongName.status, 400, 'потвърждението с името на фирмата');

    const req = await call(h, 'POST', '/api/v1/company/closure', {
      cookie: owner,
      body: {
        password: A.users.OWNER.password,
        totpCode: currentTotp(A.users.OWNER),
        confirmName: company.name,
      },
    });
    assert.equal(req.status, 202);
    const due = new Date(String(req.json.scheduledFor)).getTime();
    assert.ok(
      due - Date.now() > 59 * 86_400_000,
      '30 дни преход + 30 дни за изтегляне (Data Act, чл. 25, ал. 2)',
    );

    const cancel = await call(h, 'DELETE', '/api/v1/company/closure', { cookie: owner });
    assert.equal(cancel.status, 200);
    await h.db.job.updateMany({ where: { kind: 'ERASE_COMPANY' }, data: { runAt: new Date(0) } });
    await runPendingJobs({ db: h.db, config: h.config });
    assert.ok(await h.db.company.findUnique({ where: { id: A.id } }), 'отменено — нищо не се трие');

    await h.db.contractAcceptance.create({
      data: {
        companyRef: A.id,
        companyName: company.name,
        subject: 'PALLET_VOUCHERS',
        contractVersion: '2026-12.6',
        acceptedAt: new Date(),
        acceptedByName: 'Titolare',
      },
    });
    await h.db.user.update({ where: { id: A.users.OWNER.id }, data: { totpLastStep: null } });
    const again = await call(h, 'POST', '/api/v1/company/closure', {
      cookie: owner,
      body: {
        password: A.users.OWNER.password,
        totpCode: currentTotp(A.users.OWNER),
        confirmName: company.name,
      },
    });
    assert.equal(again.status, 202);
    const past = new Date(Date.now() - 1000);
    await h.db.company.update({ where: { id: A.id }, data: { closureScheduledFor: past } });
    await h.db.job.updateMany({
      where: { kind: 'ERASE_COMPANY', doneAt: null },
      data: { runAt: past },
    });
    assert.ok(await exists(join(h.config.mediaDir, A.id)), 'контрол: файловете са там преди');
    await runPendingJobs({ db: h.db, config: h.config });

    assert.equal(await h.db.company.findUnique({ where: { id: A.id } }), null);
    assert.equal(await h.db.auditLog.count({ where: { companyId: A.id } }), 0, 'одитът също');
    assert.equal(await h.db.positionSample.count({ where: { companyId: A.id } }), 0);
    assert.equal(await h.db.user.findUnique({ where: { id: A.users.OWNER.id } }), null);
    assert.equal(await exists(join(h.config.mediaDir, A.id)), false, 'файловете на диска');
    const record = await h.db.erasureRecord.findFirst({ orderBy: { erasedAt: 'desc' } });
    assert.ok(record, 'протокол за изтриването (чл. 28(3)(g))');
    assert.ok(!JSON.stringify(record).includes(A.id), 'протоколът не носи id-то на фирмата');
    // Доказателството за приемането на версията остава 5 години след края (условия т. 8.3, 9.2).
    const proof = await h.db.contractAcceptance.findFirstOrThrow({ where: { companyRef: A.id } });
    const years = ((proof.purgeAt?.getTime() ?? 0) - Date.now()) / (365.25 * 86_400_000);
    assert.ok(years > 4.99 && years < 5.01, `5 години, не ${years}`);
    await purgeExpired(h.db, new Date(Date.now() + 6 * 365 * 86_400_000));
    assert.equal(await h.db.contractAcceptance.count({ where: { companyRef: A.id } }), 0);

    assert.ok(await h.db.company.findUnique({ where: { id: B.id } }), 'фирма B е непокътната');
    assert.ok((await h.db.auditLog.count({ where: { companyId: B.id } })) > 0);
    await assert.rejects(
      h.db.$executeRawUnsafe(`DELETE FROM "AuditLog" WHERE "companyId" = '${B.id}'`),
      'обикновеното изтриване на одита остава забранено',
    );
    const left = await readdir(h.config.mediaDir);
    assert.ok(!left.includes(A.id));
  });
});
