import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { enabled, startHarness, seedCompany, login, call, type Harness } from './harness.js';

/** Списъкът с курсове: над тавана от 500 сървърът казва `truncated`, вместо мълчаливо да реже. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('списъкът с курсове', { skip }, () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
  });
  after(async () => {
    await h?.close();
  });

  test('над 500 курса в периода → 500 и truncated: true; до 500 → truncated: false', async () => {
    const A = await seedCompany(h, 'alfa');
    const cookie = await login(h, A.users.MANAGER);
    const day = (i: number) => new Date(Date.UTC(2026, 10, 1 + (i % 28)));
    await h.db.trip.createMany({
      data: Array.from({ length: 501 }, (_, i) => ({
        companyId: A.id,
        date: day(i),
        reference: `T-${i}`,
      })),
    });
    const all = await call(h, 'GET', '/api/v1/trips?from=2026-11-01&to=2026-11-30', { cookie });
    assert.equal(all.status, 200, JSON.stringify(all.json));
    assert.equal((all.json.trips as unknown[]).length, 500);
    assert.equal(all.json.truncated, true);
    const one = await call(h, 'GET', '/api/v1/trips?from=2026-11-01&to=2026-11-01', { cookie });
    assert.equal(one.json.truncated, false);
    assert.ok((one.json.trips as unknown[]).length < 500);
  });
});
