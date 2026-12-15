import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ISSUABLE, canIssue, newVerificationCode } from '../src/verification/status.js';

/**
 * SPEC 100 (Разбивача, Б5): по подразбиране фирмата е REQUIRED и всяко създаване на фирма в кода носи
 * статуса изрично — нов път, който го забрави, не дава тихо право на издаване.
 */
const src = new URL('../src/', import.meta.url).pathname;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });
}

test('издава само EXEMPT и APPROVED', () => {
  assert.deepEqual([...ISSUABLE].sort(), ['APPROVED', 'EXEMPT']);
  for (const status of ['REQUIRED', 'SUBMITTED', 'REJECTED'] as const) {
    assert.equal(canIssue(status), false, status);
  }
});

test('всяко organization.create в кода носи verificationStatus изрично', () => {
  let found = 0;
  for (const file of files(src)) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/organization\.create\(/g)) {
      found += 1;
      const window = text.slice(match.index, match.index + 1500);
      assert.match(
        window,
        /verificationStatus:|newOrganizationVerification\(/,
        `${file}: organization.create без verificationStatus`,
      );
    }
  }
  assert.ok(found >= 2, 'регистрацията и клиентът на кантората');
});

test('кодът на проверката: FKT-XXXX-XXXX без двусмислени знаци, различен всеки път', () => {
  const codes = new Set(Array.from({ length: 200 }, () => newVerificationCode()));
  assert.equal(codes.size, 200);
  for (const code of codes) assert.match(code, /^FKT-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
});
