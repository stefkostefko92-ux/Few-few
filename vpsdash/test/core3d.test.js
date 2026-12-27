// „Ядрото" (v3.0): един облик вместо три. Рендерът е от Blender (art/scene.py),
// светлините се събират и боядисват наживо (public/core3d.js).
//
// Заявка на собственика (27.12.2026): махни трите облика, преобрази панела с наученото
// за Blender, запази цветовата гама. Критерии за приемане:
//  М1. „Топокарта", „Реактор" и „Нощен град" ги няма: файлове, превключвател, речник, памет в браузъра.
//  М2. Палитрата е същата, стойност по стойност; цветовете на сцената са от нея.
//  М3. Всеки хъб има място в двата кадъра; етикетите не излизат и не се застъпват — BG/EN/IT, и на 320px.
//  М4. „Не знам" не свети като норма: без отговор от алармите местата са угаснали, а не ментови;
//      непознато число не е нула.
//  М5. Показателите са истински: светналите диоди на пръстена отговарят на числото; прагът ги оцветява.
//  М6. Всички картинки са на диска, тежестта за телефон и екран е с таван.
//  М7. Без WebGL2 → готов кадър, не празно място; намалено движение → един кадър.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { VIEWS } from '../public/core3d-data.js';
import { TINT, viewFor, frameOf, placePins, lightsOf, ledsOf, gaugesOf, hudFits, HUD_W } from '../public/core3d.js';
import { HUBS } from '../public/nav.js';
import { ENTRIES } from '../public/i18n-dict.js';

const PUB = path.resolve(import.meta.dirname, '..', 'public');
const read = (f) => fs.readFileSync(path.join(PUB, f), 'utf8');

test('М1: старите облици ги няма никъде', () => {
  for (const f of ['topo.js', 'looks.js', 'scene.js', 'scene-reactor.js', 'scene-city.js']) assert.ok(!fs.existsSync(path.join(PUB, f)), f);
  for (const f of ['app.js', 'style.css', 'index.html', 'sw.js', 'i18n-dict.js']) {
    const s = read(f);
    for (const bad of [/Топокарта/, /Реактор/, /Нощен град/, /data-look/, /lookCard/, /\/(topo|looks|scene)[\w-]*\.js/]) assert.doesNotMatch(s, bad, `${f}: ${bad}`);
  }
  assert.match(read('app.js'), /removeItem\('csd\.look'\)/, 'старият избор се чисти от браузъра');
});

test('М2: цветовата гама е непокътната', () => {
  const css = read('style.css');
  const want = { bg: '#06110d', 'bg-2': '#091813', panel: '#0c1d17', 'panel-2': '#132a22', line: '#1f3d32', txt: '#e2f5ec', 'txt-dim': '#95b9a8', accent: '#4fe3a6', 'accent-2': '#9ff0cb', ok: '#4fe3a6', warn: '#ffbf40', danger: '#ff5c6e', screen: '#030b08' };
  for (const [k, v] of Object.entries(want)) assert.match(css, new RegExp(`--${k}: ${v};`), k);
  const lin = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  for (const k of ['ok', 'warn', 'danger']) lin(want[k]).forEach((v, i) => assert.ok(Math.abs(v - TINT[k][i]) < 0.01, `${k}[${i}]`));
});

const TR = new Map(ENTRIES.map(([bg, en, it]) => [bg, { bg, en, it }]));
const widthOf = (label) => Math.ceil(label.length * 7.2) + 44 + 18; // песимистично: с число „12"
for (const lang of ['bg', 'en', 'it']) {
  test(`М3: местата са вътре и без застъпване (${lang})`, () => {
    for (const [W, H] of [[320, 373], [390, 455], [700, 340], [1036, 423], [1376, 423], [1376, 540], [1800, 540]]) {
      const f = frameOf(W, H);
      const w = Object.fromEntries(HUBS.map((h) => [h.id, widthOf(TR.get(h.label)[lang])]));
      const p = placePins(w, f, W, H);
      const ids = HUBS.map((h) => h.id);
      assert.deepEqual(Object.keys(p).sort(), [...ids].sort());
      for (const a of ids) {
        assert.ok(p[a].x - w[a] / 2 >= 0 && p[a].x + w[a] / 2 <= W, `${a} излиза настрани при ${W}`);
        assert.ok(p[a].y >= 0 && p[a].y + 34 <= H, `${a} излиза по височина при ${W}×${H}`);
        // Показанията (вляво) и състоянието (вдясно) не лягат върху етикет.
        if (hudFits(p.pulse.x - w.pulse / 2)) assert.ok(p[a].x - w[a] / 2 >= HUD_W || p[a].y > 210, `показанията закриват ${a} при ${W}`);
        if (W > 1036) assert.ok(p[a].x + w[a] / 2 <= W - 24 - 190 || p[a].y > 78, `състоянието закрива ${a} при ${W}×${H}`);
        for (const b of ids) if (a < b) assert.ok(Math.abs(p[a].y - p[b].y) >= 34 || Math.abs(p[a].x - p[b].x) >= (w[a] + w[b]) / 2, `${a} и ${b} се застъпват при ${W}×${H}`);
      }
    }
  });
}

test('М3: тесен екран → висок кадър, широк → широк', () => {
  assert.equal(viewFor(358), 'tall');
  assert.equal(viewFor(1240), 'wide');
});

test('М4: без отговор от алармите нищо не свети като норма', () => {
  const calm = lightsOf(Object.fromEntries(HUBS.map((h) => [h.id, { sev: null, n: 0 }])));
  const blind = lightsOf(null);
  assert.deepEqual(calm.data.tint, TINT.ok);
  assert.notDeepEqual(blind.data.tint, TINT.ok);
  assert.ok(blind.data.gain < calm.data.gain * 0.5);
  assert.deepEqual(lightsOf({ data: { sev: 'danger', n: 1 } }).data.tint, TINT.danger);
  assert.ok(lightsOf({ data: { sev: 'danger', n: 1 } }).data.gain > calm.data.gain, 'тревогата свети по-силно');
  assert.deepEqual(gaugesOf(null), { cpu: null, mem: null, disk: null, net: null });
  assert.deepEqual(gaugesOf({ cpuPct: null, mem: {}, disks: [], net: {} }), { cpu: null, mem: null, disk: null, net: null });
});

test('М5: диодите отговарят на числото, прагът ги оцветява', () => {
  const g = gaugesOf({ cpuPct: 25, mem: { used: 12, total: 16 }, disks: [{ usePercent: 40 }, { usePercent: 96 }], net: { rxBps: 1000, txBps: 24 } });
  assert.deepEqual([g.cpu, g.mem, g.disk], [0.25, 0.75, 0.96]);
  assert.deepEqual(ledsOf(0.25), { v: 0.25, tint: TINT.ok });
  assert.equal(ledsOf(0.9).tint, TINT.warn);
  assert.equal(ledsOf(0.96).tint, TINT.danger);
  assert.deepEqual(ledsOf(null), { v: 0, tint: TINT.ok });
  assert.ok(ledsOf(0.001).v >= 1 / 72, 'малко, но не нула: един диод');
});

test('М6: картинките са на диска и тежестта има таван', () => {
  const kb = (n) => fs.statSync(path.join(PUB, 'core', n)).size / 1024;
  for (const v of ['wide', 'tall']) {
    assert.ok(VIEWS[v].w > 900 && VIEWS[v].h > 800);
    const sum = ['key', 'light', 'fx', 'depth'].reduce((s, k) => s + kb(`${v}-${k}.webp`), 0);
    assert.ok(sum < (v === 'tall' ? 600 : 1000), `${v}: ${Math.round(sum)} KB`);
    assert.ok(kb(`${v}-still.webp`) < 160);
  }
  for (const h of HUBS) {
    for (const s of ['ok', 'warn', 'danger']) assert.ok(kb(`hub-${h.id}-${s}.webp`) < 80, h.id);
    assert.ok(kb(`icon-${h.id}.webp`) < 30, h.id);
  }
});

test('М7: резервен кадър и намалено движение са в кода', () => {
  const s = read('core3d.js');
  assert.match(s, /-still\.webp/);
  assert.match(s, /webglcontextlost/);
  assert.match(s, /prefers-reduced-motion: reduce/);
});

// Регресия от v2.0.0: при чистенето изчезна цялото правило на лентата със секции и на
// телефон тя не се плъзгаше. Обиколката не го видя: секциите пак се щракат.
test('лентата със секции е един плъзгащ се ред', () => {
  const rule = /\n\.secbar \{([^}]*)\}/.exec(read('style.css'))?.[1] || '';
  for (const bad of [/display: flex/, /overflow-x: auto/, /position: relative/]) assert.match(rule, bad);
});

// Находки от прегледа (Кодаджията, 27.12.2026).
test('след деплой новата страница не взема стар код от кеша', async () => {
  const v = JSON.parse(fs.readFileSync(path.join(PUB, '..', 'package.json'), 'utf8')).version;
  const html = read('index.html');
  for (const f of ['app.js', 'style.css']) assert.ok(html.includes(`/${f}?v=${v}"`), `${f} без версия ${v}`);
  const { serveStatic } = await import('../src/httpd.js');
  const http = await import('node:http');
  const h = serveStatic(PUB);
  const srv = http.createServer((q, r) => h(q, r, new URL(q.url, 'http://x').pathname) || r.writeHead(404).end()).listen(0, '127.0.0.1');
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    const a = await fetch(`${base}/app.js`);
    await a.arrayBuffer();
    assert.equal(a.headers.get('cache-control'), 'no-cache');
    assert.equal((await fetch(`${base}/app.js`, { headers: { 'if-none-match': a.headers.get('etag') } })).status, 304);
    const w = await fetch(`${base}/core/wide-still.webp`);
    await w.arrayBuffer();
    assert.equal(w.headers.get('content-type'), 'image/webp');
  } finally { srv.close(); }
});

test('закъснял Обзор не пипа живата сцена; слоеве от друг кадър не се рисуват', () => {
  const app = read('app.js');
  const f = app.slice(app.indexOf('async function renderOverview()'));
  assert.ok(f.indexOf('if (!view.isConnected) return;') > 0 && f.indexOf('if (!view.isConnected) return;') < f.indexOf('state.core?.destroy()'));
  assert.match(read('core3d.js'), /viewFor\(W\) !== texView/);
  assert.match(read('core3d.js'), /classList\.toggle\('blind', !states\)/, 'готовият кадър е ментов и трябва да угасне при „не знам“');
});
