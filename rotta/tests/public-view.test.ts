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

test('закъснение: ETA е по-късното от планираното и сигнала, с delayed — без причината (инв. 57)', () => {
  const late = {
    ...trip,
    stops: trip.stops.map((s) =>
      s.seq === 2
        ? {
            ...s,
            delayEtaAt: new Date('2026-12-02T09:20:00Z'),
            delayReason: 'TRAFFIC',
            delayNote: 'Coda in A14',
          }
        : s,
    ),
  };
  const view = publicTripView(late, now);
  assert.equal(view.stops[1]!.eta, '2026-12-02T09:30:00.000Z');
  assert.equal(view.stops[1]!.delayed, true);
  assert.equal(view.stops[0]!.delayed, false);
  const json = JSON.stringify(view);
  assert.ok(!json.includes('TRAFFIC') && !json.includes('Coda'));
  // A signal earlier than the plan does not move the ETA forward, and it is not "late".
  const early = {
    ...trip,
    stops: trip.stops.map((s) =>
      s.seq === 2 ? { ...s, delayEtaAt: new Date('2026-12-02T07:30:00Z') } : s,
    ),
  };
  assert.equal(publicTripView(early, now).stops[1]!.eta, '2026-12-02T08:15:00.000Z');
  assert.equal(publicTripView(early, now).stops[1]!.delayed, false);
});

test('89: „Rientro in sede“ не излиза на линка за клиента', () => {
  const v = publicTripView(
    {
      status: 'IN_PROGRESS',
      stops: [
        ...trip.stops,
        {
          seq: 3,
          kind: 'RETURN',
          city: 'Bologna',
          status: 'PENDING',
          requiredAt: null,
          windowFrom: null,
          completedAt: null,
        },
      ],
    },
    now,
  );
  assert.deepEqual(
    v.stops.map((s) => s.kind),
    ['PICKUP', 'DELIVERY'],
  );
});
