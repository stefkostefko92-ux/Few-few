import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateTempPassword, passwordSchema } from '../src/auth/password.js';

/** Временната парола за шофьора (SPEC инв. 39): лесна за писане на телефон, без двусмислени знаци. */

test('формат xxxx-xxxx-xxxx-xxxx без 0/o/1/i/l, минава правилата за парола', () => {
  for (let i = 0; i < 200; i++) {
    const p = generateTempPassword();
    assert.match(p, /^[2-9a-hjkmnp-z]{4}(-[2-9a-hjkmnp-z]{4}){3}$/);
    assert.ok(passwordSchema.safeParse(p).success);
  }
});

test('не се повтаря и ползва цялата азбука', () => {
  const seen = new Set<string>();
  const chars = new Set<string>();
  for (let i = 0; i < 2000; i++) {
    const p = generateTempPassword();
    seen.add(p);
    for (const c of p.replaceAll('-', '')) chars.add(c);
  }
  assert.equal(seen.size, 2000);
  assert.equal(chars.size, 31, '8 цифри + 23 букви');
});
