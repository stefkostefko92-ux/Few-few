import { test } from 'node:test';
import assert from 'node:assert/strict';
import { refundVatCents } from '../src/billing/refund.js';

/** ДДС частта на върнатата сума (SPEC инв. 66): дял от ДДС-а на плащането, закръглен половината нагоре. */

test('66: частично връщане — ДДС частта е пропорционална на платеното с ДДС', () => {
  assert.equal(refundVatCents(30_000, 20_000, 120_000), 5_000);
  assert.equal(refundVatCents(60_000, 20_000, 120_000), 10_000);
});

test('66: закръгляне половината нагоре, в цели центове', () => {
  assert.equal(refundVatCents(1, 20_000, 120_000), 0, '0,1667 → 0');
  assert.equal(refundVatCents(3, 20_000, 120_000), 1, '0,5 → 1');
  assert.equal(refundVatCents(9, 20_000, 120_000), 2, '1,5 → 2');
});

test('66: обратно начисляване — без ДДС част', () => {
  assert.equal(refundVatCents(50_000, 0, 99_000), 0);
});

test('66: пълното връщане връща точно ДДС-а на плащането', () => {
  for (const net of [1, 99, 99_999, 123_457, 10_000_000]) {
    const vat = Math.floor((net * 20 + 50) / 100);
    assert.equal(refundVatCents(net + vat, vat, net + vat), vat, `нето ${net}`);
  }
});

test('66: невалидни суми — грешка, не догадка', () => {
  assert.throws(() => refundVatCents(0, 20_000, 120_000));
  assert.throws(() => refundVatCents(120_001, 20_000, 120_000));
  assert.throws(() => refundVatCents(1.5, 20_000, 120_000));
});
