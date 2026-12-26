import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  indicativeCents,
  missingVoucherFields,
  palletLine,
  palletsToSettle,
  voucherDueOn,
  voucherStage,
  voucherStatusLine,
} from '../src/domain/pallets.js';

/** Палетите за размяна и ваучерите (SPEC инв. 100, чл. 17-ter DL 21/2022). */

test('100: the voucher is due six months after issue; a missing day is the last of that month', () => {
  assert.equal(voucherDueOn('2026-01-15'), '2026-07-15');
  assert.equal(voucherDueOn('2026-08-31'), '2027-02-28');
  assert.equal(voucherDueOn('2027-08-31'), '2028-02-29', 'leap year');
  assert.equal(voucherDueOn('2026-12-31'), '2027-06-30');
});

test('100: the mandatory data of art. 17-ter c. 3 — each missing one is named', () => {
  const full = {
    number: '12/2026',
    issuedOn: '2026-12-01',
    obligorName: 'Trasporti Rossi Srl',
    obligorTaxId: 'IT01234567890',
    obligorEmail: 'rossi@pec.it',
    beneficiaryName: 'Logistica Bianchi Spa',
    beneficiaryTaxId: '09876543210',
    palletType: 'EPAL' as const,
    quantity: 12,
  };
  assert.deepEqual(missingVoucherFields(full), []);
  assert.deepEqual(
    missingVoucherFields({ ...full, number: ' ', obligorEmail: null, beneficiaryTaxId: '' }),
    ['number', 'obligorEmail', 'beneficiaryTaxId'],
  );
});

test('100: the stages for the deadlines — request, payment and return (art. 17-ter c. 4–5)', () => {
  const v = (over: Record<string, unknown> = {}) => ({
    direction: 'RECEIVED' as const,
    status: 'OPEN' as const,
    dueOn: '2026-07-15',
    recoveryRequestedAt: null as string | null,
    ...over,
  });
  // RECEIVED: поискай до срока; без искане след срока — само искане (ал. 5).
  assert.deepEqual(voucherStage(v(), '2026-06-20'), { stage: 'REQUEST', daysLeft: 25 });
  assert.deepEqual(voucherStage(v(), '2026-07-16'), { stage: 'REQUEST_LATE', daysLeft: -1 });
  // Искане навреме: преди срока нищо; след него се дължи стойността (ал. 4).
  assert.deepEqual(voucherStage(v({ recoveryRequestedAt: '2026-05-01' }), '2026-07-10'), null);
  assert.deepEqual(voucherStage(v({ recoveryRequestedAt: '2026-07-15' }), '2026-07-16'), {
    stage: 'PAYMENT_DUE',
    daysLeft: -1,
  });
  // Късно искане: задълженият има още 30 дни, после се дължи стойността (ал. 5, ревюто от 06.12.2026).
  const late = v({ recoveryRequestedAt: '2026-08-01' });
  assert.deepEqual(voucherStage(late, '2026-08-02'), { stage: 'AWAIT_RETURN', daysLeft: 29 });
  assert.deepEqual(voucherStage(late, '2026-08-31'), { stage: 'AWAIT_RETURN', daysLeft: 0 });
  assert.deepEqual(voucherStage(late, '2026-09-01'), { stage: 'PAYMENT_DUE', daysLeft: -1 });

  // ISSUED: върни до срока; след него без искане стойността не се дължи — връщаме при искане (ал. 5).
  const issued = (over: Record<string, unknown> = {}) => v({ direction: 'ISSUED', ...over });
  assert.deepEqual(voucherStage(issued(), '2026-07-15'), { stage: 'RETURN', daysLeft: 0 });
  assert.deepEqual(voucherStage(issued(), '2026-07-20'), { stage: 'ON_REQUEST', daysLeft: -5 });
  assert.deepEqual(voucherStage(issued({ recoveryRequestedAt: '2026-06-01' }), '2026-07-20'), {
    stage: 'PAYMENT_DUE',
    daysLeft: -5,
  });
  assert.deepEqual(voucherStage(issued({ recoveryRequestedAt: '2026-08-01' }), '2026-08-21'), {
    stage: 'RETURN',
    daysLeft: 10,
  });
  assert.deepEqual(voucherStage(issued({ recoveryRequestedAt: '2026-08-01' }), '2026-09-02'), {
    stage: 'PAYMENT_DUE',
    daysLeft: -2,
  });
  assert.equal(voucherStage(v({ status: 'RETURNED' }), '2026-08-01'), null, 'closed — nothing');
});

test('100: the indicative amount uses the latest value published by today, in whole cents', () => {
  const values = [
    { palletType: 'EPAL' as const, valueCents: 1_150, publishedOn: '2026-05-15' },
    { palletType: 'EPAL' as const, valueCents: 1_210, publishedOn: '2026-09-15' },
    { palletType: 'EPAL' as const, valueCents: 1_300, publishedOn: '2027-01-15' },
    { palletType: 'EUR_UIC' as const, valueCents: 900, publishedOn: '2026-09-15' },
  ];
  assert.deepEqual(indicativeCents(values, 'EPAL', 7, '2026-12-05'), {
    cents: 8_470,
    valueCents: 1_210,
    publishedOn: '2026-09-15',
  });
  assert.equal(indicativeCents(values, 'OTHER', 7, '2026-12-05'), null, 'no value — no amount');
  assert.equal(indicativeCents(values, 'EPAL', 0, '2026-12-05'), null);
});

test('100: a closed exchange stop with pallets missing and no voucher is to be settled', () => {
  const stop = {
    status: 'DONE',
    palletTerms: 'EXCHANGE' as const,
    palletCount: 12,
    palletsReturned: 10,
    vouchers: 0,
  };
  assert.equal(palletsToSettle(stop), true);
  assert.equal(palletsToSettle({ ...stop, palletsReturned: 12 }), false);
  assert.equal(palletsToSettle({ ...stop, vouchers: 1 }), false);
  assert.equal(palletsToSettle({ ...stop, palletTerms: 'SOLD' as const }), false);
  assert.equal(palletsToSettle({ ...stop, status: 'PENDING' }), false);
  assert.equal(
    palletsToSettle({ ...stop, palletsReturned: null }),
    false,
    'not counted yet — nothing to say',
  );
});

test('100: the line on the consignment note', () => {
  assert.equal(
    palletLine({
      palletType: 'EPAL',
      palletTypeName: null,
      palletCount: 12,
      palletTerms: 'EXCHANGE',
    }),
    '12 EPAL (interscambio)',
  );
  assert.equal(
    palletLine({
      palletType: 'OTHER',
      palletTypeName: 'Düsseldorfer',
      palletCount: 3,
      palletTerms: 'SOLD',
    }),
    '3 Düsseldorfer (venduti)',
  );
  assert.equal(
    palletLine({ palletType: null, palletTypeName: null, palletCount: null, palletTerms: null }),
    null,
  );
});

test('100: a closed voucher says so on its PDF — only an open one has no stamp', () => {
  const at = new Date('2026-12-05T09:30:00Z');
  assert.equal(voucherStatusLine({ status: 'OPEN', closedAt: null, cancelReason: null }), null);
  assert.equal(
    voucherStatusLine({ status: 'CANCELLED', closedAt: at, cancelReason: 'Quantità sbagliata' }),
    'ANNULLATO il 05/12/2026: Quantità sbagliata',
  );
  assert.equal(
    voucherStatusLine({ status: 'RETURNED', closedAt: at, cancelReason: null }),
    'CHIUSO il 05/12/2026: pallet restituiti',
  );
  assert.equal(
    voucherStatusLine({ status: 'PAID', closedAt: at, cancelReason: null }),
    'CHIUSO il 05/12/2026: valore pagato',
  );
});
