import test from 'node:test';
import assert from 'node:assert';
import { wheelArcs, landingRotation, polar, WHEEL_R } from '../../../../client/src/lib/wheelGeometry';

/**
 * Колелото на късмета се рисува на <canvas> (правилото „никога SVG“, 04.11). Геометрията е
 * чиста и тествана тук: резените следват реалните шансове от routes/wheel.ts, а въртенето спира
 * стрелката (12 ч.) точно в спечеления резен.
 */
const SEGMENTS = [
  { id: 'ring', chance: 0.04 },
  { id: 'gold_stash', chance: 0.3 },
  { id: 'jackpot', chance: 0.01 },
  { id: 'insight', chance: 0.25 },
  { id: 'potion', chance: 0.4 },
];

test('резените покриват точно 360° без дупки и застъпване', () => {
  const arcs = wheelArcs(SEGMENTS);
  assert.strictEqual(arcs.length, SEGMENTS.length);
  assert.strictEqual(arcs[0].a0, 0);
  for (let i = 1; i < arcs.length; i++) assert.ok(Math.abs(arcs[i].a0 - arcs[i - 1].a1) < 1e-9);
  assert.ok(Math.abs(arcs[arcs.length - 1].a1 - 360) < 1e-9);
});

test('размерът следва шанса, а най-малкият резен е поне ~4°, за да се вижда', () => {
  const arcs = wheelArcs(SEGMENTS);
  const by = (id: string) => arcs.find((a) => a.seg.id === id)!;
  const span = (id: string) => by(id).a1 - by(id).a0;
  assert.ok(span('potion') > span('gold_stash'));
  assert.ok(span('gold_stash') > span('insight'));
  assert.ok(span('jackpot') >= 3.5, `джакпотът е ${span('jackpot')}°`);
});

test('редът на рисуване редува цветовете; непознат id отива накрая', () => {
  const ids = wheelArcs([...SEGMENTS, { id: 'mystery', chance: 0.1 }]).map((a) => a.seg.id);
  assert.deepStrictEqual(ids, ['gold_stash', 'insight', 'potion', 'jackpot', 'ring', 'mystery']);
});

test('празен списък → няма резени', () => {
  assert.deepStrictEqual(wheelArcs([]), []);
});

test('въртенето спира стрелката в спечеления резен и винаги е напред', () => {
  for (const cur of [0, 137.5, 2160 + 45, -30]) {
    for (const target of [0.5, 90, 181, 359]) {
      const r = landingRotation(cur, target, 6);
      assert.ok(r > cur, `назад: ${cur} → ${r}`);
      const atPointer = (((r + target) % 360) + 360) % 360;
      assert.ok(atPointer < 1e-9 || 360 - atPointer < 1e-9, `стрелката сочи ${atPointer}°, не 0°`);
    }
  }
});

test('polar: 0° е 12 часа, 90° е 3 часа (по часовника)', () => {
  const [x0, y0] = polar(WHEEL_R, 0);
  assert.ok(Math.abs(x0) < 1e-9 && Math.abs(y0 + WHEEL_R) < 1e-9);
  const [x1, y1] = polar(WHEEL_R, 90);
  assert.ok(Math.abs(x1 - WHEEL_R) < 1e-9 && Math.abs(y1) < 1e-9);
});
