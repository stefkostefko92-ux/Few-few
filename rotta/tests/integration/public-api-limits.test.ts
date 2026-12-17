import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { randomToken } from '../../src/auth/crypto.js';
import { formatApiToken } from '../../src/domain/api-key.js';
import { enabled, startHarness, seedCompany, type Harness, type SeedCompany } from './harness.js';
import { api, enableApi, insertKey } from './api-fixture.js';

/** Налучкването и таванът по ключ на публичното API (SPEC инв. 104). Собствен сървър — броячите са в паметта. */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';
const PERIOD = '?from=2026-12-01&to=2026-12-31';

describe('публичното API: налучкване и таван (инв. 104)', { skip }, () => {
  let h: Harness;
  let A: SeedCompany;

  before(async () => {
    h = await startHarness();
    A = await seedCompany(h, 'alfa');
    await enableApi(h, A.id, A.users.OWNER.id);
  });
  after(async () => {
    await h?.close();
  });

  test('104: 120 requests a minute per key → 429 with RateLimit headers; another key is not affected', async () => {
    const k = await insertKey(h, A.id, ['trips:read']);
    const other = await insertKey(h, A.id, ['trips:read']);
    for (let i = 0; i < 120; i += 1) {
      const r = await api(h, 'GET', `/trips${PERIOD}`, k.token);
      assert.equal(r.status, 200, `заявка ${i + 1}`);
    }
    const over = await api(h, 'GET', `/trips${PERIOD}`, k.token);
    assert.equal(over.status, 429);
    assert.equal(over.json.error, 'RATE_LIMITED');
    assert.ok(over.headers.get('ratelimit-policy'));
    assert.equal((await api(h, 'GET', `/trips${PERIOD}`, other.token)).status, 200);
  });

  test('104: 20 failed keys from one IP → 429 even for a valid key; successes are not counted', async () => {
    const k = await insertKey(h, A.id, ['trips:read']);
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await api(h, 'GET', `/trips${PERIOD}`, k.token)).status, 200);
    }
    for (let i = 0; i < 20; i += 1) {
      const r = await api(
        h,
        'GET',
        `/trips${PERIOD}`,
        formatApiToken(randomUUID(), randomToken(32)),
      );
      assert.equal(r.status, 401, `опит ${i + 1}`);
    }
    const blocked = await api(h, 'GET', `/trips${PERIOD}`, k.token);
    assert.equal(blocked.status, 429);
    assert.equal(blocked.json.error, 'RATE_LIMITED');
    // Документът е без ключ и без брояч.
    assert.equal((await api(h, 'GET', '/openapi.json')).status, 200);
  });
});
