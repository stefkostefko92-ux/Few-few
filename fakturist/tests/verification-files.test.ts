import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';

process.env['LEDGER_SEAL_KEY'] ??= randomBytes(32).toString('hex');
process.env['JWT_SECRET'] ??= randomBytes(32).toString('hex');
process.env['DATABASE_URL'] ??= 'postgresql://x@127.0.0.1/x';
process.env['PUBLIC_BASE_URL'] ??= 'http://127.0.0.1:4340';

const { decryptVerificationFile, encryptVerificationFile } = await import('../src/auth/keys.js');
const { VERIFICATION_FILE_MAX, safeFileName, sniffVerificationType } =
  await import('../src/verification/files.js');

/**
 * SPEC 102–103: видът на файла е по сигнатурата, не по името; името се чисти (без път, управляващи
 * знаци, HTML); съдържанието се пази шифровано и е вързано с файла и фирмата (AAD) — копие в чужд ред
 * не се дешифрира.
 */
test('видът — по първите байтове', () => {
  assert.equal(sniffVerificationType(Buffer.from('%PDF-1.7\n…')), 'application/pdf');
  assert.equal(sniffVerificationType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), 'image/jpeg');
  assert.equal(
    sniffVerificationType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])),
    'image/png',
  );
  assert.equal(sniffVerificationType(Buffer.from('<html><script>')), null);
  assert.equal(sniffVerificationType(Buffer.from('GIF89a')), null);
  assert.equal(sniffVerificationType(Buffer.alloc(0)), null);
  assert.equal(VERIFICATION_FILE_MAX, 10 * 1024 * 1024);
});

test('името: без път, управляващи знаци и ъглови скоби; разширението — по вида', () => {
  assert.equal(safeFileName('../../etc/пълномощно.pdf', 'application/pdf'), 'пълномощно.pdf');
  assert.equal(
    safeFileName('C:\\Users\\x\\<script>декл.PDF', 'application/pdf'),
    'script декл.pdf',
  );
  assert.equal(safeFileName('скан.exe', 'image/png'), 'скан.exe.png');
  assert.equal(safeFileName('\u0000\u0007', 'image/jpeg'), 'dokument.jpg');
  assert.ok(safeFileName('a'.repeat(500), 'application/pdf').length <= 104);
});

test('шифроването: обратимо, вързано с файла и фирмата; подправено — грешка', () => {
  const plain = Buffer.from('%PDF-1.7 съдържание');
  const sealed = encryptVerificationFile(plain, 'file-1', 'org-1');
  assert.ok(!sealed.includes(plain), 'съдържанието не е в явен вид');
  assert.deepEqual(decryptVerificationFile(sealed, 'file-1', 'org-1'), plain);
  assert.throws(() => decryptVerificationFile(sealed, 'file-2', 'org-1'));
  assert.throws(() => decryptVerificationFile(sealed, 'file-1', 'org-2'));
  const broken = Buffer.from(sealed);
  broken[broken.length - 1] = broken[broken.length - 1]! ^ 1;
  assert.throws(() => decryptVerificationFile(broken, 'file-1', 'org-1'));
});
