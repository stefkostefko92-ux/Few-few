import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTotpSecret, totpCodeAt, verifyTotp, otpauthUri } from '../src/auth/totp.js';

// RFC 6238, приложение B: тайната ASCII „12345678901234567890“ = base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ.
const RFC_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

test('RFC 6238: T = 59 s → 287082 (6 цифри от 94287082)', () => {
  assert.equal(totpCodeAt(RFC_SECRET, Math.floor(59 / 30)), '287082');
  assert.equal(totpCodeAt(RFC_SECRET, Math.floor(1111111109 / 30)), '081804');
});

test('кодът минава в прозорец ±1 стъпка и само веднъж', () => {
  const secret = generateTotpSecret();
  const now = 1_800_000_000;
  const step = Math.floor(now / 30);
  assert.equal(verifyTotp(secret, totpCodeAt(secret, step), now, null), step);
  assert.equal(verifyTotp(secret, totpCodeAt(secret, step - 1), now, null), step - 1);
  assert.equal(verifyTotp(secret, totpCodeAt(secret, step - 2), now, null), null);
  assert.equal(verifyTotp(secret, totpCodeAt(secret, step), now, step), null, 'повторно — отказ');
  assert.equal(verifyTotp(secret, '12345', now, null), null);
});

test('otpauth URI за приложението за удостоверяване', () => {
  const uri = otpauthUri('JBSWY3DPEHPK3PXP', 'owner@example.it');
  assert.match(
    uri,
    /^otpauth:\/\/totp\/Rotta:owner%40example\.it\?secret=JBSWY3DPEHPK3PXP&issuer=Rotta/,
  );
});
