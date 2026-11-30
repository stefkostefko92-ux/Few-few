#!/usr/bin/env node
/* Пререндер на началната (SPA) за търсачки и AI машини без JavaScript.
 *
 * Защо: без JS началната беше 213 знака текст (tools/seo/live-check.mjs) — Bing отчасти и GPTBot,
 * ClaudeBot, PerplexityBot изцяло не изпълняват JavaScript и виждаха празна обвивка. Тук рендерираме
 * същото приложение (dist/) в истински Chromium и записваме готовия DOM в <div id="root"> на
 * dist/index.html като семантичен HTML (текст, заглавия, връзки, снимки, микроданните на FAQ — без inline
 * стилове, SVG и canvas), в <div id="cs-prerender">. С JavaScript той е display:none (index.html: класът
 * cs-js) — посетителят вижда героя от #cs-boot и после приложението, LCP не се бави; src/main.jsx заменя
 * #root изцяло. Без JavaScript го чете ботът, а човек вижда четим вариант (noscript стилове в index.html).
 * Съдържанието е същото като на приложението (не е cloaking).
 *
 * Пуска се от cs-revolution/ СЛЕД `npx vite build`:  node scripts/prerender-home.cjs
 * Идемпотентно: заменя предишния пререндер. Playwright/Chromium — от средата (не е зависимост на сайта).
 * Снимката е на италиански (езикът по подразбиране на „/“); /en/ и /bg/ са статични страници.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const DIST = path.resolve(__dirname, '..', 'dist');
const INDEX = path.join(DIST, 'index.html');
const START = '<div id="root">';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.txt': 'text/plain' };

// празен #root в шаблона (пререндерът се пише наново от чистия файл, който vite остави)
function cleanTemplate(html) {
  const a = html.indexOf(START);
  if (a < 0) throw new Error('няма <div id="root"> в dist/index.html');
  const b = html.indexOf('<!--/cs-prerender-->', a);
  if (b < 0) return html;                       // още не е пререндериран
  return html.slice(0, a + START.length) + html.slice(b + '<!--/cs-prerender-->'.length);
}

function serve(template) {
  return http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0]);
    if (u === '/' || u === '/index.html') { res.writeHead(200, { 'content-type': MIME['.html'] }); return res.end(template); }
    const f = path.join(DIST, u);
    if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(res);
  });
}

(async () => {
  const template = cleanTemplate(fs.readFileSync(INDEX, 'utf8'));
  const srv = serve(template);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + srv.address().port;
  const browser = await chromium.launch();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: 'reduce', locale: 'it-IT' });
    // само собствените файлове; реклами, шрифтове отвън и /api/ не участват в снимката
    await ctx.route((u) => !u.href.startsWith(origin) || u.pathname.startsWith('/api/'), (r) => r.fulfill({ status: 204, body: '' }));
    // италиански, без банера за бисквитки (той зависи от избора на посетителя и React го добавя сам)
    await ctx.addInitScript(() => { try { localStorage.setItem('cs_lang', 'it'); localStorage.setItem('cs_cookie', 'rejected'); } catch (e) {} });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.goto(origin + '/', { waitUntil: 'networkidle' });
    await page.waitForSelector('#main #faq', { timeout: 20000 });
    // превърти докрай, за да се изрисуват всички секции, после пак горе
    const h = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < h; y += 700) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(40); }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(400);
    if (errors.length) throw new Error('JS грешки при рендера: ' + errors.join(' | '));
    const snap = await page.evaluate(() => {
      // кои inline елементи са блокове в истинския изглед — в снимката стават <div>, за да не се слепват думите
      document.querySelectorAll('#root span,#root b,#root i,#root small,#root strong,#root em').forEach((el) => {
        const d = getComputedStyle(el).display;
        if (d === 'block' || d === 'flex' || d === 'grid' || d === 'list-item' || d === 'table') el.setAttribute('data-cs-blk', '');
      });
      const root = document.getElementById('root').cloneNode(true);
      document.querySelectorAll('[data-cs-blk]').forEach((el) => el.removeAttribute('data-cs-blk'));
      root.querySelectorAll('[data-cs-blk]').forEach((el) => {
        const d = document.createElement('div');
        for (const a of el.attributes) if (a.name !== 'data-cs-blk') d.setAttribute(a.name, a.value);
        while (el.firstChild) d.appendChild(el.firstChild);
        el.replaceWith(d);
      });
      // секциите се показват при превъртане — в статичния HTML са видими от началото; React ги поема после
      root.querySelectorAll('.cs-prep,.cs-seen').forEach((el) => { el.classList.remove('cs-prep', 'cs-seen'); });
      root.querySelectorAll('.cs-scan').forEach((el) => el.classList.add('in'));
      root.querySelectorAll('[class=""]').forEach((el) => el.removeAttribute('class'));
      // само смисълът: стиловете, декорациите и платната ги рисува приложението
      root.querySelectorAll('style,script,svg,canvas,noscript,iframe,template').forEach((el) => el.remove());
      // само интерактивни части без смисъл без JS: менюто за телефон, езиците, бутонът, курсорът, индикаторите
      root.querySelectorAll('#cs-mobile-menu,.cs-hamburger,.cs-nav-lang,.cs-caliper,.cs-led,.cs-spy,.cs-cookie').forEach((el) => el.remove());
      root.querySelectorAll('[aria-hidden="true"]').forEach((el) => { if (!el.querySelector('a,h1,h2,h3,p')) el.remove(); });
      root.querySelectorAll('*').forEach((el) => {
        for (const a of [...el.attributes]) if (a.name === 'style' || a.name.startsWith('on') || a.name === 'tabindex' || a.name === 'data-spy') el.removeAttribute(a.name);
      });
      root.querySelectorAll('img').forEach((im) => { im.setAttribute('loading', 'lazy'); im.removeAttribute('fetchpriority'); });
      root.querySelectorAll('div,span').forEach((el) => { if (!el.textContent.trim() && !el.querySelector('img')) el.remove(); });
      // текстът на страницата — за проверката по-долу
      const txt = (root.querySelector('#main') || root).textContent.replace(/\s+/g, ' ').trim();
      return { html: root.innerHTML, chars: txt.length, h1: (root.querySelector('h1') || {}).textContent || '', sections: [...root.querySelectorAll('#main > section')].map((s) => s.id) };
    });
    if (snap.chars < 8000) throw new Error('пререндерът е твърде кратък: ' + snap.chars + ' знака');
    if (!/Software su misura/.test(snap.h1)) throw new Error('неочакван H1: ' + snap.h1);
    if (snap.html.includes('</script>')) throw new Error('в снимката има <script> — не трябва');
    const out = template.replace(START, START + '<!--cs-prerender--><div id="cs-prerender">' + snap.html + '</div><!--/cs-prerender-->');
    fs.writeFileSync(INDEX, out);
    console.log('пререндер: ' + snap.chars + ' знака текст · ' + snap.sections.length + ' секции (' + snap.sections.join(', ') + ') · index.html ' +
      (Buffer.byteLength(out) / 1024).toFixed(0) + ' KB');
  } finally {
    await browser.close();
    srv.close();
  }
})().catch((e) => { console.error('✗ ' + e.message); process.exit(1); });
