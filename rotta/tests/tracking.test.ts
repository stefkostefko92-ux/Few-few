import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decideSample, type TrackingContext } from '../src/domain/tracking.js';

const T0 = new Date('2026-12-02T06:00:00Z');
const at = (min: number): Date => new Date(T0.getTime() + min * 60_000);

const base = (over: Partial<TrackingContext> = {}): TrackingContext => ({
  profile: { active: true, samplingSeconds: 300, retentionDays: 30 },
  session: { startedAt: T0, endedAt: null },
  breaks: [],
  lastAcceptedRecordedAt: null,
  now: at(60),
  ...over,
});
const sample = (min: number, extra: Record<string, unknown> = {}) => ({
  recordedAt: at(min),
  lat: 44.494887,
  lng: 11.342616,
  accuracyM: 14,
  ...extra,
});

test('правило 1: без активен профил — NOT_AUTHORIZED', () => {
  const d = decideSample(
    base({ profile: { active: false, samplingSeconds: 300, retentionDays: 30 } }),
    sample(10),
  );
  assert.deepEqual(d, { accept: false, reason: 'NOT_AUTHORIZED' });
});

test('правило 2: без отворена сесия — NO_SESSION', () => {
  assert.deepEqual(decideSample(base({ session: null }), sample(10)), {
    accept: false,
    reason: 'NO_SESSION',
  });
});

test('правило 3: времето е в [startedAt, min(endedAt, now + 2 мин)]', () => {
  const out = { accept: false, reason: 'OUT_OF_WINDOW' };
  assert.deepEqual(decideSample(base(), sample(-1)), out, 'преди началото');
  assert.deepEqual(decideSample(base(), sample(63)), out, 'в бъдещето над 2 мин');
  assert.equal(decideSample(base(), sample(61)).accept, true, 'до 2 мин напред — часовникът');
  const ended = base({ session: { startedAt: T0, endedAt: at(30) } });
  assert.deepEqual(decideSample(ended, sample(31)), out, 'след „Край“');
  assert.equal(decideSample(ended, sample(29)).accept, true, 'преди „Край“, пратена по-късно');
});

test('правило 3: проба в почивка или получена докато тече почивка — отказана (H3)', () => {
  const closed = base({ breaks: [{ startedAt: at(20), endedAt: at(40) }] });
  assert.deepEqual(decideSample(closed, sample(30)), { accept: false, reason: 'ON_BREAK' });
  assert.equal(decideSample(closed, sample(45)).accept, true);
  const open = base({ breaks: [{ startedAt: at(50), endedAt: null }] });
  assert.deepEqual(
    decideSample(open, sample(10)),
    { accept: false, reason: 'ON_BREAK' },
    'докато тече почивка не се приема нищо, дори с дата отпреди нея',
  );
});

test('правило 4: честотата — растящо време и поне samplingSeconds между приетите', () => {
  const ctx = base({ lastAcceptedRecordedAt: at(10) });
  assert.deepEqual(decideSample(ctx, sample(12)), { accept: false, reason: 'TOO_DENSE' });
  assert.deepEqual(decideSample(ctx, sample(9)), { accept: false, reason: 'TOO_DENSE' });
  assert.equal(decideSample(ctx, sample(15)).accept, true);
});

test('правило 5: скоростта не се пази; точността и координатите се закръглят', () => {
  const d = decideSample(base(), sample(10, { speedKmh: 88, accuracyM: 14 }));
  assert.ok(d.accept);
  assert.equal(d.sample.lat, 44.4949, '4 знака ≈ 11 м — достатъчно за доставка, по-малко данни');
  assert.equal(d.sample.lng, 11.3426);
  assert.equal(d.sample.accuracyM, 10);
  const up = decideSample(base(), sample(10, { accuracyM: 16 }));
  assert.ok(up.accept);
  assert.equal(up.sample.accuracyM, 20, 'закръгляне до най-близките 10 м, не надолу');
  assert.ok(!('speedKmh' in d.sample));
});

test('правило 6: purgeAt = сега + retentionDays, записано в пробата', () => {
  const d = decideSample(base(), sample(10));
  assert.ok(d.accept);
  assert.equal(d.sample.purgeAt.getTime(), at(60).getTime() + 30 * 86_400_000);
});

test('невалидни координати — INVALID', () => {
  assert.deepEqual(decideSample(base(), sample(10, { lat: 91 })), {
    accept: false,
    reason: 'INVALID',
  });
  assert.deepEqual(decideSample(base(), sample(10, { lng: Number.NaN })), {
    accept: false,
    reason: 'INVALID',
  });
});
