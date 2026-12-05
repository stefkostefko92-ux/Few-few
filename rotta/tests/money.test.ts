import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COD_CENTS, centsSchema } from '../src/domain/money.js';

test('наложеният платеж е цяло число в евроцентове от 0 до 50 000 € (M3)', () => {
  assert.equal(MAX_COD_CENTS, 5_000_000);
  assert.equal(centsSchema.safeParse(0).success, true);
  assert.equal(centsSchema.safeParse(12_345).success, true);
  assert.equal(centsSchema.safeParse(5_000_000).success, true);
  for (const bad of [12.5, -1, 5_000_001, '100', Number.NaN, Number.POSITIVE_INFINITY, null]) {
    assert.equal(centsSchema.safeParse(bad).success, false, String(bad));
  }
});
