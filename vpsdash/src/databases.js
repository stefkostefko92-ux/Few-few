// Бази — откриване, размери, здраве и снимки (dump). Продуктите тук ползват
// SQLite (medqr, vizitka, CSPos, Nexus) и PostgreSQL в Docker (zabobovdol,
// supreme, eternaltouch, linketto).
//
// Всичко е САМО ЧЕТЕНЕ + dump. Никакво писане/DROP от панела — за заявки има
// терминал, а правилото на репото е read-only достъп до бази (skill db-readonly).
import fs from 'node:fs';
import path from 'node:path';
import { run } from './exec.js';
import { sealLib } from './seal.js';

const SQLITE_SPOTS = [
  { product: 'medqr', file: '/opt/medqr/data/medqr.sqlite' },
  { product: 'vizitka', file: '/opt/vizitka/data/vizitka.db' },
  { product: 'nexus', file: '/opt/nexus/state/data/nexus.db' },
];

export async function databasesOverview() {
  return {
    sqlite: await sqliteOverview(),
    postgres: await postgresOverview(),
  };
}

async function sqliteOverview() {
  const out = [];
  const seen = new Set();
  const candidates = [...SQLITE_SPOTS];
  // Допълнително: всякакви .db/.sqlite в data папките на ВСЕКИ продукт под /opt.
  // Затвореният списък изоставаше от реалността: panev (/opt/panev/data/panev.db)
  // липсваше и таблото казваше „Няма данни" на сървър със SQLite база в продукция.
  // Обхождането е плитко (едно ниво под /opt, таван 60) — само имена, нищо не се чете.
  const dirs = ['/opt/medqr/data', '/opt/vizitka/data', '/opt/nexus/state/data', '/opt/cspos/data'];
  try {
    for (const d of fs.readdirSync('/opt', { withFileTypes: true }).slice(0, 60)) {
      if (!d.isDirectory() || d.name === 'few-few') continue;
      dirs.push(`/opt/${d.name}/data`, `/opt/${d.name}/state/data`);
    }
  } catch {
    /* няма /opt — нищо за добавяне */
  }
  for (const dir of [...new Set(dirs)]) {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (/\.(db|sqlite3?)$/.test(f)) candidates.push({ product: dir.split('/')[2] || path.basename(path.dirname(dir)), file: path.join(dir, f) });
      }
    } catch {
      /* няма такава папка на този VPS */
    }
  }
  for (const c of candidates) {
    if (seen.has(c.file)) continue;
    seen.add(c.file);
    let st;
    try {
      st = fs.statSync(c.file);
    } catch {
      continue;
    }
    // WAL файловете също заемат място — показваме сумата.
    let walBytes = 0;
    for (const suffix of ['-wal', '-shm']) {
      try {
        walBytes += fs.statSync(c.file + suffix).size;
      } catch {
        /* няма WAL */
      }
    }
    out.push({
      product: c.product,
      file: c.file,
      sizeBytes: st.size,
      walBytes,
      mtime: st.mtime.toISOString(),
    });
  }
  return out;
}

export async function sqliteCheck(file) {
  const f = assertSqlite(file);
  const [integrity, tables] = await Promise.all([
    run('sqlite3', [f, 'PRAGMA integrity_check;'], { timeout: 60000 }),
    run('sqlite3', [f, "SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;"], { timeout: 20000 }),
  ]);
  return {
    file: f,
    integrity: integrity.ok ? integrity.stdout.trim() : integrity.stderr.trim() || 'sqlite3 недостъпен',
    ok: integrity.ok && /^ok$/im.test(integrity.stdout.trim()),
    tables: tables.ok ? tables.stdout.split('\n').filter(Boolean) : [],
  };
}

function assertSqlite(file) {
  const full = path.resolve(String(file || ''));
  if (!/\.(db|sqlite3?)$/.test(full)) throw Object.assign(new Error('Не е SQLite файл'), { status: 400 });
  // Пътят влиза в shell низ при dump → нула метазнаци. Разширението и
  // съществуването НЕ стигат: файл на име `x";touch /tmp/pwned;echo ".db`
  // изкача от кавичките (а панелът може сам да създаде такъв файл).
  if (!/^[\w./@ +-]+$/.test(full)) {
    throw Object.assign(new Error('Пътят съдържа непозволени знаци'), { status: 400 });
  }
  if (!fs.existsSync(full)) throw Object.assign(new Error('Няма такъв файл'), { status: 400 });
  return full;
}

// Postgres обикновено върви в Docker контейнер — питаме през docker exec.
// По името на образа, БЕЗ тага: `umami:postgresql-latest` е приложение, не база, а
// износителят на метрики носи „postgres" в името си. Същото правило е и в backups.js.
export function isPgImage(image) {
  const name = String(image || '').split('/').pop().replace(/[:@].*$/, '');
  return /postgres|pgvector|postgis/i.test(name) && !/exporter/i.test(name);
}

async function postgresOverview() {
  const ps = await run('docker', ['ps', '--format', '{{json .}}'], { timeout: 15000 });
  if (!ps.ok) return { available: false, instances: [] };
  const containers = ps.stdout
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((c) => c && isPgImage(c.Image));

  const instances = [];
  for (const c of containers) {
    // Кой е суперпотребителят се ПИТА контейнера. Официалният образ прави
    // `initdb --username="$POSTGRES_USER"`, значи роля „postgres" няма да има
    // никъде при нас (zabobovdol / bot / eternaltouch) — а заковано „-U postgres"
    // прави секцията „Бази" вечно празна, без нито едно обяснение.
    const who = await run('docker', ['exec', c.ID, 'printenv', 'POSTGRES_USER'], { timeout: 8000 });
    const pgUser = (who.ok && who.stdout.trim()) || 'postgres';
    const sizes = await run(
      'docker',
      [
        'exec',
        c.ID,
        'psql',
        '-U',
        pgUser,
        // Без `-d` psql търси база на ИМЕТО на потребителя — при POSTGRES_DB ≠
        // POSTGRES_USER (sklad, erp) такава няма и инстанцията изглежда недостъпна.
        '-d',
        'postgres',
        '-At',
        '-F',
        '|',
        '-c',
        'SELECT datname, pg_database_size(datname), numbackends FROM pg_database JOIN pg_stat_database USING (datname) WHERE datistemplate = false ORDER BY 2 DESC;',
      ],
      { timeout: 20000 }
    );
    instances.push({
      container: c.Names,
      id: c.ID,
      image: c.Image,
      status: c.Status,
      pgUser, // видимо в панела: „с кой потребител го питаме" е първият въпрос при провал
      reachable: sizes.ok,
      databases: sizes.ok
        ? sizes.stdout
            .split('\n')
            .filter(Boolean)
            .map((l) => {
              const [name, bytes, conns] = l.split('|');
              return { name, sizeBytes: Number(bytes) || 0, connections: Number(conns) || 0 };
            })
        : [],
      error: sizes.ok ? null : (sizes.stderr || '').trim().slice(0, 200),
    });
  }
  return { available: true, instances };
}

// ── Снимки (dump) ─────────────────────────────────────────────────────────────
// `CSD_DUMP_DIR` е само за тестове (`test/shellspec.test.js` сглобява истински
// скриптове срещу временна папка); на сървъра пътят е фиксиран.
export const DUMP_DIR = process.env.CSD_DUMP_DIR || '/opt/few-few/shared/db-dumps';

export function sqliteDumpSpec(file) {
  const f = assertSqlite(file);
  const name = path.basename(f).replace(/\W+/g, '_');
  return {
    title: `SQLite снимка · ${path.basename(f)}`,
    shell: [
      'set -uo pipefail',
      ...sealLib(DUMP_DIR),
      `out="$D/${name}-$(date +%Y%m%d-%H%M%S).sqlite.gz.enc"`,
      `dump_sqlite "${f}" "$out" && ls -lh "$out"`,
    ].join('\n'),
    needsKey: true,
    exclusive: 'backup',
    timeoutMs: 30 * 60 * 1000,
  };
}

export function postgresDumpSpec({ container, database }) {
  if (!/^[\w.-]{1,64}$/.test(String(container || ''))) {
    throw Object.assign(new Error('Невалиден контейнер'), { status: 400 });
  }
  if (!/^[\w-]{1,63}$/.test(String(database || ''))) {
    throw Object.assign(new Error('Невалидно име на база'), { status: 400 });
  }
  return {
    title: `pg_dump · ${database}`,
    // Потребителят се чете от контейнера: официалният образ прави
    // `initdb --username="$POSTGRES_USER"`, значи роля „postgres" няма да
    // съществува в нито един наш стек (zabobovdol / bot / eternaltouch).
    shell: [
      'set -uo pipefail',
      ...sealLib(DUMP_DIR),
      `PGU=$(docker exec ${container} printenv POSTGRES_USER 2>/dev/null || echo postgres)`,
      `proj=$(docker inspect -f '{{index .Config.Labels "com.docker.compose.project"}}' ${container} 2>/dev/null || true)`,
      `out="$D/$(pg_name "\${proj:-${container}}" ${database})-$(date +%Y%m%d-%H%M%S).sql.gz.enc"`,
      `dump_pg ${container} "$PGU" ${database} "$out" && ls -lh "$out"`,
    ].join('\n'),
    needsKey: true,
    exclusive: 'backup',
    timeoutMs: 60 * 60 * 1000,
  };
}
