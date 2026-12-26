import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonths,
  amountDueCents,
  daysBetween,
  defaultDueDate,
  dueOver60,
  paidAtOf,
  paymentStage,
  subcontractWarnings,
  termsWarnings,
} from '../src/domain/payments.js';

/** Плащанията и подизпълнителите (SPEC инв. 95): чистата логика. */

test('95: дължимото е общата сума, при split payment — основата (като ImportoPagamento)', () => {
  assert.equal(
    amountDueCents({ totalCents: 12_200, taxableCents: 10_000, splitPayment: false }),
    12_200,
  );
  assert.equal(
    amountDueCents({ totalCents: 12_200, taxableCents: 10_000, splitPayment: true }),
    10_000,
  );
});

test('95: дни между две дати, през смяната на лятното време и високосна година', () => {
  assert.equal(daysBetween('2026-03-28', '2026-03-30'), 2);
  assert.equal(daysBetween('2028-02-28', '2028-03-01'), 2);
  assert.equal(daysBetween('2026-12-05', '2026-12-01'), -4);
});

test('95: падежът по условията — дни от датата или от края на месеца (DFFM); без дни няма падеж', () => {
  assert.equal(
    defaultDueDate('2026-12-05', { paymentDays: 30, paymentEndOfMonth: false }),
    '2027-01-04',
  );
  assert.equal(
    defaultDueDate('2026-02-10', { paymentDays: 0, paymentEndOfMonth: true }),
    '2026-02-28',
  );
  assert.equal(defaultDueDate('2026-12-05', { paymentDays: null, paymentEndOfMonth: true }), null);
});

test('95: DFFM пада винаги в последния ден на месец — 30/60/90 са търговски месеци („fine mese successivo“)', () => {
  const fm = (date: string, days: number) =>
    defaultDueDate(date, { paymentDays: days, paymentEndOfMonth: true });
  // Таблицата на Данъчника (05.12.2026): падежът никога не е „края на месеца + дни“ (02.03 за 31.01).
  assert.equal(fm('2026-01-31', 30), '2026-02-28');
  assert.equal(fm('2026-01-15', 30), '2026-02-28');
  assert.equal(fm('2026-11-30', 30), '2026-12-31');
  assert.equal(fm('2026-01-31', 60), '2026-03-31');
  assert.equal(fm('2026-01-15', 60), '2026-03-31');
  assert.equal(fm('2026-11-30', 60), '2027-01-31');
  assert.equal(fm('2026-01-31', 90), '2026-04-30');
  assert.equal(fm('2026-11-30', 90), '2027-02-28');
  assert.equal(fm('2027-12-31', 60), '2028-02-29');
  // Примерът от практиката: фактура от 26.05 — 30 gg → 30.06, 60 gg → 31.07, 120 gg → 30.09.
  assert.equal(fm('2026-05-26', 30), '2026-06-30');
  assert.equal(fm('2026-05-26', 60), '2026-07-31');
  assert.equal(fm('2026-05-26', 120), '2026-09-30');
  // Дни извън кратните на 30: датата + дните, после краят на онзи месец.
  assert.equal(fm('2026-01-20', 45), '2026-03-31');
  assert.equal(fm('2026-01-10', 15), '2026-01-31');
});

test('95: условията предупреждават, ако падежът може да мине 60 дни за някоя дата в годината', () => {
  const w = (days: number, eom: boolean) =>
    termsWarnings({ paymentDays: days, paymentEndOfMonth: eom });
  assert.deepEqual(w(60, false), []);
  assert.deepEqual(w(61, false), ['DUE_OVER_60']);
  // 30 DFFM: най-лошото е фактура от 1-во число на 31-дневен месец, последван от 31-дневен (01.07 → 31.08 = 61).
  assert.deepEqual(w(30, true), ['DUE_OVER_60']);
  assert.deepEqual(w(15, true), []);
  assert.deepEqual(w(60, true), ['DUE_OVER_60']);
});

test('95: над 60 дни от датата на фактурата → предупреждение (чл. 83-bis, ал. 12)', () => {
  assert.equal(dueOver60('2026-12-05', '2027-02-03'), false); // 60 дни
  assert.equal(dueOver60('2026-12-05', '2027-02-04'), true); // 61 дни
  assert.equal(dueOver60('2026-12-05', null), false);
});

test('95: етапите — OPEN, OVERDUE, INTEREST от ден 61, SANCTION от ден 91', () => {
  const issue = '2026-09-01';
  const at = (today: string, dueDate: string | null = '2026-10-01') =>
    paymentStage({ issueDate: issue, dueDate, today });
  assert.deepEqual(at('2026-10-01'), { stage: 'OPEN', daysFromIssue: 30, daysOverdue: 0 });
  assert.deepEqual(at('2026-10-02'), { stage: 'OVERDUE', daysFromIssue: 31, daysOverdue: 1 });
  assert.deepEqual(at('2026-10-31'), { stage: 'OVERDUE', daysFromIssue: 60, daysOverdue: 30 });
  assert.deepEqual(at('2026-11-01'), { stage: 'INTEREST', daysFromIssue: 61, daysOverdue: 31 });
  assert.deepEqual(at('2026-11-30'), { stage: 'INTEREST', daysFromIssue: 90, daysOverdue: 60 });
  assert.deepEqual(at('2026-12-01'), { stage: 'SANCTION', daysFromIssue: 91, daysOverdue: 61 });
  // Без падеж: законовият таван от 60 дни е падежът.
  assert.deepEqual(at('2026-10-31', null), { stage: 'OPEN', daysFromIssue: 60, daysOverdue: 0 });
  assert.deepEqual(at('2026-11-01', null), {
    stage: 'INTEREST',
    daysFromIssue: 61,
    daysOverdue: 1,
  });
  // Падеж след 60-ия ден не отлага лихвата по ал. 13.
  assert.equal(at('2026-11-05', '2026-12-31').stage, 'INTEREST');
  assert.equal(at('2026-11-05', '2026-12-31').daysOverdue, 0);
});

test('95: paidAt — датата на последното плащане, когато сборът стигне дължимото', () => {
  const p = [
    { paidOn: '2026-10-10', amountCents: 5_000 },
    { paidOn: '2026-10-03', amountCents: 7_200 },
  ];
  assert.equal(paidAtOf(p, 12_200), '2026-10-10');
  assert.equal(paidAtOf(p, 12_201), null);
  assert.equal(paidAtOf([], 0), null);
});

test('95: месеци напред — краят на месеца се пази', () => {
  assert.equal(addMonths('2026-11-30', 3), '2027-02-28');
  assert.equal(addMonths('2026-09-05', 3), '2026-12-05');
});

test('95: предупрежденията за подизпълнителя — Albo, редовност до 3 месеца, съгласие', () => {
  const good = { alboNumber: 'MI/1234567/X', regularityCheckedOn: '2026-09-05' };
  assert.deepEqual(
    subcontractWarnings({ tripDate: '2026-12-05', carrier: good, consent: true }),
    [],
  );
  assert.deepEqual(subcontractWarnings({ tripDate: '2026-12-06', carrier: good, consent: true }), [
    'REGULARITY_STALE',
  ]);
  assert.deepEqual(
    subcontractWarnings({
      tripDate: '2026-12-05',
      carrier: { alboNumber: null, regularityCheckedOn: null },
      consent: false,
    }),
    ['NO_ALBO', 'REGULARITY_MISSING', 'NO_CONSENT'],
  );
  assert.deepEqual(subcontractWarnings({ tripDate: '2026-12-05', carrier: null, consent: null }), [
    'NO_CARRIER',
  ]);
});
