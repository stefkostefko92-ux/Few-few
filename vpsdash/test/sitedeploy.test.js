// Деплой на carbonstealth.eu от панела (v1.22).
//
// Сайтът НЕ минава през autodeploy.sh: той се качва от клона `deploy-live` (там е
// готовият билд dist/) със собствения си `cs-revolution/deploy-all.sh` (PHP API,
// nginx, fail2ban, cs-admin). Затова „Деплой от GitHub" не го показва и собственикът
// не можеше да го качи от панела. Бутонът прави ТОЧНО ръчния път — канонът не се мени.
//
// Спецификация — критерии за приемане:
//  С1. `siteDeploySpec(cfg)` → задача `exclusive:'system'` (не върви едновременно с
//      autodeploy — и двата пипат nginx), таван ≤ 30 мин. Нищо от заявката не влиза в
//      shell-а: репото и клонът са константи в скрипта; папката идва през env.
//  С2. Скриптът е валиден bash (`bash -n`).
//  С3. Архивът НЕ остава на диска (curl → tar по тръба): autodeploy.sh, пуснат на
//      ръка, взима „най-новия архив в /root" — архивът на deploy-live там би качил
//      клона deploy-live за ВСИЧКИ продукти.
//  С4. Успех: разопакова САМО cs-revolution/, проверява dist/index.html, api/*.php и
//      `bash -n deploy-all.sh`, после пуска deploy-all.sh; кодът му е кодът на задачата.
//  С5. Без билд (dist/index.html) → отказ с причина; deploy-all.sh НЕ тръгва.
//  С6. Свалянето пада (curl 22 = няма такъв клон/репо) → причина по кода на curl;
//      deploy-all.sh НЕ тръгва.
//  С7. Предпазител пред `rm -rf`: папката е абсолютна и завършва на `/cs-site-deploy`,
//      иначе отказ, преди да е пипнато нещо.
//  С8. Маршрутът `/api/deploy/site` иска sudo при запис и е извън агентския ключ.
//  С9. `deployState` казва какво и откъде се качва (`site`).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { siteDeploySpec, deployState, SITE } from '../src/deploy.js';
import { needsSudo } from '../src/sudo.js';
import { AGENT_ALLOW } from '../src/routes.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'csd-site-'));

// Сглобява codeload-подобен архив: <репо>-<клон>/cs-revolution/… + чужд продукт.
function makeTarball(root, { withDist = true, exitCode = 0 } = {}) {
  const top = path.join(root, 'src', 'Few-few-deploy-live');
  const cs = path.join(top, 'cs-revolution');
  fs.mkdirSync(path.join(cs, 'api'), { recursive: true });
  fs.mkdirSync(path.join(top, 'medqr'), { recursive: true });
  fs.writeFileSync(path.join(top, 'medqr', 'server.js'), '// чужд продукт\n');
  fs.writeFileSync(path.join(cs, 'api', 'contact.php'), '<?php echo 1;\n');
  if (withDist) {
    fs.mkdirSync(path.join(cs, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(cs, 'dist', 'index.html'), '<!doctype html>\n');
  }
  fs.writeFileSync(path.join(cs, 'deploy-all.sh'), `#!/usr/bin/env bash\necho "deploy-all: източник $(cd "$(dirname "$0")" && pwd)"\ntouch "$MARK"\nexit ${exitCode}\n`);
  const tar = path.join(root, 'deploy-live.tar.gz');
  execFileSync('tar', ['-czf', tar, '-C', path.join(root, 'src'), 'Few-few-deploy-live']);
  return tar;
}

// Фалшив curl: последният аргумент е URL-ът; пише го във файл и връща архива
// (или излиза с FAKE_CURL_RC). Истински tar — проверяваме реалната тръба.
function fakeBin(root) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'curl'), '#!/usr/bin/env bash\nfor a; do last="$a"; done\nprintf "%s" "$last" > "$URL_LOG"\nif [ "${FAKE_CURL_RC:-0}" != 0 ]; then exit "$FAKE_CURL_RC"; fi\ncat "$FAKE_TAR"\n', { mode: 0o755 });
  return bin;
}

function run(spec, root, env = {}) {
  const r = spawnSync('bash', ['-c', spec.shell], {
    env: { ...process.env, ...spec.env, PATH: `${fakeBin(root)}:${process.env.PATH}`, URL_LOG: path.join(root, 'url.txt'), MARK: path.join(root, 'ran'), ...env },
    encoding: 'utf8',
    timeout: 60000,
  });
  return { code: r.status, out: `${r.stdout}${r.stderr}`, ran: fs.existsSync(path.join(root, 'ran')) };
}

const cfgAt = (dir) => ({ paths: { archiveDir: dir, releasesDir: path.join(dir, 'releases'), currentLink: path.join(dir, 'current') } });

test('С1/С2: задача system, таван, константи вместо вход, валиден bash', () => {
  const dir = tmp();
  const s = siteDeploySpec(cfgAt(dir));
  assert.equal(s.exclusive, 'system');
  assert.ok(s.timeoutMs > 0 && s.timeoutMs <= 30 * 60 * 1000, String(s.timeoutMs));
  assert.match(s.title, /carbonstealth\.eu/);
  assert.equal(s.env.CSD_SITE_DIR, path.join(dir, 'cs-site-deploy'));
  assert.match(s.shell, /stefkostefko92-ux\/Few-few/);
  assert.match(s.shell, /deploy-live/);
  assert.ok(!s.shell.includes(dir), 'пътят от конфига е сглобен в shell-а вместо през env');
  execFileSync('bash', ['-n', '-c', s.shell]);
  assert.equal(siteDeploySpec(cfgAt(dir), { ref: 'main; rm -rf /' }).shell, s.shell, 'тялото на заявката стигна до скрипта');
});

test('С3/С4: сваля deploy-live, вади само сайта, пуска deploy-all.sh, архив не остава', () => {
  const root = tmp();
  const archiveDir = path.join(root, 'archives');
  fs.mkdirSync(archiveDir);
  const r = run(siteDeploySpec(cfgAt(archiveDir)), root, { FAKE_TAR: makeTarball(root) });
  assert.equal(r.code, 0, r.out);
  assert.ok(r.ran, 'deploy-all.sh не тръгна');
  assert.equal(fs.readFileSync(path.join(root, 'url.txt'), 'utf8'), 'https://codeload.github.com/stefkostefko92-ux/Few-few/tar.gz/deploy-live');
  const site = path.join(archiveDir, 'cs-site-deploy');
  assert.ok(fs.existsSync(path.join(site, 'cs-revolution', 'dist', 'index.html')));
  assert.ok(!fs.existsSync(path.join(site, 'medqr')), 'разопакова и чужди продукти');
  assert.match(r.out, new RegExp(`deploy-all: източник ${path.join(site, 'cs-revolution').replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}`));
  const stray = fs.readdirSync(archiveDir).filter((f) => /\.(tar\.gz|zip)$/.test(f));
  assert.deepEqual(stray, [], 'архивът остана там, откъдето autodeploy.sh взима „най-новия"');
  assert.deepEqual(deployState(cfgAt(archiveDir)).archives, [], 'папката на сайта се появи като архив за деплой');
});

test('С4: провал на deploy-all.sh е провал на задачата', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'a'));
  const r = run(siteDeploySpec(cfgAt(path.join(root, 'a'))), root, { FAKE_TAR: makeTarball(root, { exitCode: 3 }) });
  assert.equal(r.code, 3, r.out);
});

test('С5: без билд (dist/) — отказ, deploy-all.sh не тръгва', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'a'));
  const r = run(siteDeploySpec(cfgAt(path.join(root, 'a'))), root, { FAKE_TAR: makeTarball(root, { withDist: false }) });
  assert.notEqual(r.code, 0);
  assert.equal(r.ran, false);
  assert.match(r.out, /dist\/index\.html/);
});

test('С6: свалянето пада — причина по кода на curl, нищо не тръгва', () => {
  const root = tmp();
  fs.mkdirSync(path.join(root, 'a'));
  const r = run(siteDeploySpec(cfgAt(path.join(root, 'a'))), root, { FAKE_TAR: makeTarball(root), FAKE_CURL_RC: '22' });
  assert.notEqual(r.code, 0);
  assert.equal(r.ran, false);
  assert.match(r.out, /GitHub няма/);
});

test('С7: rm -rf само върху …/cs-site-deploy', () => {
  const root = tmp();
  const victim = path.join(root, 'victim');
  fs.mkdirSync(victim);
  fs.writeFileSync(path.join(victim, 'keep.txt'), 'данни');
  const spec = siteDeploySpec(cfgAt(root));
  for (const bad of [victim, 'cs-site-deploy', '/', '']) {
    const r = run({ ...spec, env: { CSD_SITE_DIR: bad } }, fs.mkdtempSync(path.join(root, 'r-')), { FAKE_TAR: makeTarball(fs.mkdtempSync(path.join(root, 't-'))) });
    assert.notEqual(r.code, 0, `прие ${JSON.stringify(bad)}`);
    assert.equal(r.ran, false);
  }
  assert.ok(fs.existsSync(path.join(victim, 'keep.txt')), 'изтри чужда папка');
});

// ── Находките на Кодаджията (2026-11-30) ─────────────────────────────────────
test('С10: свалянето не изяжда времето на deploy-all.sh (SIGKILL по средата на rsync)', () => {
  const s = siteDeploySpec(cfgAt(tmp()));
  const maxTime = Number(/--max-time (\d+)/.exec(s.shell)?.[1]);
  const retries = Number(/--retry (\d+)/.exec(s.shell)?.[1]);
  assert.ok(maxTime > 0 && retries >= 0, 'curl без таван');
  assert.ok((retries + 1) * maxTime * 1000 <= s.timeoutMs / 2, `свалянето може да трае ${(retries + 1) * maxTime} s от ${s.timeoutMs / 1000} s`);
});

test('С11: tar като root не пази setuid и правата от архива', { skip: process.getuid?.() !== 0 && 'само като root (там е рискът)' }, () => {
  const root = tmp();
  const tar = makeTarball(root);
  // Добавяме setuid файл в сайта и пресъздаваме архива.
  const suid = path.join(root, 'src', 'Few-few-deploy-live', 'cs-revolution', 'api', 'suid.php');
  fs.writeFileSync(suid, '<?php\n');
  fs.chmodSync(suid, 0o4777);
  execFileSync('tar', ['-czf', tar, '-C', path.join(root, 'src'), 'Few-few-deploy-live']);
  fs.mkdirSync(path.join(root, 'a'));
  const r = run(siteDeploySpec(cfgAt(path.join(root, 'a'))), root, { FAKE_TAR: tar });
  assert.equal(r.code, 0, r.out);
  const mode = fs.statSync(path.join(root, 'a', 'cs-site-deploy', 'cs-revolution', 'api', 'suid.php')).mode;
  assert.equal(mode & 0o6000, 0, `setuid/setgid оцеля: ${(mode & 0o7777).toString(8)}`);
  assert.equal(mode & 0o002, 0, `запис за всички оцеля: ${(mode & 0o7777).toString(8)}`);
});

test('С12: родителска папка, в която пишат други — отказ преди rm -rf и exec', () => {
  const root = tmp();
  const parent = path.join(root, 'shared');
  fs.mkdirSync(parent);
  fs.chmodSync(parent, 0o777);
  const r = run(siteDeploySpec(cfgAt(parent)), root, { FAKE_TAR: makeTarball(root) });
  assert.notEqual(r.code, 0, r.out);
  assert.equal(r.ran, false);
  assert.match(r.out, /пишат и други|чужда/);
});

test('С8: маршрутът иска sudo и е извън агентския ключ', () => {
  assert.equal(needsSudo('/api/deploy/site', {}, { mutating: true }), true);
  assert.ok(AGENT_ALLOW.length > 0);
  assert.ok(!AGENT_ALLOW.some(([, rx]) => rx.test('/api/deploy/site')), 'агентският ключ стига до деплоя на сайта');
});

test('С9: deployState казва какво и откъде се качва', () => {
  const st = deployState(cfgAt(tmp()));
  assert.deepEqual(st.site, { domain: 'carbonstealth.eu', ref: 'deploy-live', repo: 'stefkostefko92-ux/Few-few' });
  assert.deepEqual(SITE, st.site);
});
