import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_LOADING_DM,
  STOP_NEEDS,
  loadingDmOf,
  normalizeNeeds,
  parseNeeds,
} from '../src/domain/stop-needs.js';
import { changedKeys } from '../src/domain/changes.js';

test('86: изискванията — затворен списък, в реда му, без повторения', () => {
  assert.deepEqual(STOP_NEEDS, ['TAIL_LIFT', 'PALLET_JACK', 'CRANE', 'FORKLIFT', 'REFRIGERATED']);
  assert.deepEqual(normalizeNeeds(['FORKLIFT', 'TAIL_LIFT', 'FORKLIFT']), [
    'TAIL_LIFT',
    'FORKLIFT',
  ]);
  assert.deepEqual(normalizeNeeds([]), []);
});

test('86: изискванията от файла — италиански, английски, „trespallet“; непознато → null', () => {
  assert.deepEqual(parseNeeds('sponda,trespallet'), ['TAIL_LIFT', 'PALLET_JACK']);
  assert.deepEqual(parseNeeds(' Gru ; Muletto '), ['CRANE', 'FORKLIFT']);
  assert.deepEqual(parseNeeds('Sponda idraulica, temperatura controllata'), [
    'TAIL_LIFT',
    'REFRIGERATED',
  ]);
  assert.deepEqual(parseNeeds('forklift, tail lift, frigo, transpallet'), [
    'TAIL_LIFT',
    'PALLET_JACK',
    'FORKLIFT',
    'REFRIGERATED',
  ]);
  assert.deepEqual(parseNeeds(''), []);
  assert.equal(parseNeeds('sponda, elicottero'), null);
});

test('86: метрите от пода — десети, 0,1–13,6 m; иначе null', () => {
  assert.equal(MAX_LOADING_DM, 136);
  assert.equal(loadingDmOf('6'), 60);
  assert.equal(loadingDmOf('6,5'), 65);
  assert.equal(loadingDmOf('6.5'), 65);
  assert.equal(loadingDmOf(' 13,6 '), 136);
  assert.equal(loadingDmOf('0,1'), 1);
  assert.equal(loadingDmOf('13,7'), null);
  assert.equal(loadingDmOf('0'), null);
  assert.equal(loadingDmOf('6,55'), null, 'само една десетица');
  assert.equal(loadingDmOf('-2'), null);
  assert.equal(loadingDmOf('sei'), null);
});

test('86: промяна е само различна подадена стойност — датите по време, списъците по елементи', () => {
  const at = new Date('2026-12-08T07:00:00Z');
  const before = {
    name: 'Rossi',
    city: null,
    requiredAt: at,
    needs: ['TAIL_LIFT'],
    loadingDm: 60,
    seq: 2,
  };
  assert.deepEqual(
    changedKeys(before, {
      name: 'Rossi',
      city: null,
      requiredAt: new Date(at.getTime()),
      needs: ['TAIL_LIFT'],
      loadingDm: 60,
      seq: 2,
      country: undefined,
    }),
    [],
  );
  assert.deepEqual(
    changedKeys(before, {
      name: 'Bianchi',
      requiredAt: new Date('2026-12-08T08:00:00Z'),
      needs: ['TAIL_LIFT', 'CRANE'],
      seq: 3,
      city: 'Modena',
    }),
    ['name', 'requiredAt', 'needs', 'seq', 'city'],
  );
  assert.deepEqual(changedKeys(before, { loadingDm: null }), ['loadingDm']);
});
