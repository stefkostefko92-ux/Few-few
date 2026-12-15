import { test } from 'node:test';
import assert from 'node:assert/strict';
import { extendedUntil, subscriptionOf } from '../src/domain/subscription.js';

/** Абонаментът на фирмата (SPEC инв. 65). */

const now = new Date('2026-12-02T10:00:00Z');
const d = (days: number) => new Date(now.getTime() + days * 86_400_000);

test('без дати — без срок; платено има предимство пред пробата; след края — изтекъл', () => {
  assert.deepEqual(subscriptionOf({ trialUntil: null, paidUntil: null }, now), {
    kind: 'unlimited',
    until: null,
  });
  assert.deepEqual(subscriptionOf({ trialUntil: d(10), paidUntil: null }, now), {
    kind: 'trial',
    until: d(10),
  });
  assert.deepEqual(subscriptionOf({ trialUntil: d(10), paidUntil: d(40) }, now), {
    kind: 'active',
    until: d(40),
  });
  assert.deepEqual(subscriptionOf({ trialUntil: d(-1), paidUntil: d(-5) }, now), {
    kind: 'expired',
    until: d(-1),
  });
  assert.equal(subscriptionOf({ trialUntil: d(5), paidUntil: d(-5) }, now).kind, 'trial');
});

test('удължаването тръгва от по-късното от сега и досегашния край', () => {
  assert.deepEqual(extendedUntil({ trialUntil: d(-20), paidUntil: null }, 30, now), d(30));
  assert.deepEqual(extendedUntil({ trialUntil: d(10), paidUntil: d(25) }, 30, now), d(55));
});
