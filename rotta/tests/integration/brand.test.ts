import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
} from './harness.js';
import { runPendingJobs } from '../../src/jobs/runner.js';
import { readTarGz } from '../../src/export/tar.js';

/** Логото и цветът на фирмата (SPEC инв. 62). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('бранд на фирмата (М8)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let B: SeedCompany;
  let admin: string;
  let manager: string;
  let viewer: string;
  let adminB: string;
  let dev: DeviceTokens;
  let devB: DeviceTokens;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    B = await seedCompany(h, 'beta');
    admin = await login(h, A.users.ADMIN);
    manager = await login(h, A.users.MANAGER);
    viewer = await login(h, A.users.VIEWER);
    adminB = await login(h, B.users.ADMIN);
    dev = await activateDevice(h, await login(h, A.users.DISPATCHER), A.drivers[0]!.id);
    devB = await activateDevice(h, await login(h, B.users.DISPATCHER), B.drivers[0]!.id);
  });
  after(async () => {
    await h?.close();
  });

  test('62: без бранд — името, без цвят и лого; цветът — само ADMIN+, #RRGGBB с главни букви', async () => {
    const none = await call(h, 'GET', '/api/v1/brand', { cookie: viewer });
    assert.equal(none.status, 200);
    assert.deepEqual(none.json.brand, { name: 'Trasporti alfa', color: null, logo: null });

    assert.equal(
      (await call(h, 'PUT', '/api/v1/brand', { cookie: manager, body: { color: '#1a5fb4' } }))
        .status,
      403,
    );
    for (const bad of [{ color: 'blue' }, { color: '#1a5fb' }, { color: '#1a5fb4', name: 'X' }]) {
      const r = await call(h, 'PUT', '/api/v1/brand', { cookie: admin, body: bad });
      assert.equal(r.status, 400, JSON.stringify(bad));
    }
    const ok = await call(h, 'PUT', '/api/v1/brand', { cookie: admin, body: { color: '#1a5fb4' } });
    assert.equal(ok.status, 200, JSON.stringify(ok.json));
    assert.equal((ok.json.brand as { color: string }).color, '#1A5FB4');
    const a = await h.db.auditLog.findFirst({
      where: { companyId: A.id, action: 'company.brand' },
    });
    assert.ok(a, 'одит');

    const other = await call(h, 'GET', '/api/v1/brand', { cookie: adminB });
    assert.deepEqual(other.json.brand, { name: 'Trasporti beta', color: null, logo: null });
  });

  test('62: логото — WebP до 512 px без метаданни, ETag и 304; лош файл 415, голям 413; чуждо не се вижда', async () => {
    const png = await sharp({
      create: { width: 1200, height: 600, channels: 4, background: '#1a5fb4cc' },
    })
      .png()
      .withExif({ IFD0: { Copyright: 'Trasporti alfa' } })
      .toBuffer();
    assert.equal(
      (await call(h, 'PUT', '/api/v1/brand/logo', { cookie: manager, raw: png, type: 'image/png' }))
        .status,
      403,
    );
    const pdf = Buffer.from('%PDF-1.7 not an image');
    const bad = await call(h, 'PUT', '/api/v1/brand/logo', { cookie: admin, raw: pdf });
    assert.equal(bad.status, 415);
    const huge = Buffer.alloc(2 * 1024 * 1024 + 1, 1);
    assert.equal(
      (await call(h, 'PUT', '/api/v1/brand/logo', { cookie: admin, raw: huge })).status,
      413,
    );

    const up = await call(h, 'PUT', '/api/v1/brand/logo', {
      cookie: admin,
      raw: png,
      type: 'image/png',
    });
    assert.equal(up.status, 200, JSON.stringify(up.json));
    const logo = (up.json.brand as { logo: { sha256: string } }).logo;

    const got = await call(h, 'GET', '/api/v1/brand/logo', { cookie: viewer });
    assert.equal(got.status, 200);
    assert.equal(got.headers.get('content-type'), 'image/webp');
    assert.equal(got.headers.get('etag'), `"${logo.sha256}"`);
    assert.equal(sha(got.body), logo.sha256);
    const meta = await sharp(got.body).metadata();
    assert.equal(meta.format, 'webp');
    assert.deepEqual([meta.width, meta.height], [512, 256], 'до 512 px, пропорцията остава');
    assert.equal(meta.exif, undefined, 'без метаданни');
    assert.equal(meta.hasAlpha, true, 'прозрачността остава');

    const same = await fetch(`${h.base}/api/v1/brand/logo`, {
      headers: { cookie: viewer, 'if-none-match': `"${logo.sha256}"` },
    });
    assert.equal(same.status, 304);

    const foreign = await call(h, 'GET', '/api/v1/brand/logo', { cookie: adminB });
    assert.equal(foreign.status, 404);
    assert.equal(foreign.json.error, 'NO_LOGO');
    assert.ok(
      await h.db.auditLog.findFirst({ where: { companyId: A.id, action: 'company.logo' } }),
      'одит',
    );
  });

  test('62: телефонът вижда името, цвета и SHA-256 на логото и сваля само своето', async () => {
    const me = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: dev.accessToken });
    assert.equal(me.status, 200);
    const company = me.json.company as { name: string; color: string; logo: string };
    assert.equal(company.name, 'Trasporti alfa');
    assert.equal(company.color, '#1A5FB4');
    assert.match(company.logo, /^[0-9a-f]{64}$/);

    const anon = await fetch(`${h.base}/api/driver/v1/brand/logo`);
    assert.equal(anon.status, 401);
    const file = await call(h, 'GET', '/api/driver/v1/brand/logo', { bearer: dev.accessToken });
    assert.equal(file.status, 200);
    assert.equal(sha(file.body), company.logo);

    const meB = await call(h, 'GET', '/api/driver/v1/tracking/me', { bearer: devB.accessToken });
    assert.deepEqual(meB.json.company, { name: 'Trasporti beta', color: null, logo: null });
    const fileB = await call(h, 'GET', '/api/driver/v1/brand/logo', { bearer: devB.accessToken });
    assert.equal(fileB.status, 404);
  });

  test('62: логото и цветът влизат в износа; махнатото лого — 404', async () => {
    const owner = await login(h, A.users.OWNER);
    const ex = await call(h, 'POST', '/api/v1/exports', { cookie: owner, body: {} });
    assert.equal(ex.status, 202);
    const exportId = String(ex.json.id);
    await runPendingJobs({ db: h.db, config: h.config });
    const st = await call(h, 'GET', `/api/v1/exports/${exportId}`, { cookie: owner });
    const dl = await call(h, 'POST', `/api/v1/exports/${exportId}/download`, {
      cookie: owner,
      body: { token: String(st.json.downloadToken) },
    });
    assert.equal(dl.status, 200);
    const files = readTarGz(dl.body);
    const data = JSON.parse(files.find((f) => f.name === 'data.json')!.data.toString('utf8')) as {
      company: { brandColor: string };
    };
    assert.equal(data.company.brandColor, '#1A5FB4');
    const logo = files.find((f) => f.name === 'brand/logo.webp');
    assert.ok(logo, 'логото е в архива');
    assert.equal((await sharp(logo.data).metadata()).format, 'webp');

    assert.equal((await call(h, 'DELETE', '/api/v1/brand/logo', { cookie: manager })).status, 403);
    const del = await call(h, 'DELETE', '/api/v1/brand/logo', { cookie: admin });
    assert.equal(del.status, 200);
    assert.equal((del.json.brand as { logo: unknown }).logo, null);
    assert.equal((await call(h, 'GET', '/api/v1/brand/logo', { cookie: viewer })).status, 404);
    const cleared = await call(h, 'PUT', '/api/v1/brand', { cookie: admin, body: { color: null } });
    assert.equal((cleared.json.brand as { color: unknown }).color, null);
  });
});
