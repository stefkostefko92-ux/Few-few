import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  assemble,
  evidenceUsable,
  headings,
  plausible,
  segmentsKm,
  splitRuns,
  straightSegments,
  type TrackBreak,
  type TrackSample,
} from '../src/domain/track.js';

/** Пътят на курса (SPEC инв. 83): прекъсванията, посоката, правдоподобността и сглобяването. */

const T0 = Date.parse('2026-12-03T08:00:00Z');
const at = (s: number) => new Date(T0 + s * 1000);
const sample = (sessionId: string, s: number, lat: number, lng: number): TrackSample => ({
  sessionId,
  recordedAt: at(s),
  lat,
  lng,
});
/** ~0,0013° на изток при 44,5° ≈ 103 m. */
const east = (i: number) => 11.3 + i * 0.0013;

test('83: пауза, смяна на сесия и празнина прекъсват линията', () => {
  const samples = [
    sample('S1', 0, 44.5, east(0)),
    sample('S1', 300, 44.5, east(1)),
    sample('S1', 600, 44.5, east(2)),
    // пауза 650–850
    sample('S1', 900, 44.5, east(3)),
    sample('S1', 1200, 44.5, east(4)),
    // друга сесия веднага след това
    sample('S2', 1500, 44.5, east(5)),
    sample('S2', 1800, 44.5, east(6)),
    // празнина 721 s > 2 × 300 + 120
    sample('S2', 2521, 44.5, east(7)),
    // точно 720 s — свързва се
    sample('S2', 3241, 44.5, east(8)),
  ];
  const breaks: TrackBreak[] = [{ sessionId: 'S1', startedAt: at(650), endedAt: at(850) }];
  const runs = splitRuns([...samples].reverse(), breaks, 300);
  assert.deepEqual(
    runs.map((r) => r.map((p) => (p.recordedAt.getTime() - T0) / 1000)),
    [
      [0, 300, 600],
      [900, 1200],
      [1500, 1800],
      [2521, 3241],
    ],
  );
});

test('83: незатворена пауза и пауза на друга сесия', () => {
  const samples = [sample('S1', 0, 44.5, east(0)), sample('S1', 300, 44.5, east(1))];
  assert.equal(
    splitRuns(samples, [{ sessionId: 'S1', startedAt: at(100), endedAt: null }], 300).length,
    2,
    'незатворената пауза важи до края',
  );
  assert.equal(
    splitRuns(samples, [{ sessionId: 'S9', startedAt: at(100), endedAt: at(200) }], 300).length,
    1,
    'паузата на друга сесия не пречи',
  );
  assert.deepEqual(splitRuns([], [], 300), []);
});

test('83: посоката е от съседните проби; под 50 m — без посока', () => {
  const run = [
    sample('S', 0, 44.5, east(0)),
    sample('S', 300, 44.5, east(1)),
    sample('S', 600, 44.5, east(2)),
    sample('S', 900, 44.5003, east(2)),
  ];
  const h = headings(run);
  assert.equal(h.length, 4);
  assert.ok(Math.abs(h[0]! - 90) < 2, `изток: ${h[0]}`);
  assert.ok(Math.abs(h[1]! - 90) < 2, 'средната — от предишната към следващата');
  assert.ok(h[2]! > 0 && h[2]! < 90, `североизток: ${h[2]}`);
  assert.equal(h[3], null, 'последните две са на ~33 m');
  assert.deepEqual(headings([sample('S', 0, 44.5, 11.3)]), [null]);
});

test('83: отсечката е правдоподобна до 140 km/h и до 2 × правата + 1,5 km', () => {
  const a = sample('S', 0, 44.5, 11.3);
  const far = sample('S', 300, 44.5, 11.426); // ~10 km по права: границата е скоростта
  const leg = (distanceM: number) => ({ distanceM, coords: [] as [number, number][] });
  assert.equal(plausible(leg(10_500), a, far), true, '126 km/h');
  assert.equal(plausible(leg(11_600), a, far), true, '139 km/h');
  assert.equal(plausible(leg(11_800), a, far), false, '141 km/h');
  // ~3,97 km по права за 15 мин: границата е обиколката
  const slow = sample('S', 900, 44.5, 11.35);
  assert.equal(plausible(leg(9_400), a, slow), true, '2 × 3,97 + 1,5 = 9,44 km');
  assert.equal(plausible(leg(9_600), a, slow), false, 'обиколка през следващия изход');
});

test('83: сглобяване — пътните отсечки се сливат, неправдоподобната остава права; 5 знака', () => {
  const run = [
    sample('S', 0, 44.5, 11.3),
    sample('S', 300, 44.5, 11.31),
    sample('S', 600, 44.5, 11.32),
    sample('S', 900, 44.5, 11.33),
  ];
  const road = (from: number, to: number) => ({
    distanceM: 1000,
    coords: [
      [from, 44.5] as [number, number],
      [(from + to) / 2, 44.500123456] as [number, number],
      [to, 44.5] as [number, number],
    ],
  });
  const segs = assemble(run, [road(11.3, 11.31), road(11.31, 11.32), null]);
  assert.deepEqual(
    segs.map((s) => s.kind),
    ['road', 'straight'],
  );
  assert.deepEqual(segs[0]!.coords, [
    [11.3, 44.5],
    [11.305, 44.50012],
    [11.31, 44.5],
    [11.315, 44.50012],
    [11.32, 44.5],
  ]);
  assert.deepEqual(segs[1]!.coords, [
    [11.32, 44.5],
    [11.33, 44.5],
  ]);
  assert.deepEqual(assemble([run[0]!], []), [], 'една проба — само точка, без отсечка');
});

test('83: км по отсечките; правите линии по прекъсванията', () => {
  const runs = [
    [sample('S', 0, 44.5, 11.3), sample('S', 300, 44.5, 11.35)],
    [sample('S', 900, 44.5, 11.4)],
  ];
  const segs = straightSegments(runs);
  assert.equal(segs.length, 1, 'единичната проба не прави отсечка');
  assert.equal(segs[0]!.kind, 'straight');
  const km = segmentsKm(segs);
  assert.ok(Math.abs(km - 3.97) < 0.05, `км: ${km}`);
  assert.equal(segmentsKm([]), 0);
});

test('83: дисциплинарната употреба важи само за проби, събрани след като е обявена (чл. 4, ал. 3 L. 300/1970)', () => {
  const run = [sample('S1', 0, 44.5, east(0)), sample('S1', 300, 44.5, east(1))];
  assert.equal(evidenceUsable(run, null), false, 'не е обявена');
  assert.equal(evidenceUsable(run, at(0)), true, 'обявена преди първата проба');
  assert.equal(evidenceUsable(run, at(1)), false, 'първата проба е отпреди обявяването');
  assert.equal(evidenceUsable([], at(0)), false, 'без проби няма какво да се ползва');
});
