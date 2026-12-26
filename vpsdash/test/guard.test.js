// Интеграционни тестове на пазача в routes.js — guard()/csrfOk()/sudo гейта, през
// истински HTTP. csrfOk() имаше тест само за липсващ x-csd маркер, никога за
// разминат Origin; needsSudo()/SudoGrants бяха тествани поотделно, никога закачени
// в реалната верига на guard(). Мутациите (Origin проверката, изключване на sudo
// клона) оцеляха при пълния пакет — затова този файл съществува.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashPassword } from '../src/auth.js';

const PORT = 7789;
const BASE = `http://127.0.0.1:${PORT}`;
const PASSWORD = 'парола-guard-тест';
let child;
let dir;
let cookie = '';

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-guard-'));
  const cfgPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      host: '127.0.0.1',
      port: PORT,
      nodeName: 'GuardTest',
      adminUser: 'admin',
      passwordHash: hashPassword(PASSWORD),
      sessionSecret: 's'.repeat(64),
      paths: { stateDir: path.join(dir, 'state'), archiveDir: dir, releasesDir: path.join(dir, 'rel'), currentLink: path.join(dir, 'cur') },
      healthChecks: [],
      alerts: { enabled: false },
    })
  );
  child = spawn(process.execPath, ['server.js'], {
    cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, CSD_CONFIG: cfgPath },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stderr = '';
  child.stderr.on('data', (c) => (stderr += c));
  for (let i = 0; i < 60; i++) {
    if (child.exitCode !== null) throw new Error(`сървърът умря при старт:\n${stderr}`);
    try {
      await fetch(BASE + '/api/ping');
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }
  const res = await fetch(BASE + '/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-csd': '1' },
    body: JSON.stringify({ user: 'admin', password: PASSWORD }),
  });
  assert.equal(res.status, 200, 'входът трябва да мине');
  cookie = res.headers.getSetCookie()[0].split(';')[0];
});

after(() => {
  child?.kill('SIGTERM');
  try {
    fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ок */
  }
});

// ── CSRF: Origin трябва да пасва на Host, не само да присъства заглавката ──────
test('CSRF: чужд Origin с валиден x-csd маркер пак е 403', async () => {
  const res = await fetch(BASE + '/api/sessions/revoke-all', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      'x-csd': '1',
      origin: 'https://evil.example',
    },
    body: '{}',
  });
  assert.equal(res.status, 403, 'разминат Origin трябва да се отхвърли дори с x-csd:1');
});

test('CSRF: съвпадащ Origin с x-csd маркер минава отвъд CSRF проверката', async () => {
  const res = await fetch(BASE + '/api/alerts/settings', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie,
      'x-csd': '1',
      origin: BASE,
    },
    body: JSON.stringify({ alerts: { enabled: true } }),
  });
  assert.equal(res.status, 200, 'легитимна заявка не бива да пада на CSRF проверката');
});

// ── Sudo: реагиране в реалната верига на guard(), не само needsSudo() изолирано ─
test('SUDO_ALWAYS: четенето на произволен файл иска повторно потвърждаване', async () => {
  const tmp = path.join(dir, 'таен.txt');
  fs.writeFileSync(tmp, 'нищо особено\n');

  const before1 = await fetch(BASE + '/api/files/read?path=' + encodeURIComponent(tmp), { headers: { cookie } });
  assert.equal(before1.status, 428, 'без sudo потвърждение четенето на файл трябва да е блокирано');

  const sudoRes = await fetch(BASE + '/api/sudo', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie, 'x-csd': '1' },
    body: JSON.stringify({ password: PASSWORD }),
  });
  assert.equal(sudoRes.status, 200, 'вярната парола трябва да отключи sudo прозореца');

  const after1 = await fetch(BASE + '/api/files/read?path=' + encodeURIComponent(tmp), { headers: { cookie } });
  assert.equal(after1.status, 200, 'след потвърждение четенето трябва да мине');
  const body = await after1.json();
  assert.match(body.content, /нищо особено/);

  // Разлогваме sudo прозореца, за да не изтича към другите тестове в процеса.
  await fetch(BASE + '/api/sudo/revoke', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie, 'x-csd': '1' },
    body: '{}',
  });
});
