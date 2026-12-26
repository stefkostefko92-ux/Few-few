// Доверие (tools/seo/doverie.md): обхождач без JavaScript трябва да види от началната кой стои зад играта,
// как се свързваш и къде е политиката за поверителност. Footer-ът на Landing.tsx се рисува в браузъра,
// затова сървърът (seo/pages.ts → #seo-bootstrap и JSON-LD) носи същите връзки и реквизити.
// Шаблонът е client/index.html с маркерите <!--seo:head--> и <!--seo:body-->.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { matchRoute, renderPage } from '../../seo/pages';
import { LOCALES } from '../../seo/copy';

const clientDir = path.resolve(__dirname, '../../../../client');
const TEMPLATE = fs.readFileSync(path.join(clientDir, 'index.html'), 'utf8');
const page = (lang?: string) => renderPage(TEMPLATE, matchRoute('/', lang)!);
const boot = (html: string) => (html.match(/<div id="seo-bootstrap"[\s\S]*?<\/div>/) || [''])[0];

test('#seo-bootstrap носи контакт (mailto), поверителност, условия и издателя — на всеки език', () => {
  for (const lang of LOCALES) {
    const b = boot(page(lang));
    assert.ok(b, `няма #seo-bootstrap (${lang})`);
    assert.match(b, /<a href="mailto:info@carbonstealth\.eu">/, lang);
    assert.match(b, /<a href="\/privacy">/, lang);
    assert.match(b, /<a href="\/terms">/, lang);
    assert.match(b, /Carbon Stealth VCC/, lang);
  }
});

test('Organization в JSON-LD: контакт и дружеството с каноничния @id и реквизитите', () => {
  const html = page();
  const graph = JSON.parse((html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/) || ['', '{}'])[1]);
  const nodes: Record<string, any>[] = graph['@graph'] ?? [graph];
  const org = nodes.find((n) => n['@id'] === 'https://carbonstealth.eu/#organization');
  assert.ok(org, 'няма Organization с каноничния @id');
  assert.equal(org!['@type'], 'Organization');
  assert.equal(org!.email, 'info@carbonstealth.eu');
  assert.equal(org!.vatID, 'BG208725180');
  assert.equal(org!.taxID, '208725180');
  assert.equal(org!.legalName, 'Карбон Стелт ЕДПК');
});

// Истинският 404 разчита на списъка с маршрути в seo/pages.ts. Нов маршрут в App.tsx, който не е
// там, би дал 404 на жива страница — тестът пази синхрона (вложените са под /app/* и /admin/*).
test('всеки маршрут от най-горно ниво в App.tsx се разпознава от сървъра (без 404 за жива страница)', () => {
  const app = fs.readFileSync(path.join(clientDir, 'src', 'App.tsx'), 'utf8');
  const top = [...app.matchAll(/path="(\/[^"]*)"/g)].map((m) => m[1].replace(/\/\*$/, ''));
  assert.ok(top.length >= 8, `намерени ${top.length} маршрута`);
  for (const p of top) assert.ok(matchRoute(p), `маршрутът ${p} от App.tsx дава 404 на сървъра`);
  assert.equal(matchRoute('/no-such-page-7781'), null, 'непознат адрес → 404');
});
