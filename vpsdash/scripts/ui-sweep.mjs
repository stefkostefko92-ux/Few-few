#!/usr/bin/env node
// Браузърна обиколка на ВСИЧКИ секции — гейт срещу счупен рендер.
//
// Защо съществува: `node --test` не рендва интерфейс, а `node --check` вижда само
// синтаксис. Променлива, декларирана в грешен обхват, минава и двете и чупи ЦЯЛА
// секция („broken is not defined" в „Ъпдейти" — реален случай). Единственото,
// което го хваща, е истински браузър пред истински сървър.
//
// Пуска се РЪЧНО (иска Playwright, който не е зависимост на продукта):
//   node scripts/ui-sweep.mjs
import { spawn } from 'node:child_process';
import { HUBS } from '../public/nav.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const ALL_SECTIONS = HUBS.reduce((n, h) => n + h.sections.length, 0);

const PW_PATH = process.env.CSD_PLAYWRIGHT || '/opt/node22/lib/node_modules/playwright/index.mjs';
let chromium;
try {
  ({ chromium } = await import(PW_PATH));
} catch {
  console.error('⚠ Playwright не е намерен (' + PW_PATH + ') — обиколката се пропуска.');
  process.exit(0);
}

const PORT = Number(process.env.CSD_SWEEP_PORT) || 7791;
const BASE = `http://127.0.0.1:${PORT}`;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-sweep-'));
const child = spawn(process.execPath, ['server.js'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: { ...process.env, CSD_DEV: '1', CSD_STATE_DIR: dir, CSD_PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let out = '';
child.stdout.on('data', (c) => (out += c));
const pw = await new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(new Error('сървърът не тръгна за 15 s')), 15000);
  const iv = setInterval(() => {
    const m = out.match(/парола "([^"]+)"/);
    if (m) { clearInterval(iv); clearTimeout(t); resolve(m[1]); }
  }, 200);
});

const problems = [];
const b = await chromium.launch({ executablePath: process.env.CSD_CHROMIUM || '/opt/pw-browsers/chromium' });
try {
  // И трите езика: преводът се закача в `el()`/`toast()`, значи секция, която
  // сглобява текст по друг път, се чупи САМО на превод. Български проход не го
  // вижда изобщо — там всеки низ е и ключ, и стойност.
  for (const lang of (process.env.CSD_SWEEP_LANGS || 'bg,en,it').split(',')) {
    const pg = await b.newPage({ viewport: { width: 1400, height: 900 } });
    pg.on('pageerror', (e) => problems.push(`[${lang}] JS: ` + e.message.slice(0, 120)));
    pg.on('response', (r) => { if (r.status() >= 500) problems.push(`[${lang}] ${r.status()} ${r.url().replace(/^http:\/\/[^/]+/, '')}`); });
    await pg.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
    await pg.evaluate((l) => localStorage.setItem('csd.lang', l), lang);
    await pg.reload({ waitUntil: 'domcontentloaded' });
    await pg.fill('#login-user', 'admin');
    await pg.fill('#login-pass', pw);
    await pg.click('button[type=submit]');
    await pg.waitForSelector('#hubs .hub-btn', { timeout: 15000 });
    // Липсващ файл може да върне index.html с 200 — затова се гледа типът, не статусът.
    // Ядрото (v3.0): седем места, готовият кадър е дошъл, а при WebGL2 платното е поело.
    const missingArt = [];
    pg.on('response', (r) => { if (r.url().includes('/core/') && !/^image\//.test(r.headers()['content-type'] || '')) missingArt.push(r.url().split('/').pop()); });
    await pg.waitForSelector('.core3d .pin', { timeout: 15000 });
    await pg.waitForFunction(() => document.querySelector('.core-still')?.naturalWidth > 0, null, { timeout: 10000 }).catch(() => problems.push(`[${lang}] кадърът на ядрото не дойде`));
    const got = await pg.evaluate(() => ({ gl: !!document.createElement('canvas').getContext('webgl2'), pins: document.querySelectorAll('.core3d .pin').length }));
    if (got.pins !== 7) problems.push(`[${lang}] ядрото има ${got.pins} места, а не 7`);
    if (got.gl) await pg.waitForSelector('.core3d canvas.on', { timeout: 10000 }).catch(() => problems.push(`[${lang}] сцената не тръгна при наличен WebGL2`));
    console.log(`[${lang}] ядрото: ${got.pins} места${got.gl ? '' : ' (без WebGL2)'}`);
    // Навигацията е хъб → секции (v1.19): обиколката минава през ИСТИНСКИЯ път —
    // рейла и лентата със секции — не през скрит списък. Секция, до която не се
    // стига с щракане, е находка, не подробност.
    const labels = [];
    for (const hub of await pg.locator('#hubs .hub-btn').evaluateAll((bs) => bs.map((b) => b.dataset.hub))) {
      await pg.click(`#hubs .hub-btn[data-hub="${hub}"]`, { timeout: 8000 });
      // Мишката излиза от рейла като човек: разгънатият при посочване рейл
      // покрива началото на лентата със секции.
      await pg.mouse.move(900, 400);
      await pg.waitForFunction((h) => document.getElementById('secs').dataset.hub === h, hub, { timeout: 8000 });
      for (const [id, label] of await pg.locator('#secs .sec-btn').evaluateAll((bs) => bs.map((b) => [b.dataset.id, b.textContent.trim()]))) {
        labels.push(label);
        await pg.click(`#secs .sec-btn[data-id="${id}"]`, { timeout: 8000 });
        // Чака СКЕЛЕТЪТ да си отиде, не фиксирано време: „Ъпдейти" пита apt (~2 s)
        // и при кратко чакане се мереше скелетът — а той няма текст, значи гейтът
        // щеше да вика „празен изглед" за напълно здрава секция.
        try {
          await pg.waitForFunction(() => !document.querySelector('#view .skeleton'), null, { timeout: 25000 });
        } catch {
          problems.push(`[${lang}] ${label}: не се дорендва за 25 s`);
          continue;
        }
        await pg.waitForTimeout(200);
        if (id !== 'overview') await pg.waitForSelector(`#hub-art img.on[src*="hub-${hub}-"]`, { state: 'attached', timeout: 6000 }).catch(() => problems.push(`[${lang}] ${label}: близкият план на хъба не дойде`));
        const txt = ((await pg.locator('#view').textContent()) || '').trim();
        // „Грешка: …" е как `go()` съобщава провалил се рендер — точно това търсим.
        // На чужд език префиксът е преведен, затова се търси и по двата варианта.
        if (/^(Грешка|Error|Errore):/.test(txt)) problems.push(`[${lang}] ${label}: ${txt.slice(0, 100)}`);
        // Слетите секции (v2.0) хващат грешката по части: тя стои ВЪТРЕ, а изгледът
        // започва с връзките към частите. Така изчезнал маршрут мина незабелязан.
        for (const e of await pg.locator('#view .empty').allTextContents()) {
          if (/^(Грешка|Error|Errore):/.test(e.trim())) problems.push(`[${lang}] ${label}: ${e.trim().slice(0, 100)}`);
        }
        if (!txt) problems.push(`[${lang}] ${label}: празен изглед`);
      }
    }
    if (missingArt.length) problems.push(`[${lang}] липсващи картинки: ${[...new Set(missingArt)].join(', ')}`);
    const missing = await pg.evaluate(() => [...(window.__i18nMissing || [])]);
    if (missing.length) {
      problems.push(`[${lang}] непреведени низове: ${missing.length}`);
      if (process.env.CSD_SWEEP_LIST) fs.appendFileSync(process.env.CSD_SWEEP_LIST, missing.map((m) => lang + '\t' + JSON.stringify(m)).join('\n') + '\n');
    }
    // Всяка секция трябва да е стигната с щракане през рейла и лентата.
    if (labels.length < ALL_SECTIONS) problems.push(`[${lang}] обиколени ${labels.length} от ${ALL_SECTIONS} секции — някоя не се стига от менюто`);
    console.log(`[${lang}] обиколени секции: ${labels.length}, непреведени: ${missing.length}`);
    if (lang === 'it') { // телефон, с най-дългите думи: висок кадър, лист с иконите, без хоризонтално превъртане
      await pg.setViewportSize({ width: 390, height: 844 });
      await pg.evaluate(() => { location.hash = 'overview'; location.reload(); });
      await pg.waitForFunction(() => /tall-still/.test(document.querySelector('.core-still')?.src) && document.querySelector('.core-still').naturalWidth > 0, null, { timeout: 15000 }).catch(() => problems.push('[телефон] високият кадър не дойде'));
      if (got.gl) await pg.waitForSelector('.core3d canvas.on', { timeout: 10000 }).catch(() => problems.push('[телефон] сцената не тръгна'));
      await pg.click('#dock-place');
      await pg.waitForTimeout(800);
      const ph = await pg.evaluate(() => ({ icons: [...document.querySelectorAll('.tile img.obj')].filter((i) => i.naturalWidth > 0).length, wide: document.documentElement.scrollWidth > innerWidth }));
      if (ph.icons !== 7) problems.push(`[телефон] ${ph.icons} от 7 икони на хъбове`);
      if (ph.wide) problems.push('[телефон] страницата се плъзга настрани');
      if (missingArt.length) problems.push(`[телефон] липсващи картинки: ${[...new Set(missingArt)].join(', ')}`);
      console.log(`[телефон] икони: ${ph.icons}`);
    }
    await pg.close();
  }
} finally {
  await b.close();
  child.kill('SIGTERM');
  fs.rmSync(dir, { recursive: true, force: true });
}

if (problems.length) {
  console.error('\n✘ Намерени проблеми:');
  problems.forEach((p) => console.error('  ·', p));
  process.exit(1);
}
console.log('✔ Всяка секция се рендва, нула JS грешки, нула 5xx, нула непреведени.');
