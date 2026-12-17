import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readdirSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * deploy/backup.sh (SPEC инв. 35): без ключ не тръгва, шифрова с AES-256, при грешка не оставя половин файл и
 * пази 14 дни. `docker` е подменен със скрипт, който пише известни байтове — истинският контейнер не трябва.
 */
const SCRIPT = resolve('deploy/backup.sh');
const hasGpg = spawnSync('gpg', ['--version']).status === 0;
const skip = !hasGpg && 'нужен е gpg';

function sandbox(dockerExit = 0) {
  const root = mkdtempSync(join(tmpdir(), 'rotta-backup-'));
  const bin = join(root, 'bin');
  const shared = join(root, 'shared');
  spawnSync('mkdir', ['-p', bin, shared]);
  // „docker compose exec -T db pg_dump …“ → байтове по аргументите; изходът е 1, когато се иска провал.
  writeFileSync(
    join(bin, 'docker'),
    `#!/usr/bin/env bash\nprintf 'DATA:%s' "$5"\nexit ${dockerExit}\n`,
  );
  chmodSync(join(bin, 'docker'), 0o755);
  const dir = join(shared, 'backups');
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH ?? ''}`,
    ROTTA_SHARED: shared,
    ROTTA_BACKUP_DIR: dir,
    GNUPGHOME: mkdtempSync(join(tmpdir(), 'rotta-gpg-')),
  };
  const run = () => spawnSync('bash', [SCRIPT], { env, encoding: 'utf8' });
  return { shared, dir, env, run, pass: join(shared, 'backup.pass') };
}

test('35: без ключ или с ключ, който не е 600 → отказ и нищо на диска', { skip }, () => {
  const s = sandbox();
  const none = s.run();
  assert.equal(none.status, 1);
  assert.match(none.stderr, /backup\.pass/);
  writeFileSync(s.pass, 'secret-phrase-for-test');
  chmodSync(s.pass, 0o644);
  const open = s.run();
  assert.equal(open.status, 1);
  assert.match(open.stderr, /mode 600/);
  assert.throws(() => readdirSync(s.dir), 'папката за бекъп не се създава');
});

test(
  '35: базата и файловете — шифровани, разшифроват се със същия ключ; старите над 14 дни се трият',
  { skip },
  () => {
    const s = sandbox();
    writeFileSync(s.pass, 'secret-phrase-for-test');
    chmodSync(s.pass, 0o600);
    spawnSync('mkdir', ['-p', s.dir]);
    const old = join(s.dir, 'rotta-db-20200101-000000.dump.gpg');
    const recent = join(s.dir, 'rotta-db-20990101-000000.dump.gpg');
    writeFileSync(old, 'x');
    writeFileSync(recent, 'y');
    const past = new Date(Date.now() - 20 * 86_400_000);
    utimesSync(old, past, past);
    const r = s.run();
    assert.equal(r.status, 0, r.stderr);
    const files = readdirSync(s.dir).sort();
    assert.ok(!files.includes('rotta-db-20200101-000000.dump.gpg'), 'над 14 дни — изтрит');
    assert.ok(files.includes('rotta-db-20990101-000000.dump.gpg'), 'пресният остава');
    assert.ok(!files.some((f) => f.endsWith('.partial')));
    const db = files.find(
      (f) => /^rotta-db-\d{8}-\d{6}\.dump\.gpg$/.test(f) && !f.startsWith('rotta-db-2099'),
    );
    const media = files.find((f) => /^rotta-media-\d{8}-\d{6}\.tar\.gpg$/.test(f));
    assert.ok(db && media, files.join(','));
    const dec = (f: string) =>
      spawnSync(
        'gpg',
        [
          '--batch',
          '--quiet',
          '--pinentry-mode',
          'loopback',
          '--passphrase-file',
          s.pass,
          '-d',
          join(s.dir, f),
        ],
        { env: s.env, encoding: 'utf8' },
      );
    assert.equal(dec(db).stdout, 'DATA:pg_dump');
    assert.equal(dec(media).stdout, 'DATA:tar');
    const raw = spawnSync('cat', [join(s.dir, db)], { encoding: 'latin1' }).stdout;
    assert.ok(!raw.includes('DATA:pg_dump'), 'на диска няма отворен текст');
    const wrong = join(s.shared, 'wrong.pass');
    writeFileSync(wrong, 'another-phrase');
    const bad = spawnSync(
      'gpg',
      [
        '--batch',
        '--quiet',
        '--pinentry-mode',
        'loopback',
        '--passphrase-file',
        wrong,
        '-d',
        join(s.dir, db),
      ],
      { env: s.env, encoding: 'utf8' },
    );
    assert.notEqual(bad.status, 0, 'друг ключ не отваря бекъпа');
  },
);

test('35: pg_dump пада → изход 1, без половин файл и без готов бекъп', { skip }, () => {
  const s = sandbox(1);
  writeFileSync(s.pass, 'secret-phrase-for-test');
  chmodSync(s.pass, 0o600);
  const r = s.run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /pg_dump/);
  assert.deepEqual(readdirSync(s.dir), []);
});
