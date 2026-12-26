// Махнатото остава махнато (v2.0.0).
//
// Собственикът: „Махни десктопа", плюс връзката с втори сървър и „Еднократна
// команда". Критерии за приемане:
//  М1. Няма маршрут, секция или модул от махнатите функции.
//  М2. Стар конфиг с тях зарежда панела, а тайните им (peerToken) не остават.
//  М3. Старите адреси на слетите секции водят там, където е съдържанието.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadConfig, saveConfig, DEFAULTS } from '../src/config.js';
import { HUBS, MOVED, hubOf } from '../public/nav.js';

const ROOT = path.resolve(import.meta.dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('М1: маршрутите и модулите ги няма', () => {
  const routes = read('src/routes.js') + read('server.js');
  for (const p of ['/api/nodes', '/api/desktop', '/desktop/', '/api/terminal', '/api/settings/peer', '/api/audit/mirror', '/api/audit/ship', '/api/backups/offsite', "'upgrade'", 'peerToken']) {
    assert.ok(!routes.includes(p), p);
  }
  for (const f of ['desktop.js', 'nodes.js', 'audit-ship.js']) assert.ok(!fs.existsSync(path.join(ROOT, 'src', f)), f);
  const app = read('public/app.js');
  for (const w of ['renderDesktop', 'renderTerminal(', 'apiBase', 'state.node', '/terminal/run']) assert.ok(!app.includes(w), w);
  assert.equal(HUBS.flatMap((h) => h.sections).length, 34);
});

test('М2: стар конфиг се зарежда, а ключовете на махнатото изчезват и от диска', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-removed-'));
  const p = path.join(dir, 'config.json');
  const old = { passwordHash: 'x', sessionSecret: 'a'.repeat(64), paths: { stateDir: dir }, peers: [{ id: 'vps1', url: 'https://x.example', token: 't'.repeat(48) }], peerToken: 'p'.repeat(48), peerScope: 'full', auditShip: { enabled: true }, desktop: { port: 3011 }, backups: { panelKey: 'k', offsite: { enabled: true } } };
  fs.writeFileSync(p, JSON.stringify(old));
  const cfg = loadConfig({ configPath: p });
  for (const k of ['peers', 'peerToken', 'peerScope', 'auditShip', 'desktop']) assert.equal(cfg[k], undefined, k);
  assert.equal(cfg.backups.offsite, undefined);
  assert.equal(cfg.backups.panelKey, 'k', 'останалото е непокътнато');
  saveConfig(cfg, { idleMinutes: 20 }, { configPath: p });
  const disk = fs.readFileSync(p, 'utf8');
  assert.ok(!/peer|tttt|pppp/.test(disk), 'жетонът не остава на диска');
  const bak = fs.readFileSync(p + '.bak', 'utf8');
  assert.ok(!/peer|tttt|pppp/.test(bak), 'и в копието — още от първия запис');
  assert.equal(JSON.parse(bak).passwordHash, 'x', 'копието още може да вдигне панела');
  assert.ok(!/peer/i.test(read('deploy/install.sh')), 'инсталаторът не го предлага');
  assert.ok(!('peers' in DEFAULTS) && !('desktop' in DEFAULTS));
});

test('М3: старият адрес води до живата секция', () => {
  const live = new Set(HUBS.flatMap((h) => h.sections));
  for (const [from, to] of Object.entries(MOVED)) {
    assert.ok(!live.has(from), `${from} още е отделна секция`);
    assert.ok(live.has(to), `${from} → ${to}`);
  }
  assert.equal(MOVED.firewall, 'network');
  assert.equal(hubOf('network'), 'defense');
  // Discord картите и алармите сочат секции по име.
  for (const m of read('src/discord.js').matchAll(/: '([a-z]+)'/g)) {
    if (['settings', 'alerts'].includes(m[1]) || live.has(m[1])) continue;
    assert.ok(!Object.hasOwn(MOVED, m[1]), `връзка към слята секция: ${m[1]}`);
  }
});
