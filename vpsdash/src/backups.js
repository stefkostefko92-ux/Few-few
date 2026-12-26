// Бекъпи — вече не само изброяване: панелът реално ПУСКА снимки и проверката на
// restic хранилището (tools/vps/backup-verify.sh от текущия release).
//
// Правилото на VPS-аджията: бекъп ≠ restore-tested. Затова „провери“ е отделно
// действие (restic check + пробно възстановяване), не просто „бекъпът мина“.
import fs from 'node:fs';
import path from 'node:path';
import { DUMP_DIR } from './databases.js';
import { panelBackupLines } from './panelbackup.js';
import { sealLib, sealOldLines, pruneLines, openCmd, isSealed, SWEEP_LEFTOVERS } from './seal.js';

// САМО дъмпове на бази. Архивите на томове (`vol-*`/`dir-*`) живеят в същата
// папка, но не са снимки на база: ако попаднат тук, „най-новият бекъп" става
// tar.gz, `assertDumpName` го отхвърля и планираната проба се проваля ВЕЧНО с
// критична аларма. Освен това един том-архив „подмладява" бекъпа на базата и
// гаси алармата за остарял дъмп — точно обратното на смисъла ѝ.
export function listDumps(limit = 100) {
  try {
    return fs
      .readdirSync(DUMP_DIR)
      .filter((name) => DUMP_RX.test(name))
      .map((name) => {
        const st = fs.statSync(path.join(DUMP_DIR, name));
        return { name, base: baseOf(name), sealed: isSealed(name), sizeBytes: st.size, mtime: st.mtime.toISOString() };
      })
      .sort((a, b) => b.mtime.localeCompare(a.mtime))
      .slice(0, limit);
  } catch {
    return [];
  }
}

// Името на базата в снимката — всичко преди датата. Защитните снимки („преди
// възстановяване") не са бекъп на базата и нямат такова.
export function baseOf(name) {
  if (String(name).startsWith('pre-restore-')) return null;
  return /^(.+)-\d{8}-\d{6}\.(?:sqlite|sql)\.gz(?:\.enc)?$/.exec(name)?.[1] || null;
}

// Снимка на ВСИЧКИ намерени бази с едно действие (SQLite + Postgres в Docker).
// Шифрована (seal.js); списъкът на намереното отива в `.last-run.tsv` (backupinv.js).
export function backupAllSpec(cfg = null) {
  const script = [
    'set -uo pipefail',
    ...sealLib(DUMP_DIR),
    SWEEP_LEFTOVERS,
    'TS=$(date +%Y%m%d-%H%M%S)',
    'rc=0',
    'RUN="$D/.last-run.tsv"; : > "$RUN.part"',
    "rec() { printf '%s\\t%s\\t%s\\t%s\\t%s\\n' \"$@\" >> \"$RUN.part\"; }", // състояние · вид · стек · източник · име
    'echo "▸ SQLite бази…"',
    // Същото откриване като таба „Бази" (databases.js): всяка data папка под /opt.
    // Затвореният списък (medqr, vizitka, nexus) пропускаше panev — онлайн магазин
    // с поръчки — и нощният бекъп минаваше „зелен", без базата му изобщо да влезе.
    // Името носи продукта, ако файлът не го носи сам (две `app.db` не бива да се
    // презапишат в един и същ час); познатите имена остават каквито бяха.
    'declare -A seen=()',
    'for db in /opt/medqr/data/medqr.sqlite /opt/*/data/*.db /opt/*/data/*.sqlite /opt/*/data/*.sqlite3 /opt/*/state/data/*.db; do',
    '  [ -f "$db" ] || continue',
    '  case "$db" in /opt/few-few/*) continue ;; esac',
    '  [ -n "${seen[$db]:-}" ] && continue; seen[$db]=1',
    '  product=$(echo "$db" | cut -d/ -f3); base=$(basename "$db")',
    '  case "$base" in "$product"*) ;; *) base="$product-$base" ;; esac',
    '  name=$(printf %s "$base" | tr -c "A-Za-z0-9._-" "_")',
    '  if dump_sqlite "$db" "$D/$name-$TS.sqlite.gz.enc"; then echo "  ✔ $db"; rec ok sqlite "$product" "$db" "$name"',
    '  else echo "  ✘ $db"; rec fail sqlite "$product" "$db" "$name"; rc=1; fi',
    'done',
    'echo "▸ PostgreSQL в Docker…"',
    'if ! command -v docker >/dev/null; then echo "  (няма docker — пропускам)"',
    // Мълчащ docker не значи „нула бази": без тази проверка нощта минаваше зелена.
    'elif ! IDS=$(docker ps -q); then echo "  ✘ docker не отговори"; rc=1',
    // Образът се чете от СЪЗДАВАНЕТО на контейнера. `docker ps` показва голо ID, щом
    // тагът е преместен (теглен по-нов pgvector:pg16), и базата тихо отпадаше.
    'elif [ -n "$IDS" ] && ! CT=$(docker inspect -f \'{{.Name}}|{{.Config.Image}}|{{index .Config.Labels "com.docker.compose.project"}}|{{.Path}}\' $IDS); then echo "  ✘ docker не отговори"; rc=1',
    'else',
    "  while IFS='|' read -r c img proj entry; do",
    '    c=${c#/}',
    // Само името, без тага (isPgImage в databases.js): `umami:postgresql-latest` е
    // приложение и проваляше нощта всяка нощ.
    '    img=${img##*/}; img=${img%%[:@]*}',
    '    case "$img" in *exporter*) continue ;; *postgres*|*pgvector*|*postgis*) ;; *) continue ;; esac',
    '    proj=${proj:-$c}',
    // Услугите `backup` на zabobovdol и erp ползват същия образ само заради pg_dump. Пита се
    // местният сокет: с PGHOST в средата отговаря чуждата база. Пропускането се вижда.
    '    if [ "${entry##*/}" != docker-entrypoint.sh ] && ! docker exec "$c" pg_isready -q -h /var/run/postgresql </dev/null >/dev/null 2>&1; then echo "  ○ $c: в него няма сървър на база, пропускам"; continue; fi',
    // Суперпотребителят се КАЗВА $POSTGRES_USER, не „postgres". Официалният образ
    // прави `initdb --username="$POSTGRES_USER"`, а нашите стекове го задават:
    // zabobovdol, bot (Supreme), eternaltouch. Заковано „-U postgres" значи
    // „role postgres does not exist" → празен списък бази → вътрешният цикъл не
    // се върти → rc остава 0 → задачата рапортува УСПЕХ с празна секция. Тоест
    // трите ни Postgres бази не се бекъпваха ИЗОБЩО, а панелът рисуваше зелено.
    '    PGU=$(docker exec "$c" printenv POSTGRES_USER 2>/dev/null </dev/null || echo postgres)',
    // `-d postgres` е ЗАДЪЛЖИТЕЛНО: без него psql се свързва с база на ИМЕТО НА
    // ПОТРЕБИТЕЛЯ. Стек с POSTGRES_USER=sklad_user и POSTGRES_DB=sklad няма база
    // „sklad_user" → FATAL → „psql не отговори" → базите му НЕ СЕ БЕКЪПВАХА (живо:
    // sklad и erp, от инсталирането им), а задачата падаше с код 1 всяка нощ.
    // `postgres` е служебната база, която initdb създава винаги.
    '    dbs=$(docker exec "$c" psql -U "$PGU" -d postgres -At -c "SELECT datname FROM pg_database WHERE datistemplate = false AND datname <> \'postgres\';" </dev/null) || { echo "  ✘ $c: psql не отговори (потребител $PGU)"; rec fail postgres "$proj" "$c" ""; rc=1; continue; }',
    '    [ -n "$dbs" ] || { echo "  ✘ $c: нула бази (потребител $PGU) — това не е успех"; rec fail postgres "$proj" "$c" ""; rc=1; continue; }',
    '    for d in $dbs; do',
    '      name=$(pg_name "$proj" "$d")',
    // `--clean --if-exists` е в самия дъмп (dump_pg), не при възстановяването: без
    // него връщането в НЕПРАЗНА база дава „relation already exists" на всеки
    // CREATE, а COPY след това налива в СТАРИТЕ таблици — слята база, която
    // изглежда като успешно възстановяване.
    '      if dump_pg "$c" "$PGU" "$d" "$D/$name-$TS.sql.gz.enc"; then echo "  ✔ $c/$d"; rec ok postgres "$proj" "$c" "$name"',
    '      else echo "  ✘ $c/$d"; rec fail postgres "$proj" "$c" "$name"; rc=1; fi',
    '    done',
    '  done <<< "${CT:-}"',
    'fi',
    'mv "$RUN.part" "$RUN"',
    // Панелът снима и себе си — със същия ключ.
    ...(cfg ? panelBackupLines(cfg) : []),
    ...pruneLines(),
    ...sealOldLines(),
    'ls -lh "$D" | tail -20',
    'exit $rc',
  ].join('\n');
  return {
    title: 'Снимка на всички бази',
    shell: script,
    needsKey: true,
    exclusive: 'backup',
    timeoutMs: 2 * 60 * 60 * 1000,
  };
}

// restic през нашия скрипт от репото (ако е в текущия release + има конфиг).
export function resticSpec(cfg, mode) {
  if (mode !== 'backup' && mode !== 'verify') {
    throw Object.assign(new Error('Невалиден режим'), { status: 400 });
  }
  const script = path.join(cfg.paths.currentLink, 'tools', 'vps', 'backup-verify.sh');
  if (!fs.existsSync(script)) {
    throw Object.assign(new Error('Няма tools/vps/backup-verify.sh в текущия release'), { status: 400 });
  }
  // RESTIC_REPOSITORY/RESTIC_PASSWORD живеят в /etc/vps-dashboard/restic.env (mode 600)
  // — тайните никога не минават през браузъра.
  const envFile = '/etc/vps-dashboard/restic.env';
  if (!fs.existsSync(envFile)) {
    throw Object.assign(
      new Error(`Липсва ${envFile} — сложи там RESTIC_REPOSITORY и RESTIC_PASSWORD (mode 600).`),
      { status: 400 }
    );
  }
  return {
    title: mode === 'backup' ? 'restic бекъп' : 'restic проверка (check + пробно възстановяване)',
    shell: `set -a; . ${envFile}; set +a; bash ${script} ${mode}`,
    exclusive: 'backup',
    timeoutMs: 4 * 60 * 60 * 1000,
  };
}

export function resticConfigured() {
  return fs.existsSync('/etc/vps-dashboard/restic.env');
}

// ── Възстановяване ────────────────────────────────────────────────────────────
// Бекъп, който не можеш да върнеш, не е бекъп. Но възстановяването е най-опасната
// операция в целия панел, затова е на ДВЕ СТЪПКИ:
//   1) „преглед" — разархивира в /tmp и показва какво има вътре (нищо не се пипа);
//   2) „приложи" — прави снимка на ТЕКУЩОТО състояние, после презаписва.
// Никога не се възстановява директно върху жива база без стъпка 1.
const DUMP_RX = /^[\w.-]+\.(sqlite|sql)\.gz(\.enc)?$/;
const plainName = (base) => base.replace(/\.gz(\.enc)?$/, '');
const isSqliteDump = (base) => /\.sqlite\.gz(\.enc)?$/.test(base);
// НЕ в /tmp. Разопакованият дъмп е ПЪЛНО копие на базата — за medqr това са
// медицински данни по чл. 9 GDPR. В /tmp с umask 022 папката става 0755, а
// файлът 0644, тоест всяка друга услуга на машината (ospedali върви като
// www-data) може да ги чете. Плюс: планираната проба се пуска сама на 30 дни,
// значи копието би лежало там постоянно.
export const RESTORE_PREVIEW_DIR = '/var/lib/vps-dashboard/restore';

// Името на unit-а влиза в shell ред — затова минава през същия строг allowlist
// като навсякъде другаде, а не „вероятно е наред".
export function assertRestoreUnit(unit) {
  const s = String(unit || '').trim();
  if (!s) return null;
  if (!/^[a-zA-Z0-9@._-]{1,100}\.(service|socket)$/.test(s)) {
    throw Object.assign(new Error('Невалидно име на услуга'), { status: 400 });
  }
  if (s.startsWith('-')) throw Object.assign(new Error('Невалидно име на услуга'), { status: 400 });
  return s;
}

export function assertDumpName(name) {
  const base = path.basename(String(name || ''));
  if (!DUMP_RX.test(base)) throw Object.assign(new Error('Невалидно име на снимка'), { status: 400 });
  const full = path.join(DUMP_DIR, base);
  if (!fs.existsSync(full)) throw Object.assign(new Error('Няма такава снимка'), { status: 400 });
  return { base, full };
}

// Стъпка 1: разопакова в /tmp и описва съдържанието. Нищо живо не се докосва.
export function restorePreviewSpec(name) {
  const { base, full } = assertDumpName(name);
  return { ...previewSpecFor(base, full), exclusive: 'backup', timeoutMs: 30 * 60 * 1000 };
}

// Чистата половина на прегледа (без проверката, че файлът съществува) — отделена,
// за да може тестът да пусне `bash -n` върху ИСТИНСКИЯ скрипт. Една незатворена
// кавичка в последния ред („Приложи" с права затваряща) правеше ВСЕКИ преглед и
// всяка проба за възстановяване „провалени" с код 2, при напълно здрав дъмп.
const pgComplete = (file) => `tail -n 5 "${file}" | grep -c "PostgreSQL database dump complete" >/dev/null || { echo "✘ Дъмпът е отрязан: липсва краят му."; exit 1; }`;

export function previewSpecFor(base, full) {
  const isSqlite = isSqliteDump(base);
  const out = `${RESTORE_PREVIEW_DIR}/${plainName(base)}`;
  const describe = isSqlite
    ? `sqlite3 "${out}" "PRAGMA integrity_check;" | grep -qx ok || { echo "✘ Снимката е повредена."; exit 1; }; echo "Целостта е проверена." && echo "--- таблици ---" && sqlite3 "${out}" ".tables" && echo "--- брой редове ---" && sqlite3 "${out}" "SELECT name FROM sqlite_master WHERE type='table';" | while read t; do printf '%s: ' "$t"; sqlite3 "${out}" "SELECT COUNT(*) FROM \\"$t\\";"; done`
    : `${pgComplete(out)}; echo "--- първите 40 реда от дъмпа ---" && head -40 "${out}" && echo "--- размер ---" && wc -l "${out}"`;
  return {
    title: `Преглед на снимка · ${base}`,
    needsKey: true,
    shell: [
      `set -euo pipefail`,
      // Правата се задават ПРЕДИ да има какво да се чете, не след това.
      `umask 077`,
      `install -d -m 700 ${RESTORE_PREVIEW_DIR}`,
      `rm -f "${out}"`,
      `${openCmd(full)} | gzip -dc > "${out}"`,
      `chmod 600 "${out}"`,
      `echo "Разопаковано в ${out}"`,
      `ls -lh "${out}"`,
      describe,
      `echo`,
      // Кавичките в текст ВЪТРЕ в shell са типографски („…“), никога ASCII ":
      // права кавичка тук затваряше echo низа по-рано и ВСЕКИ преглед — а с него и
      // автоматичната проба за възстановяване (drill.js) — завършваше с код 2.
      `echo "НИЩО ЖИВО НЕ Е ПРОМЕНЕНО. Ако това е снимката, която искаш, натисни „Приложи“."`,
    ].join('\n'),
  };
}

// Стъпка 2: прилага върху целта. ВИНАГИ прави снимка на текущото състояние преди
// това — възстановяването на грешна снимка иначе е необратимо.
export function restoreApplySpec(name, target) {
  const { base } = assertDumpName(name);
  const isSqlite = isSqliteDump(base);
  const src = `${RESTORE_PREVIEW_DIR}/${plainName(base)}`;
  const stamp = '$(date +%Y%m%d-%H%M%S)';

  if (isSqlite) {
    // Целта е или гол път (стар вид), или { path, unit } — второто позволява да
    // спрем услугата около презаписа.
    const rawPath = target && typeof target === 'object' ? target.path : target;
    const dst = path.resolve(String(rawPath || ''));
    if (!/\.(db|sqlite3?)$/.test(dst)) {
      throw Object.assign(new Error('Целта не е SQLite файл'), { status: 400 });
    }
    if (!/^[\w./@ +-]+$/.test(dst)) {
      throw Object.assign(new Error('Пътят съдържа непозволени знаци'), { status: 400 });
    }
    // Услугата, която държи базата. По избор, но силно препоръчана: без нея
    // презаписът става ПОД жив процес.
    const unit = target && typeof target === 'object' ? assertRestoreUnit(target.unit) : null;
    return {
      title: `ВЪЗСТАНОВЯВАНЕ · ${base} → ${dst}`,
      shell: [
        `set -euo pipefail`,
        `[ -f "${src}" ] || { echo "Първо направи преглед — няма разопакован файл."; exit 1; }`,
        `echo "▸ Проверявам снимката ПРЕДИ да пипна каквото и да е…"`,
        // Проверката е първа: няма смисъл да спираш продукция заради счупен файл.
        `sqlite3 "${src}" "PRAGMA integrity_check;" | grep -qx ok || { echo "Снимката е повредена — СПИРАМ."; exit 1; }`,
        // Собственикът и правата се четат ПРЕДИ презаписа. `cp` като root иначе
        // оставя root-owned файл, услугата под собствен потребител го отваря
        // само за четене и пада с „attempt to write a readonly database" —
        // възстановяване, което „мина", но продуктът не тръгва.
        // През връзката до истинския файл: `mv` иначе подменя самата връзка.
        `DST=$(readlink -f "${dst}" || printf %s "${dst}"); NEW="$DST.restore-new"`,
        `OWNER=""; MODE=""`,
        `if [ -f "$DST" ]; then OWNER=$(stat -c '%u:%g' "$DST"); MODE=$(stat -c '%a' "$DST"); fi`,
        `drop_new() { rm -f "$NEW" "$NEW-wal" "$NEW-shm"; }`,
        `trap drop_new EXIT`,
        unit
          ? [
              `echo "▸ Спирам ${unit} — презапис под жив процес е повреда, не възстановяване…"`,
              `systemctl stop ${unit}`,
              // Между stop и start има `set -e` и стъпки, които могат да паднат
              // (пълен дял, счупена цел). Без trap провалът оставя ПРОДУКТА
              // ДОЛУ — по-лошо състояние от преди възстановяването, и то без да
              // го пише никъде. Изричното пускане отдолу маха капана.
              `trap 'drop_new; echo "⚠ Прекъснато — връщам ${unit}"; systemctl start ${unit} >/dev/null 2>&1 || true' EXIT`,
              // Дори след stop SQLite може да е оставил WAL — изчакваме файловете.
              `sleep 1`,
            ].join('\n')
          : `echo "⚠ Без спряна услуга: ако нещо държи базата отворена, резултатът е неопределен."`,
        `echo "▸ Снимка на ТЕКУЩОТО състояние преди презапис…"`,
        ...sealLib(DUMP_DIR),
        // ИЗРИЧЕН if, не `A && B && C || echo`. При втората форма `||` хваща
        // провала на ВСЯКА брънка от веригата, не само на `[ -f ]`: заключена от
        // жив процес база връща „database is locked", изходът лъже „(няма текущ
        // файл)" и следващият ред презаписва данните БЕЗ точка за връщане.
        `if [ -f "$DST" ]; then`,
        `  dump_sqlite "$DST" "$D/pre-restore-${path.basename(dst).replace(/\W+/g, '_')}-${stamp}.sqlite.gz.enc" || { echo "Защитната снимка се провали (заключена база?) — СПИРАМ, преди да пипна данните."; exit 1; }`,
        `else echo "(няма текущ файл — няма какво да се пази)"; fi`,
        `echo "▸ Възстановявам…"`,
        // Новата база се сглобява ДО живата и я сменя с едно преместване. `cp` направо
        // върху нея при пълен диск оставяше 5 байта и пускаше услугата върху тях.
        `cp "${src}" "$NEW"`,
        `sqlite3 "$NEW" "PRAGMA integrity_check;" | grep -qx ok || { echo "✘ Копието не излезе цяло. Живата база не е пипната."; exit 1; }`,
        `if [ -n "$OWNER" ]; then chown "$OWNER" "$NEW"; chmod "$MODE" "$NEW"; fi`,
        // Най-коварното: WAL и SHM от СТАРАТА база остават до новия главен файл.
        // SQLite ги приема за свои, „възпроизвежда" ги отгоре и получаваш смес от
        // две бази — или отказ да отвори. Възстановената база е самодостатъчна;
        // тези два файла трябва да ги няма.
        `rm -f "$NEW-wal" "$NEW-shm" "$DST-wal" "$DST-shm"`,
        `mv -f "$NEW" "$DST"`,
        // Пускането не бива да маркира ЦЯЛОТО възстановяване като провалено —
        // данните вече са върнати. Провалът се КАЗВА, изходът остава 0.
        unit
          ? `trap - EXIT\necho "▸ Пускам ${unit}…"\nsystemctl start ${unit} || echo "⚠ Стартът се провали"\nsystemctl is-active ${unit} || echo "⚠ Услугата не е active — виж: journalctl -u ${unit} -n 50"`
          : `echo "✔ Рестартирай услугата, която ползва тази база."`,
        `echo "✔ Готово."`,
      ].join('\n'),
      needsKey: true,
      exclusive: 'backup',
      timeoutMs: 60 * 60 * 1000,
    };
  }

  // Postgres: целта е контейнер + база.
  const { container, database } = target || {};
  if (!/^[\w.-]{1,64}$/.test(String(container || ''))) {
    throw Object.assign(new Error('Невалиден контейнер'), { status: 400 });
  }
  if (!/^[\w-]{1,63}$/.test(String(database || ''))) {
    throw Object.assign(new Error('Невалидно име на база'), { status: 400 });
  }
  return {
    title: `ВЪЗСТАНОВЯВАНЕ · ${base} → ${container}/${database}`,
    shell: [
      `set -euo pipefail`,
      `[ -f "${src}" ] || { echo "Първо направи преглед — няма разопакован файл."; exit 1; }`,
      // Провален преглед оставя файла си: краят се проверява и тук.
      pgComplete(src),
      `echo "▸ Снимка на ТЕКУЩОТО състояние преди презапис…"`,
      ...sealLib(DUMP_DIR),
      // Пак: потребителят се чете ОТ контейнера. „postgres" не съществува в нито
      // един от нашите стекове (zabobovdol / bot / eternaltouch).
      `PGU=$(docker exec ${container} printenv POSTGRES_USER 2>/dev/null || echo postgres)`,
      // Празна „защитна" снимка е по-лоша от липсваща: тя дава увереност да
      // натиснеш „Приложи", а после няма към какво да се върнеш. dump_pg отваря
      // записаното и иска да види края му.
      `dump_pg ${container} "$PGU" ${database} "$D/pre-restore-${container}.${database}-${stamp}.sql.gz.enc" || { echo "Защитната снимка се провали — СПИРАМ преди да пипна базата."; exit 1; }`,
      `echo "▸ Възстановявам (psql)…"`,
      // Двете флагчета са разликата между възстановяване и мълчаливо
      // полувъзстановяване:
      //   ON_ERROR_STOP=1 — по подразбиране psql ПРОДЪЛЖАВА след грешка и излиза
      //     с код 0. Половин върната база рапортува „✔ Готово".
      //   BEGIN … COMMIT — всичко или нищо. COMMIT тръгва САМО след целия файл.
      //     `--single-transaction` го праща и при прекъсната тръба: psql приема края на
      //     входа за нормален и записва половин база с изход 0 (истински Postgres 16).
      `{ echo 'BEGIN;'; cat "${src}" && echo 'COMMIT;'; } | docker exec -i ${container} psql -q -U "$PGU" -v ON_ERROR_STOP=1 -d ${database}`,
      `echo "✔ Готово. Рестартирай приложението, което ползва тази база."`,
    ].join('\n'),
    needsKey: true,
    exclusive: 'backup',
    timeoutMs: 60 * 60 * 1000,
  };
}
