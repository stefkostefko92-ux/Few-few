import { test } from 'node:test';
import assert from 'node:assert/strict';
import { overlaps, pickTariff } from '../src/domain/tariff.js';

/** Кой листинг важи (SPEC инв. 98): този на клиента пред общия; периодите — включително. */

test('98: the customer listing beats the general one; validity is inclusive on both ends', () => {
  const list = [
    { id: 'gen', customerId: null, validFrom: '2026-01-01', validTo: null },
    { id: 'c1-old', customerId: 'c1', validFrom: '2026-01-01', validTo: '2026-06-30' },
    { id: 'c1-new', customerId: 'c1', validFrom: '2026-07-01', validTo: null },
  ];
  assert.equal(pickTariff(list, 'c1', '2026-06-30')?.id, 'c1-old');
  assert.equal(pickTariff(list, 'c1', '2026-07-01')?.id, 'c1-new');
  assert.equal(pickTariff(list, 'c2', '2026-07-01')?.id, 'gen');
  assert.equal(pickTariff(list, null, '2026-07-01')?.id, 'gen');
  assert.equal(pickTariff(list, 'c1', '2025-12-31'), null);
});

test('98: overlapping validity', () => {
  const a = { validFrom: '2026-01-01', validTo: '2026-06-30' };
  assert.equal(overlaps(a, { validFrom: '2026-06-30', validTo: null }), true, 'one shared day');
  assert.equal(overlaps(a, { validFrom: '2026-07-01', validTo: null }), false);
  assert.equal(
    overlaps(
      { validFrom: '2026-01-01', validTo: null },
      { validFrom: '2030-01-01', validTo: '2030-02-01' },
    ),
    true,
  );
  assert.equal(overlaps({ validFrom: '2026-03-01', validTo: '2026-03-31' }, a), true);
});
