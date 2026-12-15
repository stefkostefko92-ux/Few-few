import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  enabled,
  startHarness,
  seedCompany,
  login,
  call,
  activateDevice,
  type DeviceTokens,
  type Harness,
} from './harness.js';

/** Обновяване от приложението: издание и APK само от нашия сървър (SPEC инв. 61). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('обновяване от приложението (М8)', { skip }, () => {
  let h: Harness;
  let dev: DeviceTokens;
  let dir: string;
  const apk = Buffer.from('PK\u0003\u0004 not really an apk, but bytes are bytes');

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rotta-release-'));
    await writeFile(join(dir, 'rotta-1.4.0.apk'), apk);
    await writeFile(
      join(dir, 'release.json'),
      JSON.stringify({
        versionCode: 14,
        versionName: '1.4.0',
        minSupported: 9,
        file: 'rotta-1.4.0.apk',
      }),
    );
    h = await startHarness({ appReleaseDir: dir });
    const A = await seedCompany(h, 'alfa');
    const disp = await login(h, A.users.DISPATCHER);
    dev = await activateDevice(h, disp, A.drivers[0]!.id);
  });
  after(async () => {
    await h?.close();
  });

  test('61: издание с SHA-256 и размер, смятани от сървъра; APK само за активирано устройство', async () => {
    const r = await call(h, 'GET', '/api/driver/v1/app/latest', { bearer: dev.accessToken });
    assert.equal(r.status, 200);
    assert.deepEqual(r.json.latest, {
      versionCode: 14,
      versionName: '1.4.0',
      minSupported: 9,
      sha256: createHash('sha256').update(apk).digest('hex'),
      sizeBytes: apk.length,
    });
    const anon = await fetch(`${h.base}/api/driver/v1/app/apk`);
    assert.equal(anon.status, 401);
    const file = await fetch(`${h.base}/api/driver/v1/app/apk`, {
      headers: { authorization: `Bearer ${dev.accessToken}` },
    });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), apk);
  });

  test('61: файл с път в името или счупен release.json — няма издание', async () => {
    await writeFile(
      join(dir, 'release.json'),
      JSON.stringify({
        versionCode: 15,
        versionName: '1.5.0',
        minSupported: 9,
        file: '../etc/passwd',
      }),
    );
    const r = await call(h, 'GET', '/api/driver/v1/app/latest', { bearer: dev.accessToken });
    assert.equal(r.status, 200);
    assert.equal(r.json.latest, null);
    const file = await fetch(`${h.base}/api/driver/v1/app/apk`, {
      headers: { authorization: `Bearer ${dev.accessToken}` },
    });
    assert.equal(file.status, 404);
    await writeFile(join(dir, 'release.json'), '{ not json');
    const broken = await call(h, 'GET', '/api/driver/v1/app/latest', { bearer: dev.accessToken });
    assert.equal(broken.json.latest, null);
  });

  test('61: без APP_RELEASE_DIR — latest е null', async () => {
    const off = await startHarness();
    try {
      const C = await seedCompany(off, 'gamma');
      const d = await login(off, C.users.DISPATCHER);
      const phone = await activateDevice(off, d, C.drivers[0]!.id);
      const r = await call(off, 'GET', '/api/driver/v1/app/latest', { bearer: phone.accessToken });
      assert.equal(r.status, 200);
      assert.equal(r.json.latest, null);
    } finally {
      await off.close();
    }
  });
});
