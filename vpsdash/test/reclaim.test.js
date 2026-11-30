// „Какво може да се освободи" — предпазителите около триенето.
import test from 'node:test';
import assert from 'node:assert/strict';

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { reclaimSpec, assertSafePath, siteBackups, pickSiteBackups } from '../src/reclaim.js';

// ── Затвореният списък от пътища ─────────────────────────────────────────────
test('чистене: позволените пътища са ТОЧНО четири шаблона', () => {
  assert.equal(assertSafePath('/root/cs-backup-20261130-071002'), '/root/cs-backup-20261130-071002');
  assert.equal(assertSafePath('/opt/vps-dashboard.bak-20260802-153000'), '/opt/vps-dashboard.bak-20260802-153000');
  assert.equal(assertSafePath('/opt/few-few/releases/20260801-030000'), '/opt/few-few/releases/20260801-030000');
  assert.equal(assertSafePath('/root/Few-few.zip'), '/root/Few-few.zip');
});

test('чистене: произволен път се ОТКАЗВА, не се „обеззаразява"', () => {
  for (const bad of [
    '/etc/vps-dashboard/config.json',
    '/opt/few-few/current',
    '/var/lib/vps-dashboard',
    '/root/.ssh/id_ed25519',
    '/opt/medqr',
    '/',
    '/opt',
  ]) {
    assert.throws(() => assertSafePath(bad), /не е в позволените/, `трябва да откаже: ${bad}`);
  }
});

test('чистене: изкачване нагоре и относителен път не минават', () => {
  assert.throws(() => assertSafePath('/opt/few-few/releases/../../../etc'), /Отказан път/);
  assert.throws(() => assertSafePath('opt/x.bak-20260101-000000'), /Отказан път/);
  assert.throws(() => assertSafePath('/root/a.zip\0/etc/shadow'), /Отказан път/);
  assert.throws(() => assertSafePath(''), /Отказан път/);
});

test('чистене: releases съвпада ТОЧНО по формата на датата', () => {
  assert.throws(() => assertSafePath('/opt/few-few/releases/current'), /не е в позволените/);
  assert.throws(() => assertSafePath('/opt/few-few/releases/2026'), /не е в позволените/);
});

// ── Командите ────────────────────────────────────────────────────────────────
test('чистене: apt кешът е `apt-get clean`, без shell', () => {
  const s = reclaimSpec('apt-cache');
  assert.equal(s.cmd, 'apt-get');
  assert.deepEqual(s.args, ['clean']);
  assert.equal(s.shell, undefined);
});

test('чистене: Docker е `image prune` БЕЗ -a (иначе маха живи образи)', () => {
  const s = reclaimSpec('dangling-images');
  assert.deepEqual(s.args, ['image', 'prune', '-f']);
  assert.equal(s.args.includes('-a'), false, '-a маха всеки образ без ЖИВ контейнер');
  assert.equal(s.args.includes('--volumes'), false, 'томовете са ДАННИ');
});

test('чистене: ротираните логове съвпадат само по архивни имена', () => {
  const s = reclaimSpec('rotated-logs');
  assert.match(s.shell, /^find \/var\/log/, 'ограничено до /var/log');
  assert.match(s.shell, /-name '\*\.gz'/);
  assert.equal(/\bsyslog\b|\bmessages\b/.test(s.shell), false, 'живият лог няма как да съвпадне');
});

test('чистене: пътищата влизат в командата ЦИТИРАНИ', () => {
  const s = reclaimSpec('old-releases', { paths: ['/opt/few-few/releases/20260101-000000'] });
  assert.match(s.shell, /"\/opt\/few-few\/releases\/20260101-000000"/);
  assert.match(s.shell, /^du -shx/, 'първо КАЗВА колко освобождава, после трие');
});

test('чистене: подхвърлен път в тялото не стига до rm', () => {
  assert.throws(
    () => reclaimSpec('old-releases', { paths: ['/opt/few-few/releases/20260101-000000', '/etc'] }),
    /не е в позволените/
  );
  assert.throws(
    () => reclaimSpec('uploaded-archives', { paths: ['/root/x.zip; rm -rf /'] }),
    /не е в позволените/
  );
});

test('чистене: празен списък не произвежда гол `rm -rf`', () => {
  assert.throws(() => reclaimSpec('deploy-backups', { paths: [] }), /Няма какво да се чисти/);
  assert.throws(() => reclaimSpec('deploy-backups', {}), /Няма какво да се чисти/);
});

test('чистене: непозната категория се ОТКАЗВА', () => {
  assert.throws(() => reclaimSpec('каквото-и-да-е'), /Непозната категория/);
  assert.throws(() => reclaimSpec('docker-volumes'), /Непозната категория/, 'томовете ги няма и няма да ги има');
});

test('чистене: спрените контейнери и томовете НЕ са категория', () => {
  for (const forbidden of ['stopped-containers', 'volumes', 'tmp', 'system-prune']) {
    assert.throws(() => reclaimSpec(forbidden), /Непозната категория/);
  }
});

test('Docker build cache: размерът е ДЕСЕТИЧЕН, не гибибайти', async () => {
  const { parseDockerSize } = await import('../src/reclaim.js');
  // Docker пише GB=10^9. Смятането като 1024^3 надува числото с ~7% — точно
  // видът грешка, заради която панелът би обещал повече, отколкото освобождава.
  assert.equal(parseDockerSize('26.45GB'), 26_450_000_000);
  assert.equal(parseDockerSize('731.9MB'), 731_900_000);
  assert.equal(parseDockerSize('512B'), 512);
  assert.equal(parseDockerSize('0B'), 0);
  // Нечетимото е 0, не NaN: NaN в сумата трови ЦЕЛИЯ общ размер.
  for (const bad of ['', null, undefined, 'много', '26.45 гига', '-5GB']) {
    assert.equal(parseDockerSize(bad), 0, `„${bad}" трябва да е 0, не NaN`);
  }
});

test('build-cache действието чисти СЪЩОТО, което показва', () => {
  const spec = reclaimSpec('build-cache', {});
  assert.equal(spec.cmd, 'docker');
  // Показаното число идва от `docker system df` (възстановимо), затова
  // командата трябва да е `-a` — иначе панелът обещава повече, отколкото прави.
  assert.deepEqual(spec.args, ['builder', 'prune', '-af']);
  assert.equal(spec.exclusive, 'docker', 'не бива да върви успоредно с друго docker действие');
});

test('висящите образи НЕ заемат числото на `system df`', () => {
  // Измерено на живо: панелът показваше 13.8 GB до бутон, който освободи 0B.
  // Числата са за РАЗЛИЧНИ множества — `system df · Images · RECLAIMABLE` брои
  // и тагнатите неизползвани образи, а `image prune -f` (без `-a`) пипа само
  // нетагнатите. Число до бутон е обещание; чуждо число е лъжа.
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'src', 'reclaim.js'), 'utf8');
  const fn = src.slice(src.indexOf('async function danglingImages'), src.indexOf('async function buildCache'));
  assert.ok(!/system['"],\s*['"]df/.test(fn) && !fn.includes("'system df'"), 'danglingImages не бива да чете `docker system df`');
  assert.ok(/plural\(ids\.length/.test(fn), 'показва се броят — това е, което бутонът реално маха');
  assert.match(fn, /note:/, 'липсата на размер трябва да е ОБЯСНЕНА, не премълчана');
  // И командата остава без `-a` — това е съзнателно решение, не пропуск.
  const spec = reclaimSpec('dangling-images', {});
  assert.deepEqual(spec.args, ['image', 'prune', '-f']);
});

// Инцидент 11.10.2026: release, от който работещ стек монтира файлове, беше изтрит като „стар“ →
// nginx/backup на zabobovdol не тръгнаха след рестарт → 502. Тези release-и никога не се предлагат.
test('стари releases: release на current и монтиран от контейнер не се предлагат', async () => {
  const { protectedReleases, pickOldReleases } = await import('../src/reclaim.js');
  const os = await import('node:os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
  try {
    const rel = path.join(base, 'releases');
    const names = ['20260918-130341', '20260920-100000', '20260925-100000', '20261001-100000', '20261010-100000', '20261011-101124'];
    for (const n of names) fs.mkdirSync(path.join(rel, n, 'few-few'), { recursive: true });
    const current = path.join(base, 'current');
    fs.symlinkSync(path.join(rel, '20260920-100000', 'few-few'), current);
    const mount = path.join(rel, '20260918-130341', 'few-few', 'zabobovdol', 'nginx', 'zabobovdol.conf');
    const fake = async (cmd, args) =>
      args[0] === 'ps' ? { ok: true, stdout: 'aaa\nbbb\n' } : { ok: true, stdout: `${mount}\n/var/lib/docker/volumes/x/_data\n\n` };
    const guard = await protectedReleases(rel, current, fake);
    assert.deepEqual([...guard].sort(), ['20260918-130341', '20260920-100000']);
    const old = pickOldReleases(fs.readdirSync(rel), 3, guard);
    assert.deepEqual(old, ['20260925-100000'], 'само немонтиран и не-current стар release');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

// Преглед на PR #306 (Кодаджията, VPS-аджията — Medium): паритет с prune_releases в autodeploy.sh —
// целта на отката на всеки продукт ($SHARED/*/last-good), release с ЕДИНСТВЕНОТО копие на .env и
// пътища през symlink (releases/ и монтирания под current) не се предлагат за триене.
test('стари releases: last-good, единствено .env и пътища през symlink се пазят (паритет с autodeploy)', async () => {
  const { protectedReleases, pickOldReleases, KEEP_RELEASES } = await import('../src/reclaim.js');
  const os = await import('node:os');
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'rel-'));
  try {
    const realRel = path.join(base, 'disk', 'releases');
    const names = ['20260901-100000', '20260905-100000', '20260910-100000', '20260915-100000', '20260920-100000',
      '20260925-100000', '20261001-100000', '20261005-100000', '20261010-100000'];
    for (const n of names) fs.mkdirSync(path.join(realRel, n, 'few-few', 'piuma'), { recursive: true });
    const rel = path.join(base, 'releases');
    fs.symlinkSync(realRel, rel); // releasesDir в конфига е през symlink
    const shared = path.join(base, 'shared');
    fs.mkdirSync(path.join(shared, 'chatchat'), { recursive: true });
    fs.writeFileSync(path.join(shared, 'chatchat', 'last-good'), `${path.join(realRel, names[0], 'few-few')}\n`);
    fs.writeFileSync(path.join(realRel, names[1], 'few-few', 'piuma', '.env'), 'X=1\n'); // няма го в shared
    fs.mkdirSync(path.join(realRel, names[2], 'few-few', 'semki'), { recursive: true });
    fs.writeFileSync(path.join(realRel, names[2], 'few-few', 'semki', '.env'), 'Y=1\n');
    fs.mkdirSync(path.join(shared, 'semki'), { recursive: true });
    fs.writeFileSync(path.join(shared, 'semki', '.env'), 'Y=2\n'); // спасено → release-ът НЕ е защитен
    const current = path.join(base, 'current');
    fs.symlinkSync(path.join(realRel, names[8], 'few-few'), current);
    // Монтиран през current (symlink) → трябва да се разреши до истинския release.
    const viaCurrent = path.join(base, 'cur-old');
    fs.symlinkSync(path.join(realRel, names[3], 'few-few'), viaCurrent);
    const fake = async (cmd, args) =>
      args[0] === 'ps' ? { ok: true, stdout: 'aaa\n' } : { ok: true, stdout: `${path.join(viaCurrent, 'piuma', 'x.conf')}\n` };
    const guard = await protectedReleases(rel, current, fake, { sharedDir: shared });
    assert.deepEqual([...guard].sort(), [names[0], names[1], names[3], names[8]].sort());
    assert.equal(KEEP_RELEASES, 5, 'колкото KEEP_RELEASES в deploy/autodeploy.sh');
    assert.deepEqual(pickOldReleases(fs.readdirSync(rel), KEEP_RELEASES, guard), [names[2]]);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('стари releases: Docker не отговаря → null (не предлагаме нищо — fail closed)', async () => {
  const { protectedReleases } = await import('../src/reclaim.js');
  assert.equal(await protectedReleases('/opt/few-few/releases', '/nonexistent', async () => ({ ok: false, stdout: '' })), null);
  const halfway = async (cmd, args) => (args[0] === 'ps' ? { ok: true, stdout: 'abc\n' } : { ok: false, stdout: '' });
  assert.equal(await protectedReleases('/opt/few-few/releases', '/nonexistent', halfway), null);
});

// ── Новите категории (v1.17) ─────────────────────────────────────────────────
import { execFileSync } from 'node:child_process';
import { isEditorBackup, parseSnapList, CACHE_DIRS } from '../src/reclaim.js';

test('чистене: всеки shell от категориите е СИНТАКТИЧНО верен (bash -n)', () => {
  const specs = [
    reclaimSpec('rotated-logs'),
    reclaimSpec('crash-dumps'),
    reclaimSpec('coredumps'),
    reclaimSpec('old-snaps', { revs: [{ name: 'core22', rev: '1380' }, { name: 'lxd', rev: '29351' }] }),
    reclaimSpec('file-trash', {}, { paths: { stateDir: '/var/lib/vps-dashboard' } }),
    reclaimSpec('old-releases', { paths: ['/opt/few-few/releases/20260101-000000'] }),
  ];
  for (const s of specs) {
    assert.ok(s.shell, s.title);
    execFileSync('bash', ['-n', '-c', s.shell]);
  }
});

test('чистене: кешовете — само ТОЧНИТЕ пътища от затворения списък', () => {
  const s = reclaimSpec('pkg-caches', { paths: ['/root/.npm/_cacache', '/root', '/etc', '/root/.npm/_cacache/../../.ssh'] });
  assert.deepEqual(s.args, ['-rf', '--', '/root/.npm/_cacache']);
  assert.equal(s.cmd, 'rm');
  assert.ok(CACHE_DIRS.every((d) => d.split('/').length >= 4), 'нито един кеш не е папка от горно ниво');
  assert.throws(() => reclaimSpec('pkg-caches', { paths: ['/root'] }), /Няма какво/);
});

test('чистене: копията от редактора — само по точния формат и в позволените корени', () => {
  assert.ok(isEditorBackup('/etc/nginx/nginx.conf.bak-2026-10-01T09-30-00-123Z'));
  assert.ok(isEditorBackup('/opt/сайт/конфиг на сайта.bak-2026-10-01T09-30-00-123Z'), 'кирилица и интервал минават (rm без shell)');
  for (const bad of [
    '/etc/nginx/nginx.conf.bak', // чужд .bak
    '/etc/nginx/nginx.conf.bak-20261001-093000', // формата на деплоя, не на редактора
    '/usr/lib/x.bak-2026-10-01T09-30-00-123Z', // извън корените
    '/etc/../usr/x.bak-2026-10-01T09-30-00-123Z',
    '/etc/x\n.bak-2026-10-01T09-30-00-123Z',
  ]) {
    assert.equal(isEditorBackup(bad), false, bad);
  }
  const s = reclaimSpec('editor-backups', { paths: ['/etc/a.bak-2026-10-01T09-30-00-123Z', '/etc/shadow'] });
  assert.deepEqual(s.args, ['-f', '--', '/etc/a.bak-2026-10-01T09-30-00-123Z']);
});

test('чистене: snap — само изключените ревизии, активната никога', () => {
  const text = [
    'Name    Version   Rev    Tracking       Publisher   Notes',
    'core22  20240111  1122   latest/stable  canonical✓  base,disabled',
    'core22  20240408  1380   latest/stable  canonical✓  base',
    'lxd     5.21.1    28463  5.21/stable    canonical✓  disabled',
    'lxd     5.21.2    29351  5.21/stable    canonical✓  -',
  ].join('\n');
  assert.deepEqual(parseSnapList(text), [{ name: 'core22', rev: '1122' }, { name: 'lxd', rev: '28463' }]);
  const s = reclaimSpec('old-snaps', { revs: [{ name: 'lxd; reboot', rev: '1' }, { name: 'lxd', rev: '28463' }] });
  assert.equal(s.shell, 'snap remove lxd --revision=28463 && echo "✔ Готово"');
});

test('чистене: прегледите на бекъпи — само файлове в restore/', () => {
  const s = reclaimSpec('restore-previews', { paths: ['/var/lib/vps-dashboard/restore/medqr.db', '/var/lib/vps-dashboard/audit.jsonl', '/var/lib/vps-dashboard/restore/../config'] });
  assert.deepEqual(s.args, ['-f', '--', '/var/lib/vps-dashboard/restore/medqr.db']);
});

// ── Бекъпите на carbonstealth.eu (v1.22) ─────────────────────────────────────
// deploy-all.sh прави /root/cs-backup-<дата> преди всяко качване (webroot +
// nginx) и нищо не ги чистеше; с бутона в „Деплой" те растат с всеки клик. Носят
// и api/logs (заявките от формите — лични данни), значи старите копия не бива да
// се трупат. Най-новият се ПАЗИ — той е връщането назад след последното качване.
test('бекъпи на сайта: пази НАЙ-НОВИЯ, по датата в името', () => {
  const names = ['cs-backup-20261101-010101', 'cs-backup-20261130-071002', 'cs-backup-20261115-120000'];
  assert.deepEqual(pickSiteBackups(names), ['cs-backup-20261101-010101', 'cs-backup-20261115-120000']);
  assert.deepEqual(pickSiteBackups(['cs-backup-20261130-071002']), [], 'единственият бекъп се предложи за триене');
  assert.deepEqual(pickSiteBackups([]), []);
});

test('бекъпи на сайта: само папки с точното име — не файл, не символна връзка, не друго име', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-sitebak-'));
  for (const d of ['cs-backup-20261101-010101', 'cs-backup-20261115-120000', 'cs-backup-20261130-071002', 'cs-deploy', 'cs-site-deploy', 'cs-backup-2026']) {
    fs.mkdirSync(path.join(root, d));
    fs.writeFileSync(path.join(root, d, 'webroot.tar.gz'), Buffer.alloc(4096, 1));
  }
  fs.writeFileSync(path.join(root, 'cs-backup-20261120-000000'), 'файл, не папка');
  const victim = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-victim-'));
  fs.symlinkSync(victim, path.join(root, 'cs-backup-20261125-000000'));
  const item = await siteBackups(root);
  assert.equal(item.id, 'site-backups');
  assert.deepEqual(item.paths, [path.join(root, 'cs-backup-20261101-010101'), path.join(root, 'cs-backup-20261115-120000')]);
  assert.equal(item.count, 2);
  assert.ok(item.bytes >= 8192, String(item.bytes));
  fs.rmSync(path.join(root, 'cs-backup-20261101-010101'), { recursive: true });
  fs.rmSync(path.join(root, 'cs-backup-20261115-120000'), { recursive: true });
  assert.equal(await siteBackups(root), null, 'с един бекъп категорията трябва да мълчи');
  assert.equal(await siteBackups(path.join(root, 'няма-такава')), null);
});

test('бекъпи на сайта: rm стига само до /root/cs-backup-<дата>, цитирано', () => {
  for (const bad of ['/root/cs-backup-20261101-010101/../.ssh', '/root/cs-backups-20261101-010101', '/root/cs-backup-2026', '/root/cs-backup-20261101-010101/webroot.tar.gz', '/root/x/cs-backup-20261101-010101']) {
    assert.throws(() => assertSafePath(bad), `трябва да откаже: ${bad}`);
  }
  const spec = reclaimSpec('site-backups', { paths: ['/root/cs-backup-20261101-010101', '/root/cs-backup-20261115-120000'] });
  assert.match(spec.title, /бекъпи на сайта/);
  assert.match(spec.shell, /rm -rf "\/root\/cs-backup-20261101-010101" "\/root\/cs-backup-20261115-120000"/);
  assert.equal(spec.exclusive, 'system', 'трие, докато deploy-all.sh пише нов бекъп');
  execFileSync('bash', ['-n', '-c', spec.shell]);
  assert.throws(() => reclaimSpec('site-backups', { paths: ['/root/.ssh'] }), /не е в позволените/);
  assert.throws(() => reclaimSpec('site-backups', { paths: [] }), /Няма какво/);
});
