'use strict';
// Опорите SU / SD / SC срещу каталога: ходът и застъпването от страницата на всяка комбинация (стр. 20–54), както са
// отпечатани. Собственикът потвърди на 22.12.2026, че меродавен е каталогът.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const CATALOG = {
  'SU 220 160': ['45 – 155 mm', '35 mm'], 'SU 220 180': ['45 – 195 mm', '35 mm'], 'SU 220 200': ['45 – 215 mm', '35 mm'],
  'SD 150 160': ['45 – 155 mm', '35 mm'], 'SD 150 180': ['45 – 195 mm', '35 mm'], 'SD 150 200': ['45 – 215 mm', '35 mm'],
  'SD 220 160': ['50 – 155 mm', '35 mm'], 'SD 220 180': ['45 – 195 mm', '35 mm'], 'SD 220 200': ['45 – 215 mm', '35 mm'],
  'SC 50 200': ['45 – 210 mm', '18 mm'], 'SC 60 200': ['45 – 213 mm', '28 mm'], 'SC 80 200': ['45 – 215 mm', '50 mm'],
  'SC 90 200': ['45 – 215 mm', '50 mm'], 'SC 50 220': ['45 – 235 mm', '18 mm'], 'SC 60 220': ['45 – 235 mm', '28 mm'],
  'SC 80 220': ['45 – 255 mm', '50 mm'], 'SC 90 220': ['45 – 235 mm', '50 mm'],
};

test('ходът и застъпването на 17-те комбинации са тези от каталога', async () => {
  const { guideConfigs } = await import('../site/data/products.mjs');
  const site = Object.fromEntries(Object.values(guideConfigs).flat().map((c) => [c.sup.code, [c.corsa, c.aletta]]));
  assert.deepEqual(site, CATALOG);
});

test('най-големият ход в текстовете е този от данните', () => {
  for (const file of ['index.html', 'prodotti.html', 'supporti-guide-contrappeso.html', 'en/index.html', 'en/products.html',
    'en/counterweight-guide-rail-supports.html', 'bg/index.html', 'bg/produkti.html', 'bg/opori-vodachi-protivotezhest.html', 'llms.txt']) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
    assert.match(text, /\b255 mm/, file);
    assert.doesNotMatch(text, /(fino a|up to|до|da 45 a|from 45 to|от 45 до) 235 mm/, file);
  }
});
