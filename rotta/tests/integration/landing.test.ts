import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { enabled, startHarness, seedCompany, login, call, type Harness } from './harness.js';
import { INDEXNOW_KEY } from '../../src/http/routes/landing.js';
import { PAGE_IDS, pathOf } from '../../src/landing/site.js';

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
    assert.equal((map.match(/<loc>/g) ?? []).length, PAGE_IDS.length * 3);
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

  test('88: всяка страница от регистъра е 200 и индексируема; другата форма на адреса → 301', async () => {
    for (const id of PAGE_IDS) {
      for (const l of ['it', 'en', 'bg'] as const) {
        const path = pathOf(id, l);
        const r = await call(h, 'GET', path, { origin: null });
        assert.equal(r.status, 200, path);
        assert.match(r.headers.get('content-type') ?? '', /text\/html/, path);
        assert.equal(r.headers.get('x-robots-tag'), null, path);
        assert.match(r.body.toString('utf8'), new RegExp(`<html lang="${l}">`), path);
        if (path === '/') continue;
        const other = path.endsWith('/') ? path.slice(0, -1) : `${path}/`;
        const moved = await fetch(`${h.base}${other}`, { redirect: 'manual' });
        assert.equal(moved.status, 301, other);
        assert.equal(moved.headers.get('location'), path, other);
      }
    }
  });

  test('88: непознат адрес под /funzionalita/, /en/, /bg/ → 404 на езика му; адресите на приложението остават', async () => {
    for (const [path, lang] of [
      ['/funzionalita/nope', 'it'],
      ['/en/nope', 'en'],
      ['/bg/funktsii/nope', 'bg'],
    ] as const) {
      const r = await call(h, 'GET', path, { origin: null });
      assert.equal(r.status, 404, path);
      const body = r.body.toString('utf8');
      assert.match(body, new RegExp(`<html lang="${lang}">`), path);
      assert.match(body, new RegExp(`href="${pathOf('home', lang)}"`), path);
      assert.match(r.headers.get('x-robots-tag') ?? '', /noindex/, path);
    }
    // Адресите на приложението минават покрай сайта (в теста няма билд на уеба → общият 404 на API-то).
    const app = await call(h, 'GET', '/viaggi', { origin: null });
    assert.doesNotMatch(
      app.body.toString('utf8'),
      /<html/,
      'адресът на приложението не е страница на сайта',
    );
  });
});
