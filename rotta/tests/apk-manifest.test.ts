import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseBinaryManifest, readApkManifest } from '../src/services/apk-manifest.js';
import { binaryManifest, zip } from './apk-fixture.js';

/** Версията на качено APK се чете от самия файл, не от ръчно въведено число (SPEC инв. 64). */

const fields = { package: 'eu.carbonstealth.rotta', versionCode: 2, versionName: '0.2.0' };

async function onDisk(b: Buffer): Promise<{ path: string; done: () => Promise<void> }> {
  const dir = await mkdtemp(join(tmpdir(), 'rotta-apk-'));
  const path = join(dir, 'x.apk');
  await writeFile(path, b);
  return { path, done: () => rm(dir, { recursive: true, force: true }) };
}

test('64: пакетът, versionCode и versionName от двоичния манифест (UTF-16 и UTF-8 низове)', () => {
  assert.deepEqual(parseBinaryManifest(binaryManifest(fields)), fields);
  assert.deepEqual(parseBinaryManifest(binaryManifest(fields, { utf8: true })), fields);
  const big = { ...fields, versionCode: 2_000_000_123 };
  assert.deepEqual(parseBinaryManifest(binaryManifest(big)), big);
});

test('64: от APK на диска — компресиран и некомпресиран запис', async () => {
  for (const deflate of [true, false]) {
    const f = await onDisk(zip({ 'AndroidManifest.xml': binaryManifest(fields) }, { deflate }));
    try {
      assert.deepEqual(await readApkManifest(f.path), fields);
    } finally {
      await f.done();
    }
  }
});

test('64: текст, счупен или отрязан манифест → null, без изключение', async () => {
  assert.equal(parseBinaryManifest(Buffer.from('<manifest package="x"/>')), null);
  const real = binaryManifest(fields);
  assert.equal(parseBinaryManifest(real.subarray(0, real.length - 40)), null);
  const lying = Buffer.from(real);
  lying.writeUInt32LE(0xffffff, 12); // размер на пула на низовете извън файла
  assert.equal(parseBinaryManifest(lying), null);
  for (const b of [
    zip({ 'AndroidManifest.xml': '<manifest/>' }),
    zip({ 'readme.txt': 'no manifest' }),
    Buffer.from('%PDF-1.7'),
  ]) {
    const f = await onDisk(b);
    try {
      assert.equal(await readApkManifest(f.path), null);
    } finally {
      await f.done();
    }
  }
});

test('64: манифест над 1 MB след разархивиране не се разархивира докрай (zip бомба)', async () => {
  const bomb = Buffer.concat([binaryManifest(fields), Buffer.alloc(3 * 1024 * 1024)]);
  const f = await onDisk(zip({ 'AndroidManifest.xml': bomb }, { deflate: true }));
  try {
    assert.equal(await readApkManifest(f.path), null);
  } finally {
    await f.done();
  }
});
