import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftFromModel } from '../src/domain/ai-order.js';
import { order, ROSSI, stop } from './ai-order-fixture.js';

/** Датите и часовете на черновата (SPEC инв. 108): Europe/Rome, денят, който редакторът ще ползва. */

test('датите: несъществуваща, доставка преди товаренето → празни и BAD_DATE с полето', () => {
  const a = draftFromModel(order({ loadDate: '2026-02-30' }), [ROSSI]);
  assert.equal(a.draft.loadDate, null);
  assert.deepEqual(a.warnings, [{ code: 'BAD_DATE', field: 'loadDate' }]);
  const b = draftFromModel(order({ deliveryDate: '2026-12-09' }), [ROSSI]);
  assert.equal(b.draft.deliveryDate, null);
  assert.deepEqual(b.warnings, [{ code: 'BAD_DATE', field: 'deliveryDate' }]);
});

test('без дата на товарене се взима датата на първото товарене', () => {
  const { draft, warnings } = draftFromModel(
    order({
      loadDate: null,
      deliveryDate: '2026-12-13',
      stops: [stop({ kind: 'PICKUP', date: '2026-12-12' }), stop()],
    }),
    [ROSSI],
  );
  assert.equal(draft.loadDate, '2026-12-12');
  assert.deepEqual(warnings, []);
});

test('часовете: невалиден час, „до“ преди „от“, час без дата → празни и BAD_DATE на спирката', () => {
  const { draft, warnings } = draftFromModel(
    order({
      loadDate: null,
      deliveryDate: null,
      stops: [
        stop({ kind: 'PICKUP', date: '2026-12-10', timeFrom: '25:00' }),
        stop({ date: '2026-12-11', timeFrom: '14:00', timeTo: '09:00' }),
      ],
    }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.windowFrom, null);
  assert.equal(draft.stops[1]?.windowFrom, '2026-12-11T13:00:00.000Z');
  assert.equal(draft.stops[1]?.windowTo, null);
  assert.deepEqual(warnings, [
    { code: 'BAD_DATE', stop: 1, field: 'windowFrom' },
    { code: 'BAD_DATE', stop: 2, field: 'windowTo' },
  ]);
  const none = draftFromModel(
    order({ loadDate: null, deliveryDate: null, stops: [stop({ timeFrom: '10:00' })] }),
    [ROSSI],
  );
  assert.equal(none.draft.stops[0]?.windowFrom, null);
  assert.deepEqual(none.warnings, [{ code: 'BAD_DATE', stop: 1, field: 'windowFrom' }]);
});

test('спирка без своя дата: товаренето по датата на товарене, доставката по датата на доставка', () => {
  const { draft } = draftFromModel(
    order({ stops: [stop({ kind: 'PICKUP', timeFrom: '06:00' }), stop({ timeFrom: '06:00' })] }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.windowFrom, '2026-12-10T05:00:00.000Z');
  assert.equal(draft.stops[1]?.windowFrom, '2026-12-11T05:00:00.000Z');
});

test('спирка в друг ден от датата на редактора → без часове и STOP_OTHER_DAY', () => {
  const { draft, warnings } = draftFromModel(
    order({
      loadDate: '2027-03-27',
      deliveryDate: '2027-03-28',
      stops: [
        stop({ kind: 'PICKUP', date: '2027-03-27', timeFrom: '08:00' }),
        stop({ date: '2027-03-28', timeFrom: '09:00' }),
        stop({ date: '2027-03-30', timeFrom: '08:00', timeTo: '12:00' }),
        stop({ kind: 'PICKUP', date: '2027-03-29' }),
      ],
    }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.windowFrom, '2027-03-27T07:00:00.000Z');
  assert.equal(draft.stops[1]?.windowFrom, '2027-03-28T07:00:00.000Z');
  assert.equal(draft.stops[2]?.windowFrom, null);
  assert.equal(draft.stops[2]?.windowTo, null);
  assert.deepEqual(warnings, [
    { code: 'STOP_OTHER_DAY', stop: 3, field: 'windowFrom' },
    { code: 'STOP_OTHER_DAY', stop: 4, field: 'windowFrom' },
  ]);
});

test('без дата на доставка се взима датата на първата доставка; невалидна дата на спирката → без часове', () => {
  const { draft, warnings } = draftFromModel(
    order({
      deliveryDate: null,
      stops: [
        stop({ kind: 'PICKUP', timeFrom: '06:00' }),
        stop({ date: '2026-12-12', timeFrom: '07:00' }),
        stop({ date: '2026-02-30', timeFrom: '09:00' }),
      ],
    }),
    [ROSSI],
  );
  assert.equal(draft.deliveryDate, '2026-12-12');
  assert.equal(draft.stops[1]?.windowFrom, '2026-12-12T06:00:00.000Z');
  assert.equal(draft.stops[2]?.windowFrom, null);
  assert.deepEqual(warnings, [{ code: 'BAD_DATE', stop: 3, field: 'windowFrom' }]);
  const early = draftFromModel(
    order({ deliveryDate: null, stops: [stop({ kind: 'PICKUP' }), stop({ date: '2026-12-01' })] }),
    [ROSSI],
  );
  assert.equal(early.draft.deliveryDate, null);
  assert.deepEqual(early.warnings, [
    { code: 'BAD_DATE', field: 'deliveryDate' },
    { code: 'STOP_OTHER_DAY', stop: 2, field: 'windowFrom' },
  ]);
});

test('несъществуващ час при пролетната смяна на часа → празен и BAD_DATE на това поле', () => {
  const { draft, warnings } = draftFromModel(
    order({
      loadDate: '2027-03-28',
      deliveryDate: '2027-03-28',
      stops: [stop({ kind: 'PICKUP', timeFrom: '02:30', timeTo: '03:15' }), stop()],
    }),
    [ROSSI],
  );
  assert.equal(draft.stops[0]?.windowFrom, null);
  assert.equal(draft.stops[0]?.windowTo, '2027-03-28T01:15:00.000Z');
  assert.deepEqual(warnings, [{ code: 'BAD_DATE', stop: 1, field: 'windowFrom' }]);
  // Есенната смяна: 02:30 съществува (два пъти) — часът остава.
  const autumn = draftFromModel(
    order({
      loadDate: '2026-10-25',
      deliveryDate: '2026-10-25',
      stops: [stop({ kind: 'PICKUP', timeFrom: '02:30' }), stop()],
    }),
    [ROSSI],
  );
  assert.notEqual(autumn.draft.stops[0]?.windowFrom, null);
  assert.deepEqual(autumn.warnings, []);
});

test('година извън 2000–2099 → празна и BAD_DATE (полето за дата в браузъра я показва празна)', () => {
  const a = draftFromModel(order({ loadDate: '0000-01-01', deliveryDate: '9999-12-31' }), [ROSSI]);
  assert.equal(a.draft.loadDate, null);
  assert.equal(a.draft.deliveryDate, null);
  assert.deepEqual(a.warnings, [
    { code: 'BAD_DATE', field: 'loadDate' },
    { code: 'BAD_DATE', field: 'deliveryDate' },
  ]);
});
