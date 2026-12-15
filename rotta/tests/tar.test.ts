import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gunzipSync } from 'node:zlib';
import { buildTarGz, readTarGz } from '../src/export/tar.js';

test('tar.gz: файловете се връщат същите (износ по Data Act)', () => {
  const files = [
    { name: 'data.json', data: Buffer.from('{"ok":true}') },
    { name: 'files/0b6c.webp', data: Buffer.alloc(1300, 7) },
  ];
  const gz = buildTarGz(files);
  assert.equal(gunzipSync(gz).length % 512, 0, 'блокове по 512 байта');
  const back = readTarGz(gz);
  assert.deepEqual(
    back.map((f) => f.name),
    ['data.json', 'files/0b6c.webp'],
  );
  assert.deepEqual(back[1]?.data, files[1]?.data);
});

test('tar: отказва път с „..“ или абсолютен', () => {
  assert.throws(() => buildTarGz([{ name: '../etc/passwd', data: Buffer.alloc(1) }]));
  assert.throws(() => buildTarGz([{ name: '/abs', data: Buffer.alloc(1) }]));
});
