import { test } from 'node:test';
import assert from 'node:assert/strict';
import { monthRange, romeInstant, romeMonth, shiftMonth } from '../src/domain/month.js';
import { romeDate } from '../src/domain/deadlines.js';

/** Календарният месец по Europe/Rome (SPEC инв. 78): границите са полунощ в Италия, не UTC. */

test('зимен месец: полунощ в Рим е 23:00 UTC предишния ден', () => {
  const r = monthRange('2026-12');
  assert.equal(r.from.toISOString(), '2026-11-30T23:00:00.000Z');
  assert.equal(r.to.toISOString(), '2026-12-31T23:00:00.000Z');
});

test('летен месец: 22:00 UTC; смяната на часа е вътре в месеца', () => {
  assert.equal(monthRange('2026-07').from.toISOString(), '2026-06-30T22:00:00.000Z');
  const march = monthRange('2026-03');
  assert.equal(march.from.toISOString(), '2026-02-28T23:00:00.000Z');
  assert.equal(march.to.toISOString(), '2026-03-31T22:00:00.000Z');
  assert.equal(monthRange('2026-11').from.toISOString(), '2026-10-31T23:00:00.000Z');
});

test('месецът на момент — по Рим', () => {
  assert.equal(romeMonth(new Date('2026-11-30T23:30:00Z')), '2026-12');
  assert.equal(romeMonth(new Date('2026-11-30T22:59:59Z')), '2026-11');
});

test('съседните месеци през годината', () => {
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2027-01', -1), '2026-12');
  assert.equal(shiftMonth('2026-05', 0), '2026-05');
});

test('78, 91: границите на месеца при смяна на часа — полунощ в Рим (лятно/зимно, 31-во е неделя)', () => {
  const cases: [string, string, string][] = [
    ['2024-03', '2024-02-29T23:00:00.000Z', '2024-03-31T22:00:00.000Z'],
    ['2024-04', '2024-03-31T22:00:00.000Z', '2024-04-30T22:00:00.000Z'],
    ['2026-03', '2026-02-28T23:00:00.000Z', '2026-03-31T22:00:00.000Z'],
    ['2026-10', '2026-09-30T22:00:00.000Z', '2026-10-31T23:00:00.000Z'],
    ['2026-11', '2026-10-31T23:00:00.000Z', '2026-11-30T23:00:00.000Z'],
    ['2027-10', '2027-09-30T22:00:00.000Z', '2027-10-31T23:00:00.000Z'],
  ];
  for (const [m, from, to] of cases) {
    const r = monthRange(m);
    assert.equal(r.from.toISOString(), from, `${m} от`);
    assert.equal(r.to.toISOString(), to, `${m} до`);
  }
});

test('91: отместването на Рим е вярно за всеки час от 2026–2028 (и при повторно извикване от кеша)', () => {
  const ref = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome',
    timeZoneName: 'shortOffset',
  });
  const offsetMin = (at: Date): number => {
    const name = ref.formatToParts(at).find((p) => p.type === 'timeZoneName')!.value;
    return Number(/GMT\+(\d)/.exec(name)![1]) * 60;
  };
  for (const pass of [1, 2]) {
    for (let t = Date.UTC(2026, 0, 1); t < Date.UTC(2029, 0, 1); t += 3_600_000) {
      const at = new Date(t);
      const date = romeDate(at);
      const minute = (((at.getUTCHours() * 60 + offsetMin(at)) % 1440) + 1440) % 1440;
      // В нощта на есенната смяна стенният час 02:00–02:59 се среща два пъти; romeInstant дава втория (CET).
      const back = romeInstant(date, minute);
      const ambiguous = offsetMin(at) === 120 && offsetMin(new Date(t + 3_600_000)) === 60;
      assert.equal(back.getTime(), ambiguous ? t + 3_600_000 : t, `${pass}: ${at.toISOString()}`);
    }
  }
});
