import { test } from 'node:test';
import assert from 'node:assert/strict';
import { billingOf, pickDayTrip, syncedBilling, tripSpanS } from '../src/domain/plan.js';

/** Планът по часове (SPEC инв. 85): краят на курса, курсът на деня, предложението за фактурата. */

const leg = (legDurationS: number | null) => ({ legDurationS });

test('85: краят — отсечките от маршрута + 30 мин престой на спирка; без маршрут 1 ч на спирка; поне 1 ч', () => {
  assert.equal(tripSpanS([]), 3600, 'курс без спирки — 1 ч');
  assert.equal(tripSpanS([leg(null)]), 3600, 'една спирка: 30 мин престой — пак поне 1 ч');
  assert.equal(tripSpanS([leg(null), leg(5400)]), 5400 + 2 * 1800);
  assert.equal(tripSpanS([leg(null), leg(600), leg(1200)]), 1800 + 3 * 1800);
  assert.equal(tripSpanS([leg(null), leg(null)]), 7200, 'без маршрут — 1 ч на спирка');
  assert.equal(
    tripSpanS([leg(null), leg(600), leg(null)]),
    3 * 3600,
    'частичен маршрут = без маршрут',
  );
});

const trip = (id: string, startMinute: number | null, durationS = 3600, created = 0) => ({
  id,
  startMinute,
  durationS,
  createdAt: new Date(created),
});

test('85: курсът на деня — този, чийто интервал съдържа часа; иначе най-ранният, без час последни', () => {
  assert.equal(pickDayTrip([], 480), null);
  const morning = trip('a', 360, 4 * 3600);
  const afternoon = trip('b', 840, 2 * 3600);
  const day = [afternoon, morning];
  assert.equal(pickDayTrip(day, 900)?.id, 'b', '15:00 е в 14:00–16:00');
  assert.equal(pickDayTrip(day, 480)?.id, 'a', '08:00 е в 06:00–10:00');
  assert.equal(pickDayTrip(day, 720)?.id, 'a', '12:00 не е в нито един — най-ранният');
  assert.equal(pickDayTrip(day, null)?.id, 'a', 'без час — най-ранният');
  assert.equal(
    pickDayTrip([morning, trip('c', 600)], 600)?.id,
    'c',
    'краят е изключен: 10:00 е в новия курс',
  );
  assert.equal(pickDayTrip([trip('x', null, 3600, 1), trip('y', 600, 3600, 2)], 300)?.id, 'y');
  assert.equal(pickDayTrip([trip('x', null, 3600, 2), trip('z', null, 3600, 1)], 300)?.id, 'z');
  assert.equal(
    pickDayTrip([trip('long', 360, 10 * 3600), trip('inner', 480)], 500)?.id,
    'long',
    'два го съдържат — по-ранното начало',
  );
});

test('85: предложението — клиентът, ако е един; сборът, ако всички имат цена и е под тавана', () => {
  assert.deepEqual(billingOf([]), { customerId: null, priceCents: null });
  assert.deepEqual(
    billingOf([
      { customerId: 'c1', priceCents: 42_000 },
      { customerId: 'c1', priceCents: 31_500 },
    ]),
    { customerId: 'c1', priceCents: 73_500 },
  );
  assert.deepEqual(
    billingOf([
      { customerId: 'c1', priceCents: 100 },
      { customerId: 'c2', priceCents: 200 },
    ]),
    { customerId: null, priceCents: 300 },
  );
  assert.deepEqual(
    billingOf([
      { customerId: 'c1', priceCents: 100 },
      { customerId: 'c1', priceCents: null },
    ]),
    { customerId: 'c1', priceCents: null },
  );
  assert.deepEqual(
    billingOf([
      { customerId: 'c1', priceCents: 4_000_000 },
      { customerId: 'c1', priceCents: 1_000_001 },
    ]),
    { customerId: 'c1', priceCents: null },
    'над 50 000 € — без цена',
  );
});

test('85: курсът следва предложението, само докато офисът не го е сменил', () => {
  const before = { customerId: 'c1', priceCents: 100 };
  const after = { customerId: 'c1', priceCents: 300 };
  assert.deepEqual(syncedBilling(before, before, after), after);
  assert.deepEqual(
    syncedBilling({ customerId: null, priceCents: null }, billingOf([]), after),
    after,
    'курс без commesse и без фактура',
  );
  const edited = { customerId: 'c1', priceCents: 999 };
  assert.deepEqual(syncedBilling(edited, before, after), edited);
  const otherCustomer = { customerId: 'c9', priceCents: 100 };
  assert.deepEqual(syncedBilling(otherCustomer, before, after), otherCustomer);
});
