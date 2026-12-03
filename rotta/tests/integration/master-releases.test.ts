import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  enabled,
  startHarness,
  seedCompany,
  createUser,
  login,
  call,
  currentTotp,
  activateDevice,
  type DeviceTokens,
  type Harness,
  type SeedCompany,
  type SeedUser,
} from './harness.js';
import { apk, zip } from '../apk-fixture.js';

/** Изданията на приложението от мастър панела (SPEC инв. 64). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

describe('издания на приложението от мастър панела (П3)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;
  let master: SeedUser;
  let cookie: string;
  let dev: DeviceTokens;
  let dir: string;

  const reauth = async () => {
    await h.db.user.update({ where: { id: master.id }, data: { totpLastStep: null } });
    return { password: master.password, totpCode: currentTotp(master) };
  };
  const upload = (body: Buffer, q = 'minSupported=9') =>
    call(h, 'POST', `/api/v1/master/releases?${q}`, {
      cookie,
      raw: body,
      type: 'application/vnd.android.package-archive',
    });
  const latest = async () =>
    (await call(h, 'GET', '/api/driver/v1/app/latest', { bearer: dev.accessToken })).json
      .latest as {
      versionCode: number;
      sha256: string;
    } | null;

  before(async () => {
    dir = await mkdtemp(join(tmpdir(), 'rotta-releases-'));
    h = await startHarness({ appReleaseDir: dir, maxApkBytes: 64 * 1024 });
    A = await seedCompany(h, 'alfa');
    master = await createUser(h, 'master@carbonstealth.test', { totp: true, platformAdmin: true });
    cookie = await login(h, master);
    dev = await activateDevice(h, await login(h, A.users.DISPATCHER), A.drivers[0]!.id);
  });
  after(async () => {
    await h?.close();
  });

  test('64: само мастър; само APK на Rotta; таван на размера; версията веднъж; minSupported ≤ versionCode', async () => {
    const owner = await login(h, A.users.OWNER);
    const notMaster = await call(h, 'POST', '/api/v1/master/releases', {
      cookie: owner,
      raw: apk(1),
      type: 'application/vnd.android.package-archive',
    });
    assert.equal(notMaster.status, 403);
    const pdf = await upload(Buffer.from('%PDF-1.7 not an apk'));
    assert.equal(pdf.status, 415);
    assert.equal(pdf.json.error, 'NOT_APK');
    const plain = await upload(zip({ 'readme.txt': 'AndroidManifest.xml is only text here' }));
    assert.equal(plain.json.error, 'NOT_APK', 'ZIP без AndroidManifest.xml');
    const text = await upload(zip({ 'AndroidManifest.xml': '<manifest versionCode="9"/>' }));
    assert.equal(
      text.json.error,
      'NOT_APK',
      'манифестът не е двоичен — версията не може да се прочете',
    );
    const big = await upload(Buffer.concat([apk(1), Buffer.alloc(70 * 1024, 1)]));
    assert.equal(big.status, 413);
    for (const other of [
      'eu.carbonstealth.rotta.demo',
      'eu.carbonstealth.rotta.debug',
      'com.example',
    ]) {
      const r = await upload(apk(30, '0.30.0', other), 'minSupported=1');
      assert.equal(r.status, 422, other);
      assert.equal(r.json.error, 'WRONG_APP');
    }
    const min = await upload(apk(5), 'minSupported=6');
    assert.equal(min.status, 400);
    assert.equal(min.json.error, 'MIN_SUPPORTED');
    assert.equal((await upload(apk(5), 'minSupported=0')).status, 400);
    const leftovers = (await readdir(dir)).filter((f) => f.endsWith('.part'));
    assert.deepEqual(leftovers, [], 'отказаните не оставят файлове');
    assert.equal(await h.db.appRelease.count(), 0);
  });

  test('64: версията идва от APK-то — ръчно число не се приема; празен минимум = тази версия', async () => {
    // Грешката от 03.12.2026: „123“ на ръка, а файлът е versionCode 1 → телефоните искат обновяване безкрай.
    const up = await upload(
      apk(3, '0.3.0', undefined, 'manual'),
      'versionCode=123&versionName=9.9.9',
    );
    assert.equal(up.status, 201, JSON.stringify(up.json));
    const r = up.json.release as {
      id: string;
      versionCode: number;
      versionName: string;
      minSupported: number;
    };
    assert.deepEqual(
      { code: r.versionCode, name: r.versionName, min: r.minSupported },
      { code: 3, name: '0.3.0', min: 3 },
    );
    await h.db.appRelease.delete({ where: { id: r.id } });
  });

  test('64: публикуването проверява файла — издание, чийто APK е с друга версия, не стига до телефоните', async () => {
    // Издание от старото качване: в базата 123, а във файла 1.
    await writeFile(join(dir, 'rotta-123.apk'), apk(1, '0.1.0', undefined, 'legacy'));
    const bad = await h.db.appRelease.create({
      data: {
        versionCode: 123,
        versionName: '0.1.0',
        minSupported: 123,
        file: 'rotta-123.apk',
        sha256: sha(apk(1, '0.1.0', undefined, 'legacy')),
        sizeBytes: 1,
      },
    });
    const pub = await call(h, 'POST', `/api/v1/master/releases/${bad.id}/publish`, {
      cookie,
      body: await reauth(),
    });
    assert.equal(pub.status, 409);
    assert.equal(pub.json.error, 'VERSION_MISMATCH');
    assert.equal(await latest(), null, 'нищо не е публикувано');
    await h.db.appRelease.delete({ where: { id: bad.id } });
  });

  test('64: каченото не е публикувано; публикуване с повторен вход; връщане към по-старо', async () => {
    const v14 = apk(14, '1.4.0');
    const up = await upload(v14);
    assert.equal(up.status, 201, JSON.stringify(up.json));
    const r14 = up.json.release as { id: string; sha256: string; active: boolean };
    assert.equal(r14.sha256, sha(v14));
    assert.equal(r14.active, false);
    assert.equal(await latest(), null, 'не е публикувано');
    assert.equal(
      (await upload(apk(14, '1.4.0', undefined, 'again'))).status,
      409,
      'същият versionCode',
    );

    const noAuth = await call(h, 'POST', `/api/v1/master/releases/${r14.id}/publish`, {
      cookie,
      body: { password: master.password, totpCode: '000000' },
    });
    assert.equal(noAuth.status, 401);
    const pub = await call(h, 'POST', `/api/v1/master/releases/${r14.id}/publish`, {
      cookie,
      body: await reauth(),
    });
    assert.equal(pub.status, 200, JSON.stringify(pub.json));
    assert.deepEqual(
      { code: (await latest())!.versionCode, sha: (await latest())!.sha256 },
      { code: 14, sha: sha(v14) },
    );
    const file = await call(h, 'GET', '/api/driver/v1/app/apk', { bearer: dev.accessToken });
    assert.equal(sha(file.body), sha(v14), 'телефонът сваля точно каченото');
    const json = JSON.parse(await readFile(join(dir, 'release.json'), 'utf8')) as {
      versionCode: number;
    };
    assert.equal(json.versionCode, 14);

    const v15 = apk(15, '1.5.0');
    const up15 = await upload(v15, 'minSupported=14');
    const r15 = up15.json.release as { id: string };
    await call(h, 'POST', `/api/v1/master/releases/${r15.id}/publish`, {
      cookie,
      body: await reauth(),
    });
    assert.equal((await latest())!.versionCode, 15);
    // Back to 1.4.0 with one click.
    await call(h, 'POST', `/api/v1/master/releases/${r14.id}/publish`, {
      cookie,
      body: await reauth(),
    });
    assert.equal((await latest())!.versionCode, 14);

    const list = await call(h, 'GET', '/api/v1/master/releases', { cookie });
    const rows = list.json.releases as { versionCode: number; active: boolean }[];
    assert.deepEqual(
      rows.map((x) => [x.versionCode, x.active]),
      [
        [15, false],
        [14, true],
      ],
    );
    const audits = await h.db.auditLog.count({ where: { action: 'master.release.publish' } });
    assert.equal(audits, 3);
  });

  test('64: без APP_RELEASE_DIR — RELEASES_OFF', async () => {
    const off = await startHarness();
    try {
      const m = await createUser(off, 'm2@carbonstealth.test', { totp: true, platformAdmin: true });
      const c = await login(off, m);
      const r = await call(off, 'POST', '/api/v1/master/releases', {
        cookie: c,
        raw: apk(1),
        type: 'application/vnd.android.package-archive',
      });
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'RELEASES_OFF');
    } finally {
      await off.close();
    }
  });
});
