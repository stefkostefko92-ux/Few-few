import { test } from 'node:test';
import assert from 'node:assert/strict';
import { publicTripView, roundEta, linkExpiry } from '../src/domain/public-view.js';

const now = new Date('2026-12-02T07:00:00Z');

const trip = {
  status: 'IN_PROGRESS' as const,
  driver: { firstName: 'Ivan', lastName: 'Georgiev' },
  vehicle: { plate: 'FX391EY' },
  stops: [
    {
      seq: 1,
      kind: 'PICKUP' as const,
      city: 'Castel San Pietro Terme',
      status: 'DONE' as const,
      requiredAt: new Date('2026-12-02T06:00:00Z'),
      windowFrom: null,
      completedAt: new Date('2026-12-02T06:10:00Z'),
      lat: 44.39,
      lng: 11.58,
    },
    {
      seq: 2,
      kind: 'DELIVERY' as const,
      city: 'Monteveglio',
      status: 'PENDING' as const,
      requiredAt: new Date('2026-12-02T08:07:00Z'),
      windowFrom: null,
      completedAt: null,
      lat: 44.47,
      lng: 11.09,
    },
  ],
};

test('линкът за клиента няма координати, шофьор и номер (M4, инв. 28)', () => {
  const json = JSON.stringify(publicTripView(trip, now));
  for (const leak of ['lat', 'lng', 'Ivan', 'Georgiev', 'FX391EY', '44.39', '11.09']) {
    assert.ok(!json.includes(leak), `изтича: ${leak}`);
  }
});

test('ETA е закръглен до 15 мин и се показва само преди доставката', () => {
  const view = publicTripView(trip, now);
  assert.equal(view.stops[0]?.eta, null, 'приключената спирка няма ETA');
  assert.equal(view.stops[1]?.eta, '2026-12-02T08:15:00.000Z');
  assert.equal(
    roundEta(new Date('2026-12-02T08:00:00Z')).toISOString(),
    '2026-12-02T08:00:00.000Z',
  );
  assert.equal(
    roundEta(new Date('2026-12-02T08:00:01Z')).toISOString(),
    '2026-12-02T08:15:00.000Z',
  );
});

test('линкът изтича 24 ч след последната доставка', () => {
  const done = new Date('2026-12-02T09:00:00Z');
  assert.equal(linkExpiry(done).toISOString(), '2026-12-03T09:00:00.000Z');
});
