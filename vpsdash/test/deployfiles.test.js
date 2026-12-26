// Деплой файловете — единствената част от продукта, която НИКОЙ тест не е
// гледал, а тя е и единствената, при която грешката се вижда чак на бойния
// сървър.
//
// Поводът за този файл е конкретен: сложих `StartLimitIntervalSec` в секция
// `[Service]`. `node --check` не вижда unit файлове, 199 теста минаха зелени, а
// systemd просто ГО ИГНОРИРА — мълчаливо, с ред в журнала, който никой не чете.
// Тоест защитата от рестарт-цикъл я нямаше, а файлът изглеждаше сякаш я има.
// `systemd-analyze verify` го хвана за секунда; тези тестове го правят
// невъзможно да се върне, включително на машина без systemd.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Разбива unit файл на секции → { '[Unit]': ['Key=…', …], … }
function sections(text) {
  const out = {};
  let cur = null;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      cur = line;
      out[cur] = [];
    } else if (cur) {
      out[cur].push(line);
    }
  }
  return out;
}
const keysOf = (lines) => lines.map((l) => l.split('=')[0]);

// Ключове, които systemd приема САМО в [Unit]. Сложени в [Service] той ги
// пропуска мълчаливо — най-подлият вид „конфигурация, която не работи".
const UNIT_ONLY = ['StartLimitIntervalSec', 'StartLimitBurst', 'StartLimitAction', 'After', 'Before', 'Wants', 'Requires', 'Description', 'Documentation'];
// И обратното: тези нямат смисъл извън [Service].
const SERVICE_ONLY = ['ExecStart', 'Restart', 'RestartSec', 'KillMode', 'TimeoutStopSec', 'User', 'WorkingDirectory', 'Environment', 'ReadWritePaths', 'ProtectHome', 'BindPaths', 'BindReadOnlyPaths', 'TemporaryFileSystem', 'LimitNOFILE', 'OOMScoreAdjust'];

test('systemd unit: всеки ключ е в СВОЯТА секция', () => {
  const s = sections(read('deploy/vps-dashboard.service'));
  const unit = keysOf(s['[Unit]'] || []);
  const service = keysOf(s['[Service]'] || []);

  for (const k of UNIT_ONLY) {
    assert.ok(!service.includes(k), `${k} е в [Service] — systemd го ИГНОРИРА мълчаливо; мястото му е [Unit]`);
  }
  for (const k of SERVICE_ONLY) {
    assert.ok(!unit.includes(k), `${k} е в [Unit] — мястото му е [Service]`);
  }
  assert.ok(unit.includes('StartLimitIntervalSec'), 'границата за рестарт-цикъл трябва да съществува');
});

test('systemd unit: пътищата, които може да ги няма, са с префикс „-"', () => {
  const s = sections(read('deploy/vps-dashboard.service'));
  const rwp = (s['[Service]'] || []).find((l) => l.startsWith('ReadWritePaths='));
  assert.ok(rwp, 'ReadWritePaths трябва да е зададен');
  for (const p of rwp.split('=')[1].trim().split(/\s+/)) {
    // Без „-" липсваща папка проваля СТАРТА с 226/NAMESPACE, а на девствен
    // сървър /opt/few-few още не съществува.
    assert.ok(p.startsWith('-'), `${p} трябва да е „-${p}" — иначе липсваща папка не пуска услугата`);
  }
});

test('systemd unit: RestrictSUIDSGID остава ИЗКЛЮЧЕН — иначе apt чупи dpkg', () => {
  const s = sections(read('deploy/vps-dashboard.service'));
  const svc = s['[Service]'] || [];
  const v = svc.find((l) => l.startsWith('RestrictSUIDSGID='))?.split('=')[1]?.trim();
  // Изглежда като безплатно втвърдяване и точно затова някой ще го върне.
  // Филтърът отказва chmod със setgid бит, а `/var/crash` на Ubuntu е 3777 →
  // postinst на apport пада, dpkg остава half-configured и СПИРА всички ъпдейти,
  // включително за сигурност. Вградената поправка също върви под този unit,
  // значи не може да излезе от състоянието — трябва SSH.
  if (v && !['false', 'no', '0', 'off'].includes(v.toLowerCase())) {
    assert.fail(`RestrictSUIDSGID=${v} блокира postinst на пакети (apport/var/crash) и заключва dpkg`);
  }
  // И причината трябва да е записана, за да не се върне „за по-сигурно".
  const txt = read('deploy/vps-dashboard.service');
  assert.match(txt, /RestrictSUIDSGID/, 'решението се обяснява в самия файл, не се премълчава');
  assert.match(txt, /var\/crash/, 'без конкретния случай коментарът е лозунг');
});

test('systemd unit: /root е с ЗАПИС — без ProtectHome, на всяка версия на systemd', () => {
  const s = sections(read('deploy/vps-dashboard.service'));
  const svc = s['[Service]'] || [];
  const protectHome = svc.find((l) => l.startsWith('ProtectHome='))?.split('=')[1]?.trim();
  // Платено два пъти: `read-only` + ReadWritePaths=/root не отваря /root (systemd
  // 255 пази по-рестриктивния режим при еднакви пътища), а `tmpfs` + BindPaths=/root
  // работи на 255, но на 257 (Debian 13) /root пак е ro — „Деплой от GitHub“
  // падаше с `curl: (23) … ERROR on write`. Измерено с systemd като PID 1 на двете.
  if (protectHome && !['false', 'no', '0', 'off'].includes(protectHome.toLowerCase())) {
    assert.fail(`ProtectHome=${protectHome} прави /root само за четене на systemd 257 — деплоят и качването падат`);
  }
  // Целта на ProtectHome се постига с по-тесни директиви: /home видима само за
  // четене (пазачът на authorized_keys в /home/*/.ssh трябва да вижда), /run/user скрита.
  assert.ok(svc.some((l) => /^BindReadOnlyPaths=.*-\/home\b/.test(l)), '/home трябва да е само за четене');
  assert.ok(svc.some((l) => /^TemporaryFileSystem=.*\/run\/user/.test(l)), '/run/user трябва да е скрита');
  assert.ok(!svc.some((l) => l.startsWith('BindPaths=') && /\/root\b/.test(l)), 'BindPaths=/root беше заобиколката за ProtectHome — без него е излишна');
  // И причината е записана във файла, иначе някой ще го „втвърди“ обратно.
  assert.match(read('deploy/vps-dashboard.service'), /systemd 257/);
});

test('nginx примерът позволява качването, което панелът рекламира', () => {
  const conf = read('deploy/nginx.conf.example');
  // Подразбирането на Nginx е 1 MB. Панелът приема 3 GB и праща файла с един
  // POST → без този ред всяко качване получава 413, преди да стигне до панела.
  assert.match(conf, /client_max_body_size\s+3g/, 'без client_max_body_size качването е невъзможно');
  assert.match(conf, /proxy_request_buffering\s+off/, 'иначе Nginx буферира 3 GB на диска');
  // SSE изисква буферирането да е ИЗКЛЮЧЕНО, иначе живите потоци замръзват.
  assert.match(conf, /proxy_buffering\s+off/);
});

test('паролата на десктопа не може да влезе в репото', () => {
  const ignore = read('.gitignore');
  assert.match(ignore, /deploy\/desktop\/desktop\.env/);
  assert.match(ignore, /config\.json/);
  assert.match(ignore, /restic\.env/);
  assert.ok(!fs.existsSync(path.join(ROOT, 'deploy/desktop/desktop.env')), 'desktop.env не бива да съществува в репото');
});

test('install.sh не може да изтрие системна папка', () => {
  const sh = read('deploy/install.sh');
  // `rsync --delete` с APP_DIR=/opt (една сгрешена буква) трие /opt/medqr,
  // /opt/vizitka, /opt/nexus…
  assert.match(sh, /Опасен APP_DIR/, 'липсва предпазителят за APP_DIR');
  assert.match(sh, /NODE_MAJOR/, 'версията на Node трябва да се проверява, не да се предполага');
  // Локалните пътища минават през drop-in, защото autodeploy преинсталира unit-а.
  assert.match(sh, /\.service\.d/, 'локалните пътища трябва да са drop-in, не sed върху unit-а');
  assert.ok(!/sed -e "s#\^ExecStart=/.test(sh), 'sed върху unit файла се заличава при първия деплой');
});

test('деплой: списъкът проекти в панела съвпада с autodeploy.sh (нищо не е скрито)', async () => {
  // Изостаналият KNOWN_PROJECTS криеше panev, piuma и korpora — от панела не
  // можеше да се деплойне само един от тях. Сверява се с `case "$p" in`.
  const { KNOWN_PROJECTS } = await import('../src/deploy.js');
  const sh = fs.readFileSync(path.join(ROOT, '..', 'deploy', 'autodeploy.sh'), 'utf8');
  const block = sh.slice(sh.indexOf('for p in $PROJECTS; do'));
  const names = [...block.matchAll(/^\s+([\w|-]+)\)\s+deploy_\w+/gm)].map((m) => m[1].split('|'));
  assert.ok(names.length >= 10, 'case блокът е намерен');
  for (const aliases of names) {
    assert.ok(aliases.some((a) => KNOWN_PROJECTS.includes(a)), `autodeploy.sh познава „${aliases.join('|')}", а панелът — не`);
  }
  for (const p of KNOWN_PROJECTS) {
    assert.ok(names.some((a) => a.includes(p)), `панелът предлага „${p}", а autodeploy.sh не го познава`);
  }
});
