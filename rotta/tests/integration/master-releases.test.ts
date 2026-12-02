import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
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

/** Изданията на приложението от мастър панела (SPEC инв. 64). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

/** A real (stored, uncompressed) ZIP with the given entries — enough of an APK for the server's check. */
function zip(entries: Record<string, string>): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, text] of Object.entries(entries)) {
    const n = Buffer.from(name);
    const data = Buffer.from(text);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, data);
    centrals.push(central, n);
    offset += 30 + n.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(entries).length, 8);
  end.writeUInt16LE(Object.keys(entries).length, 10);
  end.writeUInt32LE(cd.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}
const apk = (tag: string): Buffer =>
  zip({ 'AndroidManifest.xml': `<manifest ${tag}/>`, 'classes.dex': `dex ${tag}`.repeat(40) });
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
  const upload = (body: Buffer, q = 'versionCode=14&versionName=1.4.0&minSupported=9') =>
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

  test('64: само мастър; само APK; таван на размера; версията веднъж; minSupported ≤ versionCode', async () => {
    const owner = await login(h, A.users.OWNER);
    const notMaster = await call(
      h,
      'POST',
      '/api/v1/master/releases?versionCode=1&versionName=1&minSupported=1',
      {
        cookie: owner,
        raw: apk('x'),
        type: 'application/vnd.android.package-archive',
      },
    );
    assert.equal(notMaster.status, 403);
    const pdf = await upload(Buffer.from('%PDF-1.7 not an apk'));
    assert.equal(pdf.status, 415);
    assert.equal(pdf.json.error, 'NOT_APK');
    const plain = await upload(zip({ 'readme.txt': 'AndroidManifest.xml is only text here' }));
    assert.equal(plain.json.error, 'NOT_APK', 'ZIP без AndroidManifest.xml');
    const big = await upload(Buffer.concat([apk('big'), Buffer.alloc(70 * 1024, 1)]));
    assert.equal(big.status, 413);
    assert.equal(
      (await upload(apk('a'), 'versionCode=5&versionName=0.5&minSupported=6')).status,
      400,
    );
    assert.equal(
      (await upload(apk('a'), 'versionCode=0&versionName=0.5&minSupported=0')).status,
      400,
    );
    const leftovers = (await readdir(dir)).filter((f) => f.endsWith('.part'));
    assert.deepEqual(leftovers, [], 'отказаните не оставят файлове');
  });

  test('64: каченото не е публикувано; публикуване с повторен вход; връщане към по-старо', async () => {
    const v14 = apk('v14');
    const up = await upload(v14);
    assert.equal(up.status, 201, JSON.stringify(up.json));
    const r14 = up.json.release as { id: string; sha256: string; active: boolean };
    assert.equal(r14.sha256, sha(v14));
    assert.equal(r14.active, false);
    assert.equal(await latest(), null, 'не е публикувано');
    assert.equal((await upload(apk('again'))).status, 409, 'същият versionCode');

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

    const v15 = apk('v15');
    const up15 = await upload(v15, 'versionCode=15&versionName=1.5.0&minSupported=14');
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
      const r = await call(
        off,
        'POST',
        '/api/v1/master/releases?versionCode=1&versionName=1&minSupported=1',
        {
          cookie: c,
          raw: apk('x'),
          type: 'application/vnd.android.package-archive',
        },
      );
      assert.equal(r.status, 409);
      assert.equal(r.json.error, 'RELEASES_OFF');
    } finally {
      await off.close();
    }
  });
});
