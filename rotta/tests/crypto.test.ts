import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import {
  decryptFile,
  decryptSecret,
  encryptFile,
  encryptSecret,
  randomToken,
  sha256Hex,
  splitToken,
} from '../src/auth/crypto.js';

const master = Buffer.alloc(32, 7).toString('base64');

test('файлът се дешифрира само със същата фирма и същото id (H7)', () => {
  const company = randomUUID();
  const id = randomUUID();
  const plain = Buffer.from('снимка на DDT');
  const box = encryptFile(plain, master, company, id);
  assert.ok(!box.includes(plain), 'на диска няма открит текст');
  assert.deepEqual(decryptFile(box, master, company, id), plain);
  assert.throws(() => decryptFile(box, master, company, randomUUID()), 'чуждо id (AAD)');
  assert.throws(() => decryptFile(box, master, randomUUID(), id), 'чужда фирма (HKDF)');
  const tampered = Buffer.from(box);
  tampered[tampered.length - 1] = (tampered.at(-1) ?? 0) ^ 1;
  assert.throws(() => decryptFile(tampered, master, company, id), 'подправен файл');
});

test('шифрованите тайни се връщат и не са в открит вид', () => {
  const enc = encryptSecret('JBSWY3DPEHPK3PXP', master);
  assert.ok(!enc.includes('JBSWY3DPEHPK3PXP'));
  assert.equal(decryptSecret(enc, master), 'JBSWY3DPEHPK3PXP');
});

test('токените: 128 бита по подразбиране, url-safe, id.secret', () => {
  const t = randomToken();
  assert.match(t, /^[A-Za-z0-9_-]{22}$/);
  assert.notEqual(randomToken(), randomToken());
  assert.equal(sha256Hex('a').length, 64);
  assert.deepEqual(splitToken('abc.def'), { id: 'abc', secret: 'def' });
  assert.equal(splitToken('nodot'), null);
  assert.equal(splitToken('a.b.c'), null);
});
