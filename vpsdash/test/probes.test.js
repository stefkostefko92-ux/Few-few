// Остарели проби и Discord адрес в общия webhook (v1.23.4).
//
// Инцидент 26.12.2026: шест критични аларми за три ЖИВИ сайта и нито едно
// известие. Критерии за приемане:
//  П1. Стар адрес по подразбиране, ЗАМРАЗЕН в записания конфиг („Следи този
//      домейн" записва целия списък), се сменя при зареждане — смяната само в
//      DEFAULTS не стига до машина с вече записан списък.
//  П2. Съвпадението е ТОЧНО (име + адрес): ръчно сложен адрес не се пипа.
//  П3. Зареждането не пише по диска.
//  П4. „Следи този домейн" за нода на Minecraft пита /healthz: Wings отговаря
//      401 на „/" винаги, значи пробата беше вечна критична аларма.
//  П5. Адрес на Discord в общия webhook: отказ с ясна следваща стъпка, без
//      жетона в грешката; вече записан такъв адрес не се чука, а алармата
//      казва какво да се направи.
//  П6. Смяна на порт на продукт, следен по публичен адрес, се отказва: портът
//      там е 443 — общ за всички сайтове.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, DEFAULTS } from '../src/config.js';
import { healthCheckFor } from '../src/coverage.js';
import { sanitizeNotify } from '../src/routes.js';
import { notify } from '../src/notify.js';
import { isDiscordUrl } from '../src/discord.js';
import { plan } from '../src/portchange.js';
import { AlertEngine } from '../src/alerts.js';

const HOOK = ['https://discord.com/api/webhooks', '112233445566778899', 'izmislen_jeton_za_testa_0123456789_ABCDEFGHIJKL'].join('/');
const withConfig = (extra) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-probes-'));
  const p = path.join(dir, 'config.json');
  fs.writeFileSync(p, JSON.stringify({ passwordHash: 'x', sessionSecret: 'a'.repeat(64), paths: { stateDir: dir }, ...extra }));
  return p;
};

test('П1/П3: замразените стари адреси се сменят при зареждане, без запис по диска', () => {
  const p = withConfig({ healthChecks: [
    { name: 'zabobovdol', url: 'http://127.0.0.1:80/' },
    { name: 'medqr', url: 'http://127.0.0.1:3000/healthz' },
    { name: 'vizitka', url: 'http://127.0.0.1:3100/', unit: 'vizitka.service' },
    { name: 'node-mc.carbonstealth.eu', url: 'https://node-mc.carbonstealth.eu/', expectStatus: 200 },
  ] });
  const before = fs.readFileSync(p, 'utf8');
  assert.deepEqual(loadConfig({ configPath: p }).healthChecks, [
    { name: 'zabobovdol', url: 'https://zabobovdol.carbonstealth.eu/api/health' },
    { name: 'medqr', url: 'http://127.0.0.1:3000/healthz' },
    { name: 'vizitka', url: 'https://vizitka-bg.com/healthz', unit: 'vizitka.service' },
    { name: 'node-mc.carbonstealth.eu', url: 'https://node-mc.carbonstealth.eu/healthz', expectStatus: 200 },
  ]);
  assert.equal(fs.readFileSync(p, 'utf8'), before);
});

test('П2: ръчно сложен адрес не се пипа; повреден списък не сваля панела', () => {
  const mine = [
    { name: 'zabobovdol', url: 'http://127.0.0.1:8081/api/health' },
    { name: 'друг', url: 'http://127.0.0.1:3100/' },
  ];
  assert.deepEqual(loadConfig({ configPath: withConfig({ healthChecks: mine }) }).healthChecks, mine);
  assert.doesNotThrow(() => loadConfig({ configPath: withConfig({ healthChecks: null }) }));
  assert.doesNotThrow(() => loadConfig({ configPath: withConfig({ healthChecks: [null, 'x'] }) }));
});

test('П1: и списъкът по подразбиране е без старите адреси', () => {
  const urls = DEFAULTS.healthChecks.map((h) => h.url);
  assert.ok(!urls.includes('http://127.0.0.1:80/') && !urls.includes('http://127.0.0.1:3100/'), urls.join(' '));
});

test('П4: „Следи този домейн“ пита /healthz за нода, „/“ за останалите', () => {
  assert.equal(healthCheckFor('node-mc.carbonstealth.eu').url, 'https://node-mc.carbonstealth.eu/healthz');
  assert.equal(healthCheckFor('medqr.carbonstealth.eu').url, 'https://medqr.carbonstealth.eu/');
});

test('П5: адрес на Discord в общия webhook се отказва, без жетона в грешката', () => {
  for (const u of [HOOK, `${HOOK}/slack`, `${HOOK}?wait=true`, HOOK.replace('discord.com', 'ptb.discordapp.com')]) {
    assert.equal(isDiscordUrl(u), true, u);
    assert.throws(() => sanitizeNotify({ webhook: { url: u } }), (e) => e.status === 400 && /карта „Discord“/.test(e.message) && !e.message.includes('izmislen'));
  }
  for (const u of ['https://hooks.example/x', 'https://discord.com.evil.example/api/webhooks/1/x', 'https://example.com/?u=discord.com', '', null]) {
    assert.equal(isDiscordUrl(u), false, String(u));
  }
  assert.deepEqual(sanitizeNotify({ webhook: { url: 'https://hooks.example/x' } }), { webhook: { url: 'https://hooks.example/x' } });
  assert.deepEqual(sanitizeNotify({ webhook: { url: '' } }), { webhook: { url: '' } }, 'изчистването трябва да минава');
});

test('П5: вече записан адрес на Discord не се чука и е ПРОВАЛ, не успех', async () => {
  const r = await notify({ notify: { webhook: { url: HOOK } } }, { key: 'x', severity: 'critical', title: 't', body: 'b' });
  const w = r.find((x) => x.channel === 'webhook');
  assert.equal(w.ok, false);
  assert.equal(w.status, undefined, 'заявката е тръгнала навън');
  assert.ok(!JSON.stringify(r).includes('izmislen'));
});

test('П5: алармата „не стигат до никого“ казва какво да се направи', () => {
  const stateDir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-probes-'));
  const a = new AlertEngine({ cfg: { paths: { stateDir }, alerts: {}, notify: { webhook: { url: HOOK } } } });
  a.notifyHealth = { ts: Date.now(), attempted: 1, delivered: 0, failures: ['webhook:400'] };
  const down = () => a.notifyChecks().find((x) => x.key === 'notify:down').body;
  const body = down();
  assert.match(body, /карта „Discord“/);
  assert.ok(!body.includes('izmislen'));
  a.cfg.notify.webhook.url = 'https://hooks.example/x';
  assert.match(down(), /webhook:400/);
});

test('П6: смяна на порт по публичен адрес се отказва', () => {
  const cfg = { paths: {}, healthChecks: [{ name: 'vizitka', url: 'https://vizitka-bg.com/healthz' }] };
  assert.throws(() => plan(cfg, { product: 'vizitka', newPort: 3200 }), (e) => e.status === 400 && /публичния адрес/.test(e.message));
});

test('dev режимът не чука живите сайтове — само проби към самата машина', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-probes-'));
  const old = process.env.CSD_STATE_DIR;
  process.env.CSD_STATE_DIR = dir;
  try {
    const { healthChecks } = loadConfig({ configPath: path.join(dir, 'няма.json') });
    assert.ok(healthChecks.length > 3);
    assert.deepEqual(healthChecks.filter((h) => !h.url.startsWith('http://127.0.0.1')), []);
  } finally {
    if (old === undefined) delete process.env.CSD_STATE_DIR; else process.env.CSD_STATE_DIR = old;
  }
});
