import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { DEFAULT_PLANS } from '../src/billing/plans.js';
import { FEATURES } from '../src/features.js';
import { tipKey } from '../src/http/tips.js';
import { hasKey, LOCALES, translator } from '../src/i18n.js';
import { ROOT } from '../src/paths.js';

/**
 * „?“ на витрината (собственикът, 22.12.2026): всяка функция, всеки план и всеки ред с лимит или цена в
 * ценовата таблица има обяснение на двата езика.
 */
const view = (path: string): string => readFileSync(join(ROOT, 'views', path), 'utf8');

const explained = (keys: string[]): string[] =>
  LOCALES.flatMap((locale) =>
    keys.filter((key) => !hasKey(locale, tipKey(key))).map((key) => `${locale} ${key}`),
  );

test('всяка функция от регистъра има обяснение на двата езика', () => {
  assert.deepEqual(explained(FEATURES.map((f) => `features.${f.code}`)), []);
});

test('всеки план и всеки ред от ценовата таблица има обяснение на двата езика', () => {
  const page = view('site/pricing.ejs');
  const rows = [...page.matchAll(/<th scope="row"[^\n]*/g)].map((m) => m[0]);
  assert.ok(rows.length >= 6, 'редовете на таблицата не са намерени');
  assert.deepEqual(
    rows.filter((row) => !/<%-\s*tip\(/.test(row)),
    [],
    'ред без „?“',
  );
  const keys = [...page.matchAll(/tip\('(site\.[^']+[^.'])'/g)].map((m) => m[1]!);
  assert.deepEqual(explained([...keys, ...DEFAULT_PLANS.map((p) => `site.plan.${p.code}`)]), []);
});

test('всяка непозната дума от витрината има име и обяснение', () => {
  const sources = [
    'site/home.ejs',
    'site/pricing.ejs',
    'site/accountants.ejs',
    'site/einvoicing2028.ejs',
    'site/landing.ejs',
    'partials/home-trial.ejs',
    'partials/home-recv.ejs',
    'partials/home-road.ejs',
  ].map(view);
  const terms = new Set(
    sources
      .flatMap((source) => [...source.matchAll(/terms: (\[[^\]]*\]|\{[^}]*\}\[page\])/g)])
      .flatMap((m) => [...m[1]!.matchAll(/'([a-z0-9]+)'/g)].map((word) => word[1]!)),
  );
  assert.ok(terms.size >= 10);
  const keys = [...terms].map((term) => `site.term.${term}`);
  assert.deepEqual(explained(keys), []);
  for (const locale of LOCALES) {
    for (const key of keys) assert.notEqual(translator(locale)(key), '');
  }
});

test('витрината не показва неприложения лимит „Фирми“ и одитна следа без страница', () => {
  assert.doesNotMatch(view('site/pricing.ejs'), /maxCompanies|table\.companies/);
  assert.doesNotMatch(view('site/home.ejs'), /maxCompanies/);
  assert.match(readFileSync(join(ROOT, 'src/routes/site.ts'), 'utf8'), /f\.code !== 'audit-log'/);
});
