import { test } from 'node:test';
import assert from 'node:assert/strict';
import { creditNoteDueOn, invoiceDueOn } from '../src/billing/documents-due.js';

/**
 * Сроковете за документите в мастър панела (SPEC инв. 66): фактурата до 5 дни от плащането (чл. 113, ал. 4 ЗДДС),
 * кредитното известие до 5 дни от по-късното от връщането и фактурата. Срокът е календарен ден в Рим.
 */

const base = {
  status: 'COMPLETED',
  reviewReason: null,
  completedAt: new Date('2026-12-01T10:00:00Z'),
  invoicedAt: null,
  refundedAt: null,
  creditNotedAt: null,
} as const;

test('66: платено без фактура — фактурата до 5 календарни дни по Рим', () => {
  assert.equal(invoiceDueOn(base), '2026-12-06');
  // 23:30 UTC на 30.11 е вече 1.12 в Рим.
  assert.equal(
    invoiceDueOn({ ...base, completedAt: new Date('2026-11-30T23:30:00Z') }),
    '2026-12-06',
  );
  assert.equal(invoiceDueOn({ ...base, invoicedAt: new Date() }), null, 'с фактура — нищо');
  assert.equal(invoiceDueOn({ ...base, completedAt: null }), null);
});

test('66: за проверка — срокът тече само ако парите са дошли', () => {
  assert.equal(
    invoiceDueOn({ ...base, status: 'TO_REVIEW', reviewReason: 'ORDER_MISMATCH' }),
    '2026-12-06',
  );
  assert.equal(invoiceDueOn({ ...base, status: 'TO_REVIEW', reviewReason: 'UNREAD' }), null);
  assert.equal(invoiceDueOn({ ...base, status: 'PENDING' }), null);
});

test('66: върнато преди фактурата — фактурата пак се дължи (после кредитно известие)', () => {
  const refunded = { ...base, status: 'REFUNDED', refundedAt: new Date('2026-12-02T09:00:00Z') };
  assert.equal(invoiceDueOn(refunded), '2026-12-06');
  assert.equal(creditNoteDueOn(refunded), null, 'без фактура — още няма известие');
});

test('66: кредитното известие — от по-късното от връщането и фактурата, до записа му', () => {
  const p = {
    ...base,
    status: 'REFUNDED',
    invoicedAt: new Date('2026-12-02T09:00:00Z'),
    refundedAt: new Date('2026-12-04T23:30:00Z'),
  };
  assert.equal(creditNoteDueOn(p), '2026-12-10', 'връщането е на 5.12 в Рим');
  assert.equal(
    creditNoteDueOn({ ...p, refundedAt: new Date('2026-12-01T09:00:00Z') }),
    '2026-12-07',
  );
  assert.equal(creditNoteDueOn({ ...p, creditNotedAt: new Date() }), null);
  assert.equal(invoiceDueOn(p), null);
});
