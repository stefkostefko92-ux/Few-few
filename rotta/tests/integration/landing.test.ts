import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { enabled, startHarness, seedCompany, login, call, type Harness } from './harness.js';
import { INDEXNOW_KEY } from '../../src/http/routes/landing.js';

/** Публичната страница, robots, sitemap, llms.txt (SPEC инв. 76). */

const skip = !enabled && 'нужен е TEST_DATABASE_URL към база *_test';

describe('landing (инв. 76)', { skip }, () => {
  let h: Harness;
  before(async () => {
    h = await startHarness();
    await h.db.subscriptionPlan.create({
      data: { maxDrivers: 5, months: 12, priceCents: 118_800 },
    });
    await h.db.subscriptionPlan.create({
      data: { maxDrivers: 50, months: 12, priceCents: 999_900, active: false },
    });
  });
  after(async () => {
    await h?.close();
  });

  test('76: / без сесия — страницата за търсачките; със сесия — приложението', async () => {
    const r = await call(h, 'GET', '/', { origin: null });
    assert.equal(r.status, 200);
    const html = r.body.toString('utf8');
    assert.match(html, /<html lang="it">/);
    assert.match(html, /1188,00/, 'активният план');
    assert.doesNotMatch(html, /9999,00/, 'неактивният план не се показва');
    assert.equal(r.headers.get('x-robots-tag'), null);
    assert.match(r.headers.get('content-security-policy') ?? '', /script-src 'self'/);
    assert.equal(r.headers.get('vary'), 'Cookie');
    const A = await seedCompany(h, 'alfa');
    const cookie = await login(h, A.users.MANAGER);
    const app = await call(h, 'GET', '/', { cookie, origin: null });
    assert.doesNotMatch(app.body.toString('utf8'), /<h1>/, 'влезлият не вижда landing');
    const en = await fetch(`${h.base}/en`, { redirect: 'manual' });
    assert.equal(en.status, 301);
    assert.equal(en.headers.get('location'), '/en/');
    const bg = await call(h, 'GET', '/bg/', { origin: null });
    assert.match(bg.body.toString('utf8'), /<html lang="bg">/);
    assert.equal(
      (await fetch(`${h.base}/it/`, { redirect: 'manual' })).headers.get('location'),
      '/',
    );
  });

  test('76: robots, sitemap, llms.txt, ключът за IndexNow; приложението остава noindex', async () => {
    const robots = (await call(h, 'GET', '/robots.txt', { origin: null })).body.toString('utf8');
    assert.match(robots, /Allow: \/\$\nAllow: \/en\/\nAllow: \/bg\//);
    assert.match(robots, /Disallow: \/\n/);
    assert.match(robots, /Sitemap: https:\/\/rotta.test\/sitemap.xml/);
    const map = (await call(h, 'GET', '/sitemap.xml', { origin: null })).body.toString('utf8');
    assert.equal((map.match(/<loc>/g) ?? []).length, 3);
    assert.match(map, /hreflang="x-default"/);
    const llms = await call(h, 'GET', '/llms.txt', { origin: null });
    assert.match(llms.body.toString('utf8'), /^# Rotta/);
    assert.equal(
      (await call(h, 'GET', `/${INDEXNOW_KEY}.txt`, { origin: null })).body.toString('utf8'),
      INDEXNOW_KEY,
    );
    const api = await call(h, 'GET', '/health', { origin: null });
    assert.match(api.headers.get('x-robots-tag') ?? '', /noindex/);
  });
});
