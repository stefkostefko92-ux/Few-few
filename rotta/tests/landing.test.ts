import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANDING_LANGS } from '../src/landing/content.js';
import { LANDING, renderLanding } from '../src/landing/render.js';

/** Публичната страница (SPEC инв. 76): SEO/AEO минимумът за всеки език. */

test('76: заглавие < 60, описание < 160, ≥ 5 ключови думи с „Carbon Stealth“; еднаква структура', () => {
  const it = LANDING.it;
  for (const l of LANDING_LANGS) {
    const t = LANDING[l];
    assert.ok(t.title.length < 60, `${l}: заглавие ${t.title.length}`);
    assert.ok(t.description.length < 160, `${l}: описание ${t.description.length}`);
    assert.ok(t.keywords.length >= 5 && t.keywords.includes('Carbon Stealth'), l);
    assert.equal(t.flow.steps.length, it.flow.steps.length, l);
    assert.equal(t.rules.items.length, it.rules.items.length, l);
    assert.equal(t.faq.items.length, it.faq.items.length, l);
  }
});

test('76: един H1, canonical, hreflang + x-default, JSON-LD, без inline скрипт и без SVG', () => {
  const origin = 'https://rotta.example';
  const html = renderLanding('en', [{ maxDrivers: 5, months: 12, priceCents: 118_800 }], origin);
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1);
  assert.match(html, /<link rel="canonical" href="https:\/\/rotta.example\/en\/">/);
  for (const l of ['it', 'en', 'bg', 'x-default'])
    assert.match(html, new RegExp(`hreflang="${l}"`));
  assert.doesNotMatch(
    html,
    /<svg|<script(?![^>]*(type="application\/ld\+json"|src="\/landing\/hero.js"))/,
  );
  const ld = /<script type="application\/ld\+json">(.*?)<\/script>/s.exec(html)?.[1] ?? '';
  const graph = (JSON.parse(ld) as { '@graph': { '@type': string }[] })['@graph'];
  assert.deepEqual(graph.map((g) => g['@type']).sort(), [
    'BreadcrumbList',
    'FAQPage',
    'Organization',
    'SoftwareApplication',
    'WebPage',
    'WebSite',
  ]);
  assert.match(
    html,
    /Created and Designed by <a href="https:\/\/carbonstealth.eu" target="_blank" rel="noopener">Carbon Stealth VCC<\/a>/,
  );
  assert.match(html, /€1,188.00/, 'цената от плана, без ДДС');
  assert.match(html, /<time datetime="\d{4}-\d{2}-\d{2}">/);
  const none = renderLanding('it', [], origin);
  assert.match(none, /scrivici e ti mandiamo l’offerta/, 'без планове — цена по запитване');
  assert.doesNotMatch(none, /AggregateOffer/);
});

test('76: ключът за IndexNow в уеба (за autodeploy) е същият като в сървъра', async () => {
  const { readFile } = await import('node:fs/promises');
  const { INDEXNOW_KEY } = await import('../src/http/routes/landing.js');
  const file = await readFile(new URL('../web/public/indexnow-key.txt', import.meta.url), 'utf8');
  assert.equal(file.trim(), INDEXNOW_KEY);
  assert.match(INDEXNOW_KEY, /^[0-9a-f]{32}$/);
});

test('76: „Вход“ води към входа на същия език (/accedi?lang=…) — без това входът беше на езика на браузъра', () => {
  for (const lang of ['it', 'en', 'bg'] as const) {
    const html = renderLanding(lang, [], 'https://rotta.carbonstealth.eu');
    const links = html.match(/href="\/accedi[^"]*"/g) ?? [];
    assert.ok(links.length >= 2, lang);
    for (const l of links) assert.equal(l, `href="/accedi?lang=${lang}"`, lang);
  }
});
