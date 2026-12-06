import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adrWarnings, isAdrTrip } from '../src/domain/adr.js';

/** ADR (SPEC инв. 101): само ориентировъчни предупреждения за превозвача, никога блокиращи. */

const base = {
  date: '2026-12-10',
  hasDriver: true,
  driverCertDueOn: ['2027-03-01'] as string[],
  vehicleCertDueOn: [] as string[],
  check: { document: true, instructions: true, equipment: true },
};

test('101: a trip is ADR when a cargo stop has dangerous goods; the return to base never counts', () => {
  assert.equal(isAdrTrip([{ kind: 'DELIVERY', dangerousGoods: 'UN 1203, 3, II' }]), true);
  assert.equal(isAdrTrip([{ kind: 'PICKUP', dangerousGoods: '  ' }]), false);
  assert.equal(isAdrTrip([{ kind: 'RETURN', dangerousGoods: 'UN 1203' }]), false);
  assert.equal(isAdrTrip([{ kind: 'DELIVERY', dangerousGoods: null }]), false);
});

test('101: all in order — no warnings', () => {
  assert.deepEqual(adrWarnings(base), []);
});

test('101: the driver without a valid ADR certificate on the day of the trip', () => {
  assert.deepEqual(adrWarnings({ ...base, driverCertDueOn: [] }), ['ADR_DRIVER_CERT']);
  assert.deepEqual(adrWarnings({ ...base, driverCertDueOn: ['2026-12-09'] }), ['ADR_DRIVER_CERT']);
  assert.deepEqual(adrWarnings({ ...base, driverCertDueOn: ['2026-12-10'] }), [], 'valid that day');
  assert.deepEqual(
    adrWarnings({ ...base, driverCertDueOn: ['2026-01-01', '2027-01-01'] }),
    [],
    'the latest one counts',
  );
  assert.deepEqual(
    adrWarnings({ ...base, hasDriver: false, driverCertDueOn: [] }),
    [],
    'no driver yet — nothing to say',
  );
});

test('101: an expired approval certificate of the truck or trailer; none at all is not a warning', () => {
  assert.deepEqual(adrWarnings({ ...base, vehicleCertDueOn: ['2026-12-09'] }), [
    'ADR_VEHICLE_CERT',
  ]);
  assert.deepEqual(adrWarnings({ ...base, vehicleCertDueOn: ['2027-12-09', '2026-11-30'] }), [
    'ADR_VEHICLE_CERT',
  ]);
  assert.deepEqual(adrWarnings({ ...base, vehicleCertDueOn: ['2027-12-09'] }), []);
});

test('101: the carrier checks (1.4.2.2.1) — any one not ticked', () => {
  assert.deepEqual(adrWarnings({ ...base, check: null }), ['ADR_CHECKS']);
  assert.deepEqual(
    adrWarnings({ ...base, check: { document: true, instructions: false, equipment: true } }),
    ['ADR_CHECKS'],
  );
  assert.deepEqual(
    adrWarnings({ ...base, driverCertDueOn: [], vehicleCertDueOn: ['2026-01-01'], check: null }),
    ['ADR_DRIVER_CERT', 'ADR_VEHICLE_CERT', 'ADR_CHECKS'],
  );
});
