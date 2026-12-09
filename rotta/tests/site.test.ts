import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTRACT_VERSION, contractDocument } from '../src/contract/document.js';
import { LANDING_LANGS } from '../src/landing/content.js';
import { INDEXNOW_KEY, llmsTxt, robotsTxt, sitemapXml } from '../src/landing/discovery.js';
import { FEATURES } from '../src/landing/features/index.js';
import { renderNotFound } from '../src/landing/notfound.js';
import { LANDING } from '../src/landing/render.js';
import { CONTRACT_TRANSLATIONS } from '../src/landing/legal/contract.js';
import { renderPage } from '../src/landing/pages.js';
import { PAGE_IDS, pageAt, pathOf, type PageId } from '../src/landing/site.js';

/** Сайтът за търсачките (SPEC инв. 88): регистър, SEO правила, правни текстове, sitemap/robots/llms. */

const origin = 'https://rotta.example';
const ctx = { origin, plans: [] };
const html = (id: PageId, lang: (typeof LANDING_LANGS)[number]) => renderPage(id, lang, ctx);
const escHtml = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const attr = (page: string, re: RegExp) => re.exec(page)?.[1] ?? '';
const graphOf = (page: string) =>
  (
    JSON.parse(attr(page, /<script type="application\/ld\+json">(.*?)<\/script>/s)) as {
      '@graph': { '@type': string; itemListElement?: { name: string; item: string }[] }[];
    }
  )['@graph'];

test('88: регистърът — всяка страница на трите езика, адресите са уникални и се намират обратно', () => {
  const seen = new Set<string>();
  for (const id of PAGE_IDS) {
    for (const l of LANDING_LANGS) {
      const p = pathOf(id, l);
      assert.ok(!seen.has(p), `повторен адрес ${p}`);
      seen.add(p);
      assert.deepEqual(pageAt(p), { id, lang: l }, p);
      assert.match(p, /^\/[a-z0-9/-]*$/, `без параметри и главни букви: ${p}`);
      if (l !== 'it') assert.ok(p.startsWith(`/${l}/`), p);
      else assert.ok(!/^\/(en|bg)\//.test(p), p);
    }
  }
  assert.ok(PAGE_IDS.length >= 16, 'началната, разделът, 9 функции и 5 правни');
  // M33: часовете за заплатите, сервизът и плащанията имат свои страници.
  for (const id of ['feature:presenze', 'feature:maintenance', 'feature:payments'] as const) {
    assert.ok(PAGE_IDS.includes(id), id);
  }
  assert.equal(pageAt('/funzionalita/nope'), null);
});

test('88: SEO на всяка страница — заглавие, описание, ключови думи, един H1, canonical, hreflang, без SVG', () => {
  const titles = new Set<string>();
  const descriptions = new Set<string>();
  for (const id of PAGE_IDS) {
    for (const l of LANDING_LANGS) {
      const page = html(id, l);
      const where = `${id}/${l}`;
      const title = attr(page, /<title>(.*?)<\/title>/);
      const description = attr(page, /<meta name="description" content="(.*?)">/);
      assert.ok(title.length > 0 && title.length < 60, `${where}: заглавие ${title.length}`);
      assert.ok(description.length > 0 && description.length < 160, `${where}: описание`);
      assert.ok(!titles.has(title), `${where}: заглавието се повтаря`);
      assert.ok(!descriptions.has(description), `${where}: описанието се повтаря`);
      titles.add(title);
      descriptions.add(description);
      const keywords = attr(page, /<meta name="keywords" content="(.*?)">/).split(', ');
      assert.ok(keywords.length >= 5 && keywords.includes('Carbon Stealth'), where);
      assert.equal((page.match(/<h1[\s>]/g) ?? []).length, 1, `${where}: един H1`);
      assert.match(page, new RegExp(`<html lang="${l}">`));
      assert.match(page, new RegExp(`<link rel="canonical" href="${origin}${pathOf(id, l)}">`));
      for (const h of LANDING_LANGS)
        assert.match(page, new RegExp(`hreflang="${h}" href="${origin}${pathOf(id, h)}"`), where);
      assert.match(page, new RegExp(`hreflang="x-default" href="${origin}${pathOf(id, 'it')}"`));
      assert.match(page, /<meta property="og:image" content="https:\/\//);
      assert.match(page, /<meta name="twitter:card" content="summary_large_image">/);
      assert.match(page, /<time datetime="\d{4}-\d{2}-\d{2}">/, `${where}: дата`);
      assert.match(page, /Created and Designed by <a href="https:\/\/carbonstealth.eu"/);
      assert.doesNotMatch(
        page,
        /<svg|\.svg"|<script(?![^>]*(type="application\/ld\+json"|src="\/landing\/hero.js"))/,
        where,
      );
    }
  }
});

test('88: JSON-LD — общите типове, хлебните трохи съвпадат с видимите, функциите имат FAQ и HowTo', () => {
  for (const id of PAGE_IDS) {
    for (const l of LANDING_LANGS) {
      const page = html(id, l);
      const graph = graphOf(page);
      const types = graph.map((g) => g['@type']);
      for (const t of ['Organization', 'WebSite', 'BreadcrumbList'])
        assert.ok(types.includes(t), `${id}/${l}: ${t}`);
      const pageType = id === 'features' ? 'CollectionPage' : 'WebPage';
      assert.ok(types.includes(pageType), `${id}/${l}: ${pageType}`);
      if (id.startsWith('feature:')) {
        assert.ok(types.includes('FAQPage') && types.includes('HowTo'), `${id}/${l}`);
      }
      const crumbs = graph.find((g) => g['@type'] === 'BreadcrumbList')!.itemListElement ?? [];
      assert.equal(crumbs.at(-1)?.item, `${origin}${pathOf(id, l)}`, `${id}/${l}: последната`);
      if (id !== 'home') {
        const visible = attr(page, /<nav class="crumbs"[^>]*>(.*?)<\/nav>/s);
        for (const c of crumbs) assert.ok(visible.includes(c.name), `${id}/${l}: ${c.name}`);
      }
    }
  }
});

test('88: ≤ 2 кликвания от началната до всяка страница; колонтитулът води до всички правни', () => {
  const legal: PageId[] = ['privacy', 'terms', 'dpa', 'legal-notice', 'accessibility'];
  for (const l of LANDING_LANGS) {
    const links = (id: PageId) =>
      [...html(id, l).matchAll(/href="(\/[^"#?]*)/g)]
        .map((m) => pageAt(m[1]!))
        .filter((p) => p?.lang === l)
        .map((p) => p!.id);
    const depth = new Map<PageId, number>([['home', 0]]);
    let frontier: PageId[] = ['home'];
    for (let d = 1; d <= 2; d++) {
      const next: PageId[] = [];
      for (const id of frontier)
        for (const to of links(id))
          if (!depth.has(to)) {
            depth.set(to, d);
            next.push(to);
          }
      frontier = next;
    }
    for (const id of PAGE_IDS) assert.ok(depth.has(id), `${l}: ${id} е на повече от 2 кликвания`);
    for (const id of PAGE_IDS) {
      const foot = attr(html(id, l), /<footer class="foot">(.*?)<\/footer>/s);
      for (const x of legal) assert.ok(foot.includes(`href="${pathOf(x, l)}"`), `${id}/${l}: ${x}`);
    }
  }
});

test('88: условията и договорът по чл. 28 — италианският от източника на PDF-а, преводът е на същата версия', () => {
  for (const kind of ['conditions', 'dpa'] as const) {
    const it = contractDocument({ kind, party: null, date: new Date() });
    for (const l of ['en', 'bg'] as const) {
      const tr = CONTRACT_TRANSLATIONS[l];
      assert.equal(tr.version, CONTRACT_VERSION, `${l}: нова версия на договора без нов превод`);
      const blocks = tr[kind];
      assert.equal(blocks.length, it.length, `${kind}/${l}: брой блокове`);
      blocks.forEach((b, i) => {
        const o = it[i]!;
        assert.equal(b.k, o.k, `${kind}/${l} #${i}`);
        if (o.k !== 'sign' && b.k !== 'sign' && o.lead && /^\d/.test(o.lead))
          assert.equal(b.lead, o.lead, `${kind}/${l} #${i}: номерът на точката`);
      });
    }
    const page = html(kind === 'conditions' ? 'terms' : 'dpa', 'it');
    for (const b of it)
      if (b.k === 'h2') assert.ok(page.includes(escHtml(b.text)), `${kind}: ${b.text}`);
  }
  for (const l of ['en', 'bg'] as const) {
    for (const id of ['terms', 'dpa'] as const) {
      const page = html(id, l);
      assert.match(page, /class="translation-note"/, `${id}/${l}: бележката за превода`);
      assert.ok(page.includes(`href="${pathOf(id, 'it')}"`), `${id}/${l}: връзка към италианския`);
    }
    // Информацията по чл. 13 GDPR важи на езика на читателя — без „важи само италианският“.
    for (const id of ['privacy', 'legal-notice', 'accessibility'] as const)
      assert.doesNotMatch(html(id, l), /class="translation-note"/, `${id}/${l}`);
  }
});

test('88: поверителността описва това, което кодът прави', () => {
  for (const l of LANDING_LANGS) {
    const page = html('privacy', l);
    for (const fact of ['rotta_session', 'netcup GmbH', 'Brevo', 'OpenCage', 'Revolut', 'Firebase'])
      assert.ok(page.includes(fact), `${l}: ${fact}`);
    assert.ok(page.includes('privacy@carbonstealth.eu'), l);
    assert.doesNotMatch(page, /Google Analytics|googletagmanager|fonts\.googleapis/);
  }
});

test('88: robots пуска само регистъра, sitemap има всеки адрес с алтернативите, llms.txt — функциите и правните', () => {
  const robots = robotsTxt(origin);
  assert.match(robots, /Allow: \/\$\nAllow: \/en\/\nAllow: \/bg\//);
  assert.match(robots, /Disallow: \/\n/);
  for (const id of PAGE_IDS) {
    const p = pathOf(id, 'it');
    assert.ok(
      robots.split('\n').some((line) => {
        const rule = line.replace(/^Allow: /, '');
        return (
          line.startsWith('Allow: ') && (rule.endsWith('$') ? rule === `${p}$` : p.startsWith(rule))
        );
      }),
      `robots: ${p}`,
    );
  }
  const map = sitemapXml(origin);
  assert.equal((map.match(/<loc>/g) ?? []).length, PAGE_IDS.length * LANDING_LANGS.length);
  for (const id of PAGE_IDS)
    for (const l of LANDING_LANGS) assert.ok(map.includes(`<loc>${origin}${pathOf(id, l)}</loc>`));
  assert.equal(
    (map.match(/hreflang="x-default"/g) ?? []).length,
    PAGE_IDS.length * LANDING_LANGS.length,
  );
  assert.match(map, /<lastmod>\d{4}-\d{2}-\d{2}<\/lastmod>/);
  const llms = llmsTxt(origin);
  assert.match(llms, /^# Rotta/);
  for (const id of PAGE_IDS)
    assert.ok(llms.includes(`${origin}${pathOf(id, 'en')}`), `llms: ${id}`);
});

type Node = Record<string, unknown>;

test('88: 404 — noindex без canonical, но и тя носи ≥ 5 ключови думи с „Carbon Stealth“', () => {
  for (const l of LANDING_LANGS) {
    const page = renderNotFound(l, origin);
    const keywords = attr(page, /<meta name="keywords" content="(.*?)">/).split(', ');
    assert.ok(keywords.length >= 5 && keywords.includes('Carbon Stealth'), l);
    assert.match(page, /<meta name="robots" content="noindex">/);
    assert.doesNotMatch(page, /rel="canonical"/);
  }
});

test('88: JSON-LD е един свързан граф — уникални @id, трохите към страницата, контакт за Италия', () => {
  for (const id of PAGE_IDS) {
    for (const l of LANDING_LANGS) {
      const where = `${id}/${l}`;
      const graph = graphOf(html(id, l)) as unknown as Node[];
      const ids = graph.map((g) => g['@id']).filter((x) => x !== undefined);
      assert.equal(new Set(ids).size, ids.length, `${where}: повторен @id`);
      const webPage = graph.find(
        (g) => g['@type'] === 'WebPage' || g['@type'] === 'CollectionPage',
      )!;
      const crumbs = graph.find((g) => g['@type'] === 'BreadcrumbList')!;
      assert.ok(crumbs['@id'], `${where}: @id на трохите`);
      assert.deepEqual(webPage.breadcrumb, { '@id': crumbs['@id'] }, where);
      const org = graph.find((g) => g['@type'] === 'Organization')!;
      const contact = org.contactPoint as Node | undefined;
      assert.equal(contact?.['@type'], 'ContactPoint', where);
      assert.deepEqual(contact?.areaServed, { '@type': 'Country', name: 'Italy' }, where);
      assert.equal(org.legalName, 'Carbon Stealth VCC', where);
      const speakable = (webPage.speakable as Node | undefined)?.cssSelector;
      if (speakable) assert.deepEqual(speakable, ['#lead'], `${where}: speakable само на увода`);
    }
  }
});

test('88: софтуерът — един @id на трите езика, цена на месец без ДДС, вързан за началната', () => {
  const plans = [
    { maxDrivers: 5, months: 12, priceCents: 118_800 },
    { maxDrivers: null, months: 1, priceCents: 19_900 },
  ];
  for (const l of LANDING_LANGS) {
    const graph = graphOf(renderPage('home', l, { origin, plans })) as unknown as Node[];
    const app = graph.find((g) => g['@type'] === 'SoftwareApplication')!;
    assert.equal(app['@id'], `${origin}/#software`, l);
    assert.equal(app.areaServed, undefined, `${l}: areaServed не е свойство на софтуера`);
    const offers = app.offers as Node;
    assert.equal(offers.lowPrice, '99.00', `${l}: най-ниската цена на месец`);
    assert.equal(offers.highPrice, '199.00', l);
    assert.deepEqual(offers.eligibleRegion, { '@type': 'Country', name: 'Italy' });
    assert.equal((offers.priceSpecification as Node).valueAddedTaxIncluded, false);
    const webPage = graph.find((g) => g['@type'] === 'WebPage')!;
    assert.deepEqual(webPage.mainEntity, { '@id': `${origin}/#software` }, l);
  }
});

test('88: стъпките на началната водят към функциите с името на функцията', () => {
  for (const l of LANDING_LANGS) {
    const page = html('home', l);
    for (const s of LANDING[l].flow.steps) {
      if (!s.feature) continue;
      const f = s.feature as keyof typeof FEATURES;
      const anchor = `href="${pathOf(`feature:${f}`, l)}">${escHtml(FEATURES[f][l].name)}</a>`;
      assert.ok(page.includes(anchor), `${l}: ${f}`);
    }
  }
});

test('88: robots пуска sitemap, ключа за IndexNow и security.txt; llms.txt има италианските страници', () => {
  const robots = robotsTxt(origin).split('\n');
  for (const p of [
    '/sitemap.xml',
    '/indexnow-key.txt',
    `/${INDEXNOW_KEY}.txt`,
    '/.well-known/security.txt',
  ])
    assert.ok(robots.includes(`Allow: ${p}`), `robots: ${p}`);
  const llms = llmsTxt(origin);
  for (const id of PAGE_IDS.filter(
    (x) => x === 'home' || x === 'features' || x.startsWith('feature:'),
  ))
    assert.ok(llms.includes(`(${origin}${pathOf(id, 'it')})`), `llms: ${id}/it`);
  assert.ok(llms.indexOf('## Optional') > llms.indexOf('## Features'), 'правните — в Optional');
  assert.ok(llms.indexOf('## Optional') < llms.indexOf(`${pathOf('privacy', 'en')})`));
});
