// Бекъпите: шифър, срок, инвентар, проба по база (v1.25.0).
//
// Защо: нощната снимка на панела пазеше ЦЕЛИТЕ бази незашифровани 30 дни, докато
// ChatChat, Rotta и Linketto шифроват своите, а Rotta обещава изтриване до 14 дни.
// Алармата гледаше само най-новия файл в папката: една прясна база криеше
// двайсет стари. Критерии за приемане:
//  Б1. Нощната снимка оставя САМО шифровани файлове, достъпни само за root.
//  Б2. Без ключ не се пише нищо в чист вид и задачата се проваля.
//  Б3. Отрязан pg_dump не минава за успех.
//  Б4. Старите нешифровани снимки се шифроват на място; съдържанието е същото,
//      датата се пази; ключът не е в изхода и в командата.
//  Б5. Над 14 дни се трие, но НЕ последното копие на база (то — до 45 дни);
//      чужди файлове не се пипат.
//  Б6. Преглед, проба и възстановяване отварят и шифрован, и стар файл; грешен
//      ключ е провал, преди да е пипнато живото.
//  Б7. Две бази с едно име в два стека (chatchat и staging) не се презаписват.
//  Б8. База, която е изчезнала от нощната снимка (спрян контейнер), вдига аларма,
//      макар че най-новият файл в папката е от тази нощ.
//  Б9. Пробата обикаля базите, не гледа вечно най-новия файл.
//  Б10. Копието извън сървъра (offsite-backup) се разпознава; настроено, но
//       неминало от два дни — аларма.
//  Б11. Томовете се архивират и връщат шифровани; счупен архив не изпразва целта.
//  Б12. (v2.1.1) Отрязан Postgres дъмп не се прилага; COMMIT тръгва само след целия файл.
//  Б13. Прекъснато връщане на том: „Убий“ връща старото; SIGKILL оставя следа и аларма;
//       неспрян контейнер е отказ; след провален откат нищо не тръгва върху празно.
//  Б14. SQLite се подменя наведнъж: провал насред копието оставя живата база цяла.
//  Б15. Провалена снимка на панела не трие добрите; отрязан архив не остава на диска.
//  Б16. Приложение с „postgres“ в тага и контейнер без сървър не провалят нощта.
//  Б17. Ръчната снимка носи стека; убита снимка не оставя база в чист вид.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import crypto from 'node:crypto';
import path from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), 'csd-seal-'));
const D = path.join(ROOT, 'dumps');
process.env.CSD_DUMP_DIR = D;
fs.mkdirSync(D);
const KEY = 'klyuch-za-proba-0123456789';

const backups = await import('../src/backups.js');
const databases = await import('../src/databases.js');
const volumes = await import('../src/volumes.js');
const { DrillStore, drillSpec, backupChecks } = await import('../src/drill.js');
const { BackupInventory, parseRun, parseShowBlocks, offsiteState } = await import('../src/backupinv.js');
const { offsiteFindings } = await import('../src/posture.js');
const { openCmd } = await import('../src/seal.js');
const { Jobs } = await import('../src/jobs.js');

// Подставен docker: два стека с база на едно и също име + износител на метрики.
const BIN = path.join(ROOT, 'bin');
fs.mkdirSync(BIN);
const VOL = path.join(ROOT, 'vol');
fs.writeFileSync(path.join(BIN, 'docker'), `#!/bin/bash
case "$1" in
  ps) [ -n "\${NO_DB:-}" ] || printf '%s\\n' id1 id2 id3 ;;
  inspect) case "$4" in chat-st-db) echo chatchat-staging; exit ;; chat-db) echo chatchat; exit ;; esac
    printf '%s\\n' '/chat-db|pgvector/pgvector:pg16|chatchat|docker-entrypoint.sh' '/chat-st-db|registry:5000/pgvector/pgvector:pg16@sha256:ab|chatchat-staging|/usr/local/bin/docker-entrypoint.sh' '/exp|prometheuscommunity/postgres-exporter|chatchat|/bin/x' '/umami-1|ghcr.io/umami-software/umami:postgresql-latest|umami|docker-entrypoint.sh' '/erp-backup-1|postgres:16-alpine|erp|/bin/sh' ;;
  start|stop) echo "$1 $2" >> ${ROOT}/docker.log; [ "$1" = start ] || [ ! -f ${ROOT}/nespira ] ;;
  exec) shift; [ "$1" = -i ] && shift; c=$1; shift
    case "$1" in
      printenv) echo app ;;
      pg_isready) exit 2 ;;
      psql) case "$*" in *ON_ERROR_STOP*) cat > ${ROOT}/psql.in ;; *) echo chatchat ;; esac ;;
      pg_dump) echo "-- PostgreSQL database dump"; echo "данни на $c"; [ -n "\${CUT:-}" ] || printf -- '--\\n-- PostgreSQL database dump complete\\n--\\n\\n\\\\unrestrict x\\n' ;;
    esac ;;
  run) shift; w=""; while [ $# -gt 0 ]; do case "$1" in --rm|-i) shift ;; -v) shift 2 ;; alpine) shift; break ;; *) shift ;; esac; done
    if [ "$1" = tar ]; then tar czf - -C ${VOL} .; elif [ -f ${ROOT}/provali ]; then [ "$(cat ${ROOT}/provali)" = vinagi ] || rm ${ROOT}/provali; find ${VOL} -mindepth 1 -delete; exit 1; elif [ -f ${ROOT}/visi ]; then rm ${ROOT}/visi; find ${VOL} -mindepth 1 -delete; touch ${ROOT}/prazno; sleep 30; else find ${VOL} -mindepth 1 -delete && tar xzf - -C ${VOL}; fi ;;
esac
`, { mode: 0o755 });

const sh = (spec, env = {}) => {
  const script = spec.shell || spec.args[1];
  const r = spawnSync('bash', ['-c', script], { encoding: 'utf8', env: { ...process.env, PATH: `${BIN}:${process.env.PATH}`, CSD_PANEL_KEY: KEY, ...env } });
  return { code: r.status, out: r.stdout + r.stderr, script };
};
const ls = () => fs.readdirSync(D).filter((n) => !n.startsWith('.')).sort();
const wipe = () => { for (const n of fs.readdirSync(D)) fs.rmSync(path.join(D, n), { recursive: true }); };
const open = (name, key = KEY) => spawnSync('bash', ['-c', `set -o pipefail; ${openCmd(path.join(D, name))} | gzip -dc`], { encoding: 'utf8', env: { ...process.env, CSD_PANEL_KEY: key } });
const age = (name, days) => { const t = Date.now() / 1000 - days * 86400; fs.utimesSync(path.join(D, name), t, t); };
const cfg = { paths: { stateDir: path.join(ROOT, 'state') }, backups: { panelKey: KEY }, nodeId: 'local' };
fs.mkdirSync(cfg.paths.stateDir);

test('Б1/Б7: нощната снимка е само шифровани файлове, само за root, без презаписване на едноименните бази', () => {
  wipe();
  const r = sh(backups.backupAllSpec(cfg));
  assert.equal(r.code, 0, r.out);
  const files = ls();
  assert.ok(files.length >= 2 && files.every((n) => n.endsWith('.enc')), files.join(' '));
  for (const n of files) assert.equal(fs.statSync(path.join(D, n)).mode & 0o077, 0, n);
  assert.equal(fs.statSync(D).mode & 0o077, 0);
  const prod = files.find((n) => n.startsWith('chatchat-2')), st = files.find((n) => n.startsWith('chatchat-staging.chatchat-2'));
  assert.match(open(prod).stdout, /данни на chat-db/);
  assert.match(open(st).stdout, /данни на chat-st-db/);
  assert.ok(!fs.readFileSync(path.join(D, prod)).includes('PostgreSQL'), 'в чист вид');
  assert.ok(!r.out.includes('exp'), 'износителят на метрики не е база');
});

test('Б1: ключът не е в командата и в изхода', () => {
  const spec = backups.backupAllSpec(cfg);
  assert.ok(!JSON.stringify(spec).includes(KEY));
  assert.equal(spec.needsKey, true);
  assert.ok(!sh(spec).out.includes(KEY));
});

test('Б1: ключът стига до задачата през средата', async () => {
  const jobs = new Jobs();
  jobs.panelKey = () => KEY;
  const wait = async (spec) => {
    const j = jobs.start(spec);
    for (let i = 0; i < 50 && !jobs.get(j.id).endedAt; i++) await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 50));
    return jobs.get(j.id).output;
  };
  assert.match(await wait({ title: 'х', shell: 'echo "д=${#CSD_PANEL_KEY}"', needsKey: true }), new RegExp(`д=${KEY.length}`));
  assert.match(await wait({ title: 'х', shell: 'echo "д=${CSD_PANEL_KEY:-няма}"' }), /няма/, 'само задача, която го иска');
});

test('Б2: без ключ — нищо в чист вид и провал', () => {
  for (const spec of [backups.backupAllSpec(cfg), databases.postgresDumpSpec({ container: 'chat-db', database: 'chatchat' }), volumes.volumeBackupSpec({ type: 'volume', name: 'v1' })]) {
    wipe();
    const r = sh(spec, { CSD_PANEL_KEY: '' });
    assert.notEqual(r.code, 0);
    assert.deepEqual(ls(), []);
    assert.match(r.out, /Няма ключ/);
  }
});

test('Б3: отрязан pg_dump е провал и не оставя файл', () => {
  wipe();
  const r = sh(backups.backupAllSpec(cfg), { CUT: '1' });
  assert.notEqual(r.code, 0);
  assert.deepEqual(ls().filter((n) => n.startsWith('chatchat')), []);
  assert.ok(parseRun().rows.every((x) => x.ok === false));
});

const plain = (name, text) => fs.writeFileSync(path.join(D, name), execFileSync('gzip', ['-c'], { input: text }));

test('Б4/Б5: старите снимки се шифроват на място; срокът пази последното копие', () => {
  wipe();
  plain('stara-20261220-030000.sql.gz', 'стара база');
  age('stara-20261220-030000.sql.gz', 6);
  plain('mnogo-20261101-030000.sql.gz', 'а'); age('mnogo-20261101-030000.sql.gz', 20);
  plain('mnogo-20261225-030000.sql.gz', 'б'); age('mnogo-20261225-030000.sql.gz', 1);
  plain('sama-20261201-030000.sqlite.gz', 'последно копие'); age('sama-20261201-030000.sqlite.gz', 25);
  plain('mahnata-20261001-030000.sql.gz', 'махнат продукт'); age('mahnata-20261001-030000.sql.gz', 60);
  plain('предВъзстановяване-20261201-030000.sqlite.gz', 'защитна'); age('предВъзстановяване-20261201-030000.sqlite.gz', 20);
  fs.writeFileSync(path.join(D, 'chuzhd.txt'), 'не е мой'); age('chuzhd.txt', 90);
  const r = sh(backups.backupAllSpec(cfg));
  assert.equal(r.code, 0, r.out);
  const files = ls().filter((n) => !/^(chatchat|panel)/.test(n));
  assert.deepEqual(files, ['chuzhd.txt', 'mnogo-20261225-030000.sql.gz.enc', 'sama-20261201-030000.sqlite.gz.enc', 'stara-20261220-030000.sql.gz.enc']);
  assert.equal(open('stara-20261220-030000.sql.gz.enc').stdout, 'стара база');
  const days = (Date.now() - fs.statSync(path.join(D, 'stara-20261220-030000.sql.gz.enc')).mtimeMs) / 86400000;
  assert.ok(days > 5.9, 'датата се пази, иначе срокът тръгва отначало');
});

// Машина без sqlite3: същите три команди през node:sqlite — пътят пак се изпълнява.
if (spawnSync('sqlite3', ['--version']).status !== 0) {
  fs.writeFileSync(path.join(BIN, 'sqlite3'), `#!/usr/bin/env node
const { DatabaseSync } = require('node:sqlite');
const [, , file, cmd] = process.argv;
const db = new DatabaseSync(file);
const m = /^\\.backup '(.+)'$/.exec(cmd);
if (m) db.exec("VACUUM INTO '" + m[1] + "'");
else if (cmd === '.tables') console.log(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map((r) => r.name).join(' '));
else for (const s of cmd.split(';').filter((x) => x.trim())) for (const r of db.prepare(s).all()) console.log(Object.values(r).join('|'));
`, { mode: 0o755 });
}
test('Б6: SQLite — снимка → преглед → възстановяване, през шифъра', () => {
  wipe();
  const db = path.join(ROOT, 'm.db');
  const q = (sql) => execFileSync('sqlite3', [db, sql], { encoding: 'utf8', env: { ...process.env, PATH: `${BIN}:${process.env.PATH}` } }).trim();
  q('CREATE TABLE t(x); INSERT INTO t VALUES (1);');
  assert.equal(sh(databases.sqliteDumpSpec(db)).code, 0);
  const [name] = ls();
  assert.match(name, /\.sqlite\.gz\.enc$/);
  assert.ok(backups.listDumps().some((d) => d.name === name && d.sealed));
  q('DELETE FROM t;');
  const pv = backups.previewSpecFor(name, path.join(D, name));
  const alt = (s) => ({ ...s, shell: s.shell.replaceAll(backups.RESTORE_PREVIEW_DIR, path.join(ROOT, 'restore')) });
  assert.notEqual(sh(alt(pv), { CSD_PANEL_KEY: 'greshen' }).code, 0, 'грешен ключ не минава');
  const p = sh(alt(pv));
  assert.equal(p.code, 0, p.out);
  const a = sh(alt(backups.restoreApplySpec(name, { path: db })));
  assert.equal(a.code, 0, a.out);
  assert.equal(q('SELECT count(*) FROM t;'), '1');
  const pre = ls().find((n) => n.startsWith('pre-restore-'));
  assert.match(pre, /\.enc$/, 'и защитната снимка е шифрована');
  assert.ok(backups.listDumps().some((d) => d.name === pre), 'и се вижда в списъка');
});

test('Б6: преглед на стара, нешифрована снимка още работи; отрязана — не', () => {
  wipe();
  plain('s-20261220-030000.sql.gz', 'x\n-- PostgreSQL database dump complete\n');
  plain('k-20261220-030000.sql.gz', 'x\nCREATE TABLE');
  const run = (n) => { const s = backups.previewSpecFor(n, path.join(D, n)); return sh({ shell: s.shell.replaceAll(backups.RESTORE_PREVIEW_DIR, path.join(ROOT, 'restore')) }); };
  assert.equal(run('s-20261220-030000.sql.gz').code, 0);
  const bad = run('k-20261220-030000.sql.gz');
  assert.notEqual(bad.code, 0);
  assert.match(bad.out, /отрязан/);
});

test('Б8: база, изчезнала от нощната снимка, вдига аларма при пресен най-нов файл', () => {
  wipe();
  const inv = new BackupInventory(cfg.paths.stateDir);
  const T = Date.now();
  const row = (base, ok = true) => ({ ok, kind: 'postgres', product: base, source: base + '-db', base });
  inv.absorb({ at: T - 5 * 86400000, rows: [row('rotta'), row('piuma')] });
  inv.absorb({ at: T - 3600000, rows: [row('piuma')] });
  const list = inv.missing(T, 2);
  assert.deepEqual(list.map((x) => x.base), ['rotta']);
  plain('piuma-20261226-030000.sql.gz', 'я'.repeat(3000));
  const al = backupChecks({ backups: {} }, null, T, inv).filter((c) => c.key === 'backup:db');
  assert.equal(al.length, 1);
  assert.match(al[0].detail, /rotta/);
  // Провалената е работа на алармата за графика — не се казва два пъти.
  inv.absorb({ at: T - 1000, rows: [row('piuma'), row('rotta', false)] });
  assert.deepEqual(inv.missing(T, 2), []);
  // Махнат продукт не вика вечно.
  inv.absorb({ at: T, rows: [row('piuma')] });
  assert.deepEqual(inv.missing(T + 15 * 86400000, 2).filter((x) => x.base === 'rotta'), []);
});

test('Б8: спрян docker не минава за „няма бази“', () => {
  wipe();
  fs.renameSync(path.join(BIN, 'docker'), path.join(BIN, 'docker.ok'));
  fs.writeFileSync(path.join(BIN, 'docker'), '#!/bin/bash\nexit 1\n', { mode: 0o755 });
  try {
    const r = sh(backups.backupAllSpec(cfg));
    assert.notEqual(r.code, 0);
    assert.match(r.out, /docker не отговори/);
  } finally {
    fs.renameSync(path.join(BIN, 'docker.ok'), path.join(BIN, 'docker'));
  }
});

test('Б8: сървър без нито един контейнер не гърми', () => {
  wipe();
  const r = sh(backups.backupAllSpec(cfg), { NO_DB: '1' });
  assert.equal(r.code, 0, r.out);
  assert.deepEqual(parseRun().rows, []);
});

test('Б11: голям архив минава цял през тръбите (без отрязване и без SIGPIPE)', () => {
  wipe();
  fs.rmSync(VOL, { recursive: true, force: true });
  fs.mkdirSync(VOL);
  const big = crypto.randomBytes(12e6);
  fs.writeFileSync(path.join(VOL, 'golyam.bin'), big);
  assert.equal(sh(volumes.volumeBackupSpec({ type: 'volume', name: 'uploads' })).code, 0);
  const [name] = ls();
  fs.writeFileSync(path.join(VOL, 'golyam.bin'), 'презаписан');
  const r = sh(volumes.volumeRestoreApplySpec(name));
  assert.equal(r.code, 0, r.out);
  assert.ok(fs.readFileSync(path.join(VOL, 'golyam.bin')).equals(big));
  const p = sh(volumes.volumeRestorePreviewSpec(name));
  assert.equal(p.code, 0, p.out);
});

test('Б9: пробата обикаля базите и помни провала на всяка', () => {
  wipe();
  for (const n of ['a-20261226-030000.sql.gz', 'b-20261225-030000.sql.gz', 'pre-restore-c-20261226-040000.sql.gz']) plain(n, 'я'.repeat(3000));
  age('b-20261225-030000.sql.gz', 1);
  const dir = fs.mkdtempSync(path.join(ROOT, 'dr-'));
  const st = new DrillStore(dir);
  const seen = [];
  for (let i = 0; i < 2; i++) { const s = drillSpec(st); seen.push(s.dumpName[0]); st.record({ ok: s.dumpName[0] === 'a', name: s.dumpName, output: 'x', code: 0 }); }
  assert.deepEqual(seen.sort(), ['a', 'b'], 'защитната снимка не се брои за база');
  const drillAlarm = () => backupChecks({ backups: {} }, st, Date.now(), null).find((c) => c.key === 'backup:drill');
  assert.match(drillAlarm().body, /b/);
  st.record({ ok: true, name: 'a-20261226-030000.sql.gz', output: '', code: 0 });
  assert.ok(drillAlarm(), 'успех на друга база не гаси провала');
  st.record({ ok: true, name: 'b-20261225-030000.sql.gz', output: '', code: 0 });
  assert.equal(drillAlarm(), undefined);
  assert.equal(st.due(30), false);
  assert.equal(st.due(30, Date.now() + 31 * 86400000), true);
});

test('Б10: копието извън сървъра се разпознава и се следи', () => {
  const now = Date.now();
  const show = (exit, extra = '') => parseShowBlocks(`Id=offsite-backup.service\nLoadState=loaded\nActiveState=inactive\nResult=success\nExecMainStatus=0\nExecMainExitTimestamp=@${Math.floor(exit / 1000)}\n${extra}`);
  const fresh = offsiteState({ units: show(now - 3600000), envFile: true, remembered: {}, now });
  assert.equal(fresh.configured, true);
  assert.equal(fresh.stale, false);
  assert.equal(offsiteState({ units: show(now - 3 * 86400000), envFile: true, remembered: {}, now }).stale, true);
  // След рестарт systemd е забравил — помним ние.
  const boot = parseShowBlocks('Id=offsite-backup.service\nLoadState=loaded\nActiveState=inactive\nResult=success\nExecMainExitTimestamp=\n');
  assert.equal(offsiteState({ units: boot, envFile: true, remembered: { 'offsite-backup.service': now - 7200000 }, now }).stale, false);
  const none = offsiteState({ units: parseShowBlocks('Id=offsite-backup.service\nLoadState=not-found\n'), envFile: false, remembered: {}, now });
  assert.equal(none.configured, false);
  assert.deepEqual(offsiteFindings({ offsite: true }), []);
  assert.equal(offsiteFindings({}).length, 1);
});

test('Б11: том → шифрован архив → връщане; счупен архив не изпразва целта', () => {
  wipe();
  fs.rmSync(VOL, { recursive: true, force: true });
  fs.mkdirSync(VOL);
  fs.writeFileSync(path.join(VOL, 'snimka.jpg'), 'пиксели');
  const b = sh(volumes.volumeBackupSpec({ type: 'volume', name: 'uploads' }));
  assert.equal(b.code, 0, b.out);
  const [name] = ls();
  assert.match(name, /^vol-uploads-.*\.tar\.gz\.enc$/);
  fs.writeFileSync(path.join(VOL, 'nov.jpg'), 'след снимката');
  const bad = sh(volumes.volumeRestoreApplySpec(name), { CSD_PANEL_KEY: 'greshen' });
  assert.notEqual(bad.code, 0);
  assert.deepEqual(fs.readdirSync(VOL).sort(), ['nov.jpg', 'snimka.jpg'], 'нищо живо не е пипнато');
  // Провал насред връщането (пълен диск): целта вече е празна → връща се защитната снимка.
  fs.writeFileSync(path.join(ROOT, 'provali'), '');
  const back = sh(volumes.volumeRestoreApplySpec(name));
  assert.notEqual(back.code, 0);
  assert.match(back.out, /старото състояние е върнато/);
  assert.deepEqual(fs.readdirSync(VOL).sort(), ['nov.jpg', 'snimka.jpg']);
  const ok = sh(volumes.volumeRestoreApplySpec(name));
  assert.equal(ok.code, 0, ok.out);
  assert.deepEqual(fs.readdirSync(VOL), ['snimka.jpg']);
  assert.ok(volumes.listVolumeArchives().some((x) => x.preRestore));
  assert.equal(sh(volumes.volumeRestorePreviewSpec(name)).code, 0);
});

const alt = (s) => ({ ...s, shell: s.shell.replaceAll(backups.RESTORE_PREVIEW_DIR, path.join(ROOT, 'restore')) });
const freshVol = () => {
  wipe();
  for (const n of fs.readdirSync(D)) fs.rmSync(path.join(D, n));
  fs.rmSync(VOL, { recursive: true, force: true });
  fs.mkdirSync(VOL);
  fs.rmSync(path.join(ROOT, 'docker.log'), { force: true });
  fs.writeFileSync(path.join(VOL, 'a.txt'), 'от архива');
  assert.equal(sh(volumes.volumeBackupSpec({ type: 'volume', name: 'uploads' })).code, 0);
  fs.writeFileSync(path.join(VOL, 'a.txt'), 'живото');
  return ls()[0];
};
const live = () => fs.readdirSync(VOL).map((n) => fs.readFileSync(path.join(VOL, n), 'utf8'));
const dockerLog = () => { try { return fs.readFileSync(path.join(ROOT, 'docker.log'), 'utf8').trim().split('\n'); } catch { return []; } };
const until = async (fn) => { for (let i = 0; i < 100 && !fn(); i++) await new Promise((r) => setTimeout(r, 50)); assert.ok(fn(), 'не дочаках'); };

test('Б12: отрязан дъмп не стига до базата; COMMIT е само след целия файл', () => {
  wipe();
  plain('s-20261220-030000.sql.gz', 'CREATE TABLE t();\n');
  const spec = alt(backups.restoreApplySpec('s-20261220-030000.sql.gz', { container: 'chat-db', database: 'chatchat' }));
  const src = path.join(ROOT, 'restore', 's-20261220-030000.sql');
  fs.mkdirSync(path.dirname(src), { recursive: true });
  const seen = path.join(ROOT, 'psql.in');
  fs.rmSync(seen, { force: true });
  fs.writeFileSync(src, 'CREATE TABLE t();\nCOPY t FROM stdin;\n1');
  const bad = sh(spec);
  assert.notEqual(bad.code, 0);
  assert.match(bad.out, /отрязан/);
  assert.equal(fs.existsSync(seen), false, 'psql изобщо не е пуснат');
  assert.deepEqual(ls().filter((n) => n.startsWith('pre-restore')), [], 'отказът е преди всичко друго');
  fs.writeFileSync(src, 'CREATE TABLE t();\n-- PostgreSQL database dump complete\n');
  const ok = sh(spec);
  assert.equal(ok.code, 0, ok.out);
  assert.match(fs.readFileSync(seen, 'utf8'), /^BEGIN;\nCREATE[\s\S]*complete\nCOMMIT;\n$/);
  // Четенето спира по средата (диск, убит процес): няма COMMIT и задачата е провал.
  fs.writeFileSync(path.join(BIN, 'cat'), `#!/bin/bash\nif [ "$1" = "${src}" ]; then head -c 9 "$1"; exit 1; fi\nexec /bin/cat "$@"\n`, { mode: 0o755 });
  try {
    assert.notEqual(sh(spec).code, 0);
    assert.doesNotMatch(fs.readFileSync(seen, 'utf8'), /COMMIT/);
  } finally { fs.rmSync(path.join(BIN, 'cat')); }
});

test('Б13: „Убий“ насред връщането връща старото и пуска продукта', async () => {
  const name = freshVol();
  fs.writeFileSync(path.join(ROOT, 'visi'), '');
  const env = { PATH: process.env.PATH };
  process.env.PATH = `${BIN}:${env.PATH}`;
  try {
    const jobs = new Jobs();
    jobs.panelKey = () => KEY;
    const j = jobs.start(volumes.volumeRestoreApplySpec(name, { containers: ['app'] }));
    await until(() => fs.existsSync(path.join(ROOT, 'prazno')));
    fs.rmSync(path.join(ROOT, 'prazno'));
    assert.deepEqual(volumes.restoreChecks(D), [], 'вървящата задача не е авария');
    jobs.kill(j.id, 'x');
    await until(() => jobs.get(j.id).endedAt);
    await new Promise((r) => setTimeout(r, 50));
    assert.match(jobs.get(j.id).output, /старото състояние е върнато/);
    assert.deepEqual(live(), ['живото']);
    assert.deepEqual(dockerLog(), ['stop app', 'start app']);
    assert.deepEqual(volumes.restoreChecks(D), []);

    // SIGKILL: нищо не може да се върне само, но следата остава и вдига аларма.
    fs.writeFileSync(path.join(ROOT, 'visi'), '');
    const k = jobs.start(volumes.volumeRestoreApplySpec(name, { containers: ['app'] }));
    await until(() => fs.existsSync(path.join(ROOT, 'prazno')));
    fs.rmSync(path.join(ROOT, 'prazno'));
    jobs.get(k.id).signal('SIGKILL');
    await until(() => jobs.get(k.id).endedAt);
    await until(() => volumes.restoreChecks(D).length === 1);
    const [al] = volumes.restoreChecks(D);
    assert.equal(al.severity, 'critical');
    assert.match(al.detail, /том uploads ← pre-restore-vol-uploads-.*app/);
    // Пътят, който алармата сочи: връща се защитната снимка и следата изчезва.
    const pre = /pre-restore-vol-\S+/.exec(al.detail)[0];
    assert.equal(sh(volumes.volumeRestoreApplySpec(pre)).code, 0);
    assert.deepEqual(live(), ['живото']);
    assert.deepEqual(volumes.restoreChecks(D), []);
  } finally { process.env.PATH = env.PATH; }
});

test('Б13: контейнер, който не спира → нищо не се пипа; провален откат → нищо не тръгва', () => {
  const name = freshVol();
  fs.writeFileSync(path.join(ROOT, 'nespira'), '');
  const r = sh(volumes.volumeRestoreApplySpec(name, { containers: ['app'] }));
  fs.rmSync(path.join(ROOT, 'nespira'));
  assert.notEqual(r.code, 0);
  assert.match(r.out, /не спря/);
  assert.deepEqual(live(), ['живото']);
  assert.ok(dockerLog().includes('start app'), 'пуска се пак');

  fs.rmSync(path.join(ROOT, 'docker.log'));
  fs.writeFileSync(path.join(ROOT, 'provali'), 'vinagi');
  const f = sh(volumes.volumeRestoreApplySpec(name, { containers: ['app'] }));
  fs.rmSync(path.join(ROOT, 'provali'));
  assert.notEqual(f.code, 0);
  assert.match(f.out, /откатът се провали/);
  assert.deepEqual(dockerLog(), ['stop app'], 'продуктът не тръгва върху празен том');
  assert.equal(volumes.restoreChecks(D).length, 1);
});

test('Б14: провал насред копието не пипа живата SQLite база', () => {
  wipe();
  const db = path.join(ROOT, 'zhiva.db');
  const q = (sql) => execFileSync('sqlite3', [db, sql], { encoding: 'utf8', env: { ...process.env, PATH: `${BIN}:${process.env.PATH}` } }).trim();
  q('CREATE TABLE t(x); INSERT INTO t VALUES (1);');
  assert.equal(sh(databases.sqliteDumpSpec(db)).code, 0);
  const [name] = ls();
  q('INSERT INTO t VALUES (2);');
  assert.equal(sh(alt(backups.previewSpecFor(name, path.join(D, name)))).code, 0);
  fs.chmodSync(db, 0o640);
  const link = path.join(ROOT, 'vrazka.db');
  fs.symlinkSync(db, link);
  const spec = alt(backups.restoreApplySpec(name, { path: link }));
  // Две повреди: копие, което гърми, и копие, което излиза късо, но „успешно“.
  for (const code of [1, 0]) {
    fs.writeFileSync(path.join(BIN, 'cp'), `#!/bin/bash\nhead -c 5 "$1" > "$2"; exit ${code}\n`, { mode: 0o755 });
    const r = sh(spec);
    fs.rmSync(path.join(BIN, 'cp'));
    assert.notEqual(r.code, 0);
    assert.equal(q('SELECT count(*) FROM t;'), '2', 'живото е цяло');
    assert.deepEqual(fs.readdirSync(ROOT).filter((n) => n.includes('restore-new')), [], 'без остатъци');
  }
  const ok = sh(spec);
  assert.equal(ok.code, 0, ok.out);
  assert.equal(q('SELECT count(*) FROM t;'), '1');
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'връзката остава връзка');
  assert.equal(fs.statSync(db).mode & 0o777, 0o640);
});

test('Б15: пет провалени нощи не изтриват добрите архиви на панела', async () => {
  wipe();
  const { panelBackupLines } = await import('../src/panelbackup.js');
  const { sealLib } = await import('../src/seal.js');
  const etc = path.dirname((await import('../src/config.js')).CONFIG_PATH);
  const lines = (tar) => ['set -uo pipefail', ...sealLib(D), 'rc=0', tar, ...panelBackupLines(cfg).map((l) => l.replace(JSON.stringify(etc), '/')), 'exit $rc'].join('\n');
  for (let i = 1; i <= 5; i++) { fs.writeFileSync(path.join(D, `panel-local-2026122${i}-030000.tar.gz.enc`), 'добър'); }
  for (let i = 1; i <= 5; i++) {
    // Половин архив + изход 2: gzip е валиден, съдържанието — не.
    const r = sh({ shell: `TS=2026123${i}-030000\n` + lines('tar() { echo половин | gzip; return 2; }') });
    assert.notEqual(r.code, 0);
  }
  assert.deepEqual(ls().map((n) => n.slice(12, 20)), ['20261221', '20261222', '20261223', '20261224', '20261225']);
  // Файл, сменен по време на четенето (изход 1), не е провал: state папката е жива.
  const ok = sh({ shell: 'TS=20261231-030000\n' + lines('tar() { echo цял | gzip; return 1; }') });
  assert.equal(ok.code, 0, ok.out);
  assert.equal(ls().length, 5, 'пазят се последните пет');
});

test('Б16: образ с „postgres“ само в тага и контейнер без сървър не са бази', () => {
  wipe();
  const r = sh(backups.backupAllSpec(cfg));
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /umami/);
  assert.match(r.out, /erp-backup-1: в него няма сървър/, 'пропускането се вижда');
  assert.equal(databases.isPgImage('ghcr.io/umami-software/umami:postgresql-latest'), false);
  assert.equal(databases.isPgImage('postgres:16-alpine@sha256:72'), true);
  assert.equal(databases.isPgImage('registry:5000/pgvector/pgvector:pg16'), true);
  assert.equal(databases.isPgImage('quay.io/prometheuscommunity/postgres-exporter:v0.2'), false);
});

test('Б17: ръчната снимка на staging не минава за продукцията; остатъците се чистят', () => {
  wipe();
  assert.equal(sh(databases.postgresDumpSpec({ container: 'chat-st-db', database: 'chatchat' })).code, 0);
  assert.equal(sh(databases.postgresDumpSpec({ container: 'chat-db', database: 'chatchat' })).code, 0);
  assert.deepEqual(backups.listDumps().map((d) => d.base).sort(), ['chatchat', 'chatchat-staging.chatchat']);
  for (const [n, days] of [['x_db-20261201-030000.sqlite', 2], ['x-20261201-030000.sql.gz.enc.part', 2], ['syasha-20261226-030000.sqlite', 0]]) { fs.writeFileSync(path.join(D, n), 'чиста база'); age(n, days); }
  assert.equal(sh(backups.backupAllSpec(cfg)).code, 0);
  assert.deepEqual(ls().filter((n) => /\.(sqlite|part)$/.test(n)), ['syasha-20261226-030000.sqlite'], 'вървящата снимка не се пипа');
});
