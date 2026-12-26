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
  inspect) printf '%s\\n' '/chat-db|pgvector/pgvector:pg16|chatchat' '/chat-st-db|pgvector/pgvector:pg16|chatchat-staging' '/exp|prometheuscommunity/postgres-exporter|chatchat' ;;
  exec) shift; [ "$1" = -i ] && shift; c=$1; shift
    case "$1" in
      printenv) echo app ;;
      psql) echo chatchat ;;
      pg_dump) echo "-- PostgreSQL database dump"; echo "данни на $c"; [ -n "\${CUT:-}" ] || printf -- '--\\n-- PostgreSQL database dump complete\\n--\\n\\n\\\\unrestrict x\\n' ;;
    esac ;;
  run) shift; w=""; while [ $# -gt 0 ]; do case "$1" in --rm|-i) shift ;; -v) shift 2 ;; alpine) shift; break ;; *) shift ;; esac; done
    if [ "$1" = tar ]; then tar czf - -C ${VOL} .; elif [ -f ${ROOT}/provali ]; then rm ${ROOT}/provali; find ${VOL} -mindepth 1 -delete; exit 1; else find ${VOL} -mindepth 1 -delete && tar xzf - -C ${VOL}; fi ;;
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
