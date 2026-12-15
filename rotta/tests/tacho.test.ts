import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDriverCard, CardFileError } from '../src/tacho/card.js';
import { analyze } from '../src/tacho/hos.js';
import { day, driverCardFile, type DayPlan } from './tacho-fixture.js';

/** Тахографът (SPEC инв. 69): файлът от картата и времето за шофиране по Рег. (ЕО) 561/2006 — ориентировъчно. */

const H = 60;
/** A normal day: rest until 06:00, drive 4h, 45' break, drive 4h, then rest. */
const normal = (iso: string): DayPlan => ({
  date: day(iso),
  changes: [
    { at: 0, act: 'REST' },
    { at: 6 * H, act: 'DRIVING' },
    { at: 10 * H, act: 'REST' },
    { at: 10 * H + 45, act: 'DRIVING' },
    { at: 14 * H + 45, act: 'WORK' },
    { at: 15 * H + 15, act: 'REST' },
  ],
});

test('69: картата — номер, име, срок, последно сваляне; дейностите по минути в UTC', () => {
  const file = driverCardFile({
    days: [normal('2026-11-30'), normal('2026-12-01')],
    surname: 'BIANCHI',
    firstNames: 'LUCA',
    cardNumber: 'I100000999888700',
  });
  const c = parseDriverCard(file);
  assert.equal(c.cardNumber, 'I100000999888700');
  assert.equal(c.surname, 'BIANCHI');
  assert.equal(c.firstNames, 'LUCA');
  assert.equal(c.expiry?.toISOString().slice(0, 10), '2029-01-09');
  assert.equal(c.lastDownload?.toISOString().slice(0, 10), '2026-12-01');
  const driving = c.activities.filter((a) => a.kind === 'DRIVING');
  assert.equal(driving.length, 4);
  assert.equal(driving[0]!.start.toISOString(), '2026-11-30T06:00:00.000Z');
  assert.equal(driving[0]!.end.toISOString(), '2026-11-30T10:00:00.000Z');
  // The rest from 15:15 continues into the next day's rest until 06:00: one block, not two.
  const night = c.activities.find((a) => a.start.toISOString() === '2026-11-30T15:15:00.000Z')!;
  assert.equal(night.kind, 'REST');
  assert.equal(night.end.toISOString(), '2026-12-01T06:00:00.000Z');
});

test('69: цикличният буфер — записите се увиват около края и се четат в ред', () => {
  const days = ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28'].map(normal);
  const c = parseDriverCard(
    driverCardFile({ days, bufferSize: 100, bufferStart: 60, generation: 2 }),
  );
  const dates = [
    ...new Set(
      c.activities
        .filter((a) => a.kind === 'DRIVING')
        .map((a) => a.start.toISOString().slice(0, 10)),
    ),
  ];
  assert.deepEqual(dates, ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28']);
});

test('69: не е карта на шофьор или е отрязан — ясна грешка', () => {
  assert.throws(
    () => parseDriverCard(Buffer.from('%PDF-1.7')),
    (e) => e instanceof CardFileError,
  );
  const full = driverCardFile({ days: [normal('2026-12-01')] });
  assert.throws(
    () => parseDriverCard(full.subarray(0, full.length - 40)),
    (e) => e instanceof CardFileError,
  );
});

test('69: нормална седмица — без нарушения; суми по дни', () => {
  const days = ['2026-11-23', '2026-11-24', '2026-11-25', '2026-11-26', '2026-11-27'].map(normal);
  const r = analyze(parseDriverCard(driverCardFile({ days })).activities);
  assert.deepEqual(r.infringements, []);
  const d = r.days.find((x) => x.date === '2026-11-24')!;
  assert.equal(d.driving, 8 * H);
  assert.equal(d.work, 30);
});

test('69: 5 ч. шофиране без почивка; 11 ч. за ден; 15+30 мин. почивка е валидна', () => {
  const long: DayPlan = {
    date: day('2026-12-01'),
    changes: [
      { at: 0, act: 'REST' },
      { at: 5 * H, act: 'DRIVING' },
      { at: 10 * H, act: 'REST' }, // 5h continuous: infringement
      { at: 11 * H, act: 'DRIVING' },
      { at: 13 * H, act: 'REST' }, // 15'
      { at: 13 * H + 15, act: 'DRIVING' },
      { at: 15 * H, act: 'REST' }, // 30' — completes the split break
      { at: 15 * H + 30, act: 'DRIVING' },
      { at: 19 * H + 30, act: 'REST' },
    ],
  };
  const r = analyze(
    parseDriverCard(driverCardFile({ days: [long, normal('2026-12-02')] })).activities,
  );
  const kinds = r.infringements.map((i) => i.kind);
  assert.equal(kinds.filter((k) => k === 'CONTINUOUS_DRIVING').length, 1, 'само първите 5 часа');
  assert.ok(kinds.includes('DAILY_DRIVING'), `${kinds}`);
  const daily = r.infringements.find((i) => i.kind === 'DAILY_DRIVING')!;
  assert.equal(daily.value, 5 * H + 2 * H + 1 * H + 45 + 4 * H);
});

test('69: 60 ч. за седмица и почивка под 9 ч.', () => {
  const heavy = (iso: string): DayPlan => ({
    date: day(iso),
    changes: [
      { at: 0, act: 'REST' },
      { at: 4 * H, act: 'DRIVING' },
      { at: 8 * H + 30, act: 'REST' },
      { at: 9 * H + 15, act: 'DRIVING' },
      { at: 13 * H + 45, act: 'REST' },
      { at: 14 * H + 30, act: 'DRIVING' },
      { at: 15 * H + 30, act: 'REST' },
    ],
  });
  // 6 days × 10h = 60h in one week; the rest from 15:30 to 04:00 is 12h30.
  const week = [
    '2026-11-23',
    '2026-11-24',
    '2026-11-25',
    '2026-11-26',
    '2026-11-27',
    '2026-11-28',
  ].map(heavy);
  const r = analyze(parseDriverCard(driverCardFile({ days: week })).activities);
  assert.ok(r.infringements.some((i) => i.kind === 'WEEKLY_DRIVING' && i.value === 60 * H));
  assert.ok(r.infringements.some((i) => i.kind === 'DAILY_DRIVING_EXTENSIONS'));

  const short: DayPlan = {
    date: day('2026-12-03'),
    changes: [
      { at: 0, act: 'REST' },
      { at: 2 * H, act: 'DRIVING' },
      { at: 6 * H, act: 'REST' },
      { at: 7 * H, act: 'DRIVING' },
      { at: 11 * H, act: 'REST' },
      { at: 17 * H, act: 'DRIVING' }, // only 6h rest, then drives again
      { at: 21 * H, act: 'REST' },
    ],
  };
  const r2 = analyze(
    parseDriverCard(driverCardFile({ days: [normal('2026-12-02'), short, normal('2026-12-04')] }))
      .activities,
  );
  assert.ok(
    r2.infringements.some((i) => i.kind === 'DAILY_REST'),
    JSON.stringify(r2.infringements),
  );
});

test('69: повреден цикличен буфер — CORRUPT бързо, без да се върти (ревю 02.12)', () => {
  const size = 60_000;
  const ring = (
    records: { pos: number; prevLen: number; len: number }[],
    oldest: number,
    newest: number,
  ) => {
    const b = Buffer.alloc(4 + size);
    b.writeUInt16BE(oldest, 0);
    b.writeUInt16BE(newest, 2);
    for (const r of records) {
      b.writeUInt16BE(r.prevLen, 4 + r.pos);
      b.writeUInt16BE(r.len, 4 + r.pos + 2);
      b.writeUInt32BE(Math.floor(Date.UTC(2026, 11, 1) / 1000), 4 + r.pos + 4);
    }
    return b;
  };
  const started = Date.now();
  // Ден с повече от 1440 промени е невъзможен.
  const long = driverCardFile({
    days: [],
    activityRaw: ring([{ pos: 0, prevLen: 0, len: 50_000 }], 0, 0),
  });
  assert.throws(
    () => parseDriverCard(long),
    (e) => e instanceof CardFileError && e.code === 'CORRUPT',
  );
  // Запис, който сочи към себе си (prevLen = размера на буфера), не върти 400 пъти.
  const loop = driverCardFile({
    days: [],
    activityRaw: ring([{ pos: 100, prevLen: size, len: 2_000 }], 5_000, 100),
  });
  assert.throws(
    () => parseDriverCard(loop),
    (e) => e instanceof CardFileError && e.code === 'CORRUPT',
  );
  assert.ok(Date.now() - started < 500, `бавно: ${Date.now() - started} ms`);
});
