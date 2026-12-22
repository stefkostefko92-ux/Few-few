'use strict';
// Откриваемостта извън самите страници (SEO прегледът, 22.12.2026): robots.txt, разширенията на sitemap.xml за
// снимки и видео, llms.txt и информационните страници (фирмата, речникът, услугите). Общият чеклист на всяка страница
// е в test/seo.test.js.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const ORIGIN = 'https://panevascensori.it';
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const fileOf = (p) => (p.endsWith('/') ? `${p}index.html` : `${p}.html`).slice(1);
const graphOf = (p) => JSON.parse(read(fileOf(p)).match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])['@graph'];
const typesOf = (node) => [].concat(node['@type']);
const unescape = (s) => s.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&amp;', '&');

const sitemap = read('sitemap.xml');
const entries = [...sitemap.matchAll(/<url>[\s\S]*?<\/url>/g)].map((m) => m[0]);
const locOf = (entry) => entry.match(/<loc>([^<]+)<\/loc>/)[1];

// Групите на robots.txt: бот със своя група НЕ чете общата (RFC 9309), затова случайна група изважда бот от правилата.
function robotsGroups() {
  const groups = [];
  let open = false;
  for (const line of read('robots.txt').split('\n').map((l) => l.replace(/#.*/, '').trim()).filter(Boolean)) {
    const [, field, value] = line.match(/^([^:]+):\s*(.*)$/);
    const name = field.toLowerCase();
    if (name === 'user-agent') {
      if (!open) groups.push({ agents: [], rules: [] });
      groups.at(-1).agents.push(value.toLowerCase());
      open = true;
    } else {
      open = false;
      if (name === 'allow' || name === 'disallow') groups.at(-1).rules.push(`${name} ${value}`);
      else assert.equal(name, 'sitemap', `robots.txt: ред, който търсачките не четат еднакво: ${line}`);
    }
  }
  return groups;
}

test('robots.txt: търсачките и AI отговорите четат общата група, която пуска целия сайт', () => {
  const groups = robotsGroups();
  const all = groups.find((g) => g.agents.includes('*'));
  assert.deepEqual(all.rules, ['allow /', 'disallow /api/']);
  const named = new Set(groups.filter((g) => g !== all).flatMap((g) => g.agents));
  for (const bot of ['googlebot', 'googlebot-image', 'googlebot-video', 'google-extended', 'bingbot', 'duckduckbot', 'yandexbot',
    'seznambot', 'petalbot', 'seekportbot', 'applebot', 'oai-searchbot', 'chatgpt-user', 'gptbot', 'claude-searchbot', 'claude-user',
    'claudebot', 'perplexitybot', 'perplexity-user']) {
    assert.ok(!named.has(bot), `${bot} има своя група и не чете общата`);
  }
  assert.match(read('robots.txt'), /^Sitemap: https:\/\/panevascensori\.it\/sitemap\.xml$/m);
});

test('robots.txt не издава админа: него го пази noindex от сървъра', () => {
  assert.doesNotMatch(read('robots.txt'), /\/admin/);
  assert.match(read('server.js'), /setHeader\('X-Robots-Tag', 'noindex, nofollow'\)/);
});

test('sitemap: всяка снимка е на страницата си и е файл на диска; страниците с продукти имат снимки', () => {
  let images = 0;
  for (const entry of entries) {
    const loc = locOf(entry);
    if (loc.endsWith('.pdf')) continue;
    const html = read(fileOf(loc.slice(ORIGIN.length)));
    for (const [, img] of entry.matchAll(/<image:loc>([^<]+)<\/image:loc>/g)) {
      const src = img.slice(ORIGIN.length);
      assert.ok(html.includes(`src="${src}"`), `${loc}: снимката не е на страницата: ${src}`);
      assert.ok(fs.existsSync(path.join(ROOT, src.split('?')[0])), `${loc}: няма файл ${src}`);
      images += 1;
    }
  }
  assert.ok(images >= 150, `само ${images} снимки`);
  for (const p of ['/', '/prodotti', '/staffe-porte-di-piano', '/en/products', '/bg/produkti']) {
    assert.match(entries.find((e) => locOf(e) === ORIGIN + p), /<image:loc>/, p);
  }
});

test('sitemap: видео има само на шестте страници на клиповете и казва същото като VideoObject', () => {
  const withVideo = entries.filter((e) => e.includes('<video:video>'));
  assert.equal(withVideo.length, 6);
  for (const entry of withVideo) {
    const loc = locOf(entry);
    const tag = (name) => unescape(entry.match(new RegExp(`<video:${name}>([^<]*)</video:${name}>`))[1]);
    const video = graphOf(loc.slice(ORIGIN.length)).find((n) => n['@type'] === 'VideoObject');
    assert.equal(tag('title'), video.name, loc);
    assert.equal(tag('description'), video.description, loc);
    assert.equal(tag('thumbnail_loc'), video.thumbnailUrl[0], loc);
    assert.equal(tag('player_loc'), video.embedUrl, loc);
    assert.equal(tag('publication_date'), video.uploadDate, loc);
    const [, min, sec] = video.duration.match(/^PT(\d+)M(\d+)S$/);
    assert.equal(Number(tag('duration')), Number(min) * 60 + Number(sec), loc);
  }
});

test('llms.txt: всеки адрес в него е страница от sitemap-а и всяка италианска страница е в него', () => {
  const llms = read('llms.txt');
  const locs = new Set(entries.map(locOf));
  const links = new Set([...llms.matchAll(/\]\((https:\/\/panevascensori\.it[^)]*)\)/g)].map((m) => m[1]));
  for (const url of links) assert.ok(locs.has(url), `llms.txt сочи адрес извън sitemap-а: ${url}`);
  for (const url of locs) {
    if (/panevascensori\.it\/(en|bg)\//.test(url)) continue;
    assert.ok(links.has(url), `липсва в llms.txt: ${url}`);
  }
});

test('фирмата: AboutPage за Organization и LocalBusiness, с истинския адрес, без измислени профили и часове', () => {
  for (const p of ['/chi-siamo', '/en/about', '/bg/za-nas']) {
    const graph = graphOf(p);
    const page = graph.find((n) => typesOf(n).includes('AboutPage'));
    const org = graph.find((n) => typesOf(n).includes('Organization'));
    assert.deepEqual(page.mainEntity, { '@id': org['@id'] }, p);
    assert.ok(typesOf(org).includes('LocalBusiness'), p);
    assert.equal(org.address.addressLocality, 'Vittuone', p);
    assert.match(org.priceRange, /^€\d+\.\d{2} – €\d+\.\d{2}$/, p);
    for (const field of ['sameAs', 'openingHours', 'openingHoursSpecification', 'geo', 'aggregateRating']) {
      assert.ok(!(field in org), `${p}: ${field} няма източник в данните`);
    }
    const html = read(fileOf(p));
    for (const fact of ['IT09346970966', 'Via Madonna del Salvatore 6', 'Via Milano 7', '202023000002112']) assert.ok(html.includes(fact), `${p}: ${fact}`);
  }
});

test('речникът: термините в JSON-LD са видимите, всеки с котвата си, еднакъв брой на трите езика', () => {
  const counts = ['/glossario-ascensore', '/en/lift-glossary', '/bg/rechnik-asansyor'].map((p) => {
    const html = read(fileOf(p));
    const set = graphOf(p).find((n) => n['@type'] === 'DefinedTermSet');
    for (const term of set.hasDefinedTerm) {
      const id = term.url.split('#')[1];
      const block = unescape((html.match(new RegExp(`<div id="${id}">[\\s\\S]*?</div>`)) || [''])[0]);
      assert.ok(block.includes(`<dt>${term.name}</dt>`) && block.includes(`<dd>${term.description}`), `${p}#${id}: JSON-LD не е видимото`);
    }
    assert.equal(new Set(set.hasDefinedTerm.map((x) => x.url)).size, set.hasDefinedTerm.length, `${p}: повторена котва`);
    return set.hasDefinedTerm.length;
  });
  assert.deepEqual(counts, [20, 20, 20]);
});

test('услугите: само за Милано и провинцията, денонощна е само помощта, телефонът е този на фирмата', () => {
  for (const p of ['/manutenzione-ascensori-milano', '/en/lift-maintenance-milan', '/bg/poddrazhka-asansyori-milano']) {
    const html = read(fileOf(p));
    const graph = graphOf(p);
    const org = graph.find((n) => typesOf(n).includes('Organization'));
    const services = graph.filter((n) => n['@type'] === 'Service');
    assert.equal(services.length, 3, p);
    for (const x of services) {
      const id = x['@id'].split('#')[1];
      const block = unescape((html.match(new RegExp(`<div id="${id}">[\\s\\S]*?</div>`)) || [''])[0]);
      assert.ok(block.includes(x.name) && block.includes(x.description), `${p}#${id}: JSON-LD не е видимото`);
      assert.equal(x.areaServed.name, 'Città metropolitana di Milano', p);
      assert.deepEqual(x.provider, { '@id': org['@id'] }, p);
    }
    const always = services.filter((x) => x.hoursAvailable);
    assert.equal(always.length, 1, p);
    assert.equal(always[0].availableChannel.servicePhone.telephone, org.telephone, p);
    assert.ok(html.includes(`href="tel:${org.telephone.replaceAll(' ', '')}"`), p);
    assert.match(html, /\b112\b/, p);
  }
});

test('трите страници се стигат от всяка страница (футърът)', () => {
  const links = { '': ['/chi-siamo', '/glossario-ascensore', '/manutenzione-ascensori-milano'],
    '/en': ['/en/about', '/en/lift-glossary', '/en/lift-maintenance-milan'],
    '/bg': ['/bg/za-nas', '/bg/rechnik-asansyor', '/bg/poddrazhka-asansyori-milano'] };
  for (const loc of entries.map(locOf)) {
    const p = loc.slice(ORIGIN.length);
    if (p.endsWith('.pdf') || /(staffe-3d|brackets-3d|planki-3d)$/.test(p)) continue; // 3D страницата е отделен документ без футър
    const html = read(fileOf(p));
    for (const href of links[(p.match(/^\/(en|bg)(?=\/)/) || [''])[0]]) assert.ok(html.includes(`href="${href}"`), `${p} → ${href}`);
  }
});
