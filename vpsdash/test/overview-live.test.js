// Живите плочки на Обзор (v1.20.1): ВСЯКО число на плочката идва от живия поток,
// не само голямото. Регресия: подредът („839 MB / 16 GB", load, качване, дялове)
// се рисуваше веднъж при отваряне и после стоеше, а процентът на паметта е
// закръглен до цяло — при 16 GB мърда с 1 на ~160 MB. Собственикът: „паметта не
// се обновява на живо". Проверката е по кода, защото рендерът е в браузъра —
// същият подход като в nav.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const app = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'app.js'), 'utf8');

function liveHandler() {
  const start = app.indexOf('startMetrics((snap) => {');
  assert.ok(start > 0, 'Обзорът няма жив поток');
  let depth = 0;
  for (let i = app.indexOf('{', start); i < app.length; i++) {
    if (app[i] === '{') depth++;
    else if (app[i] === '}' && --depth === 0) return app.slice(start, i);
  }
  throw new Error('незатворен обработчик');
}

test('всяка плочка на Обзор обновява на живо И числото, И подреда си', () => {
  const keys = [...app.matchAll(/metricCard\('[^']+', '([\w-]+)'/g)].map((m) => m[1]);
  assert.deepEqual(keys.sort(), ['cpu', 'disk', 'mem', 'rx']);
  const live = liveHandler();
  for (const k of keys) {
    assert.match(live, new RegExp(`['\`]mc-${k}['\`]`), `голямото число на „${k}" не се обновява на живо`);
  }
  // Подредът минава през ЕДНА функция и при първото рисуване, и на живо — иначе
  // двата пътя се разминават (точно така подредът остана замръзнал).
  assert.match(app, /function metricSubs\(/, 'няма обща функция за подредовете');
  assert.match(live, /metricSubs\(snap/, 'живият поток не обновява подредовете');
  assert.match(app, /const subs = metricSubs\(m, /, 'първото рисуване не минава през metricSubs');
  assert.match(app, /metricCard\('Памет', 'mem', [^\n]*\bsubs\.mem\)/, 'плочката на паметта не ползва metricSubs');
});

test('Показанията на ядрото носят заетата памет в байтове, не само закръглен процент', () => {
  const core = fs.readFileSync(path.resolve(import.meta.dirname, '..', 'public', 'core3d.js'), 'utf8');
  assert.match(core, /fmtBytes\(snap\?\.mem\?\.used/, 'само цял процент — при 16 GB изглежда замръзнал');
  assert.match(liveHandler(), /core\.update\(\{ snap \}\)/, 'живият поток не стига до ядрото');
});
